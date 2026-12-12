import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { z } from "zod";
import { assertPathAllowed, isReadDenied } from "../security.js";
import { fail, ok, truncate } from "./common.js";

const SKIP_DIRS = new Set(["node_modules", ".git", ".hg", ".svn", "dist", "build", ".next", ".cache", "target"]);

function globToRegExp(glob: string): RegExp {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*") {
      if (glob[i + 1] === "*") {
        out += ".*";
        i++;
        if (glob[i + 1] === "/") i++;
      } else {
        out += "[^/\\\\]*";
      }
    } else if (c === "?") {
      out += "[^/\\\\]";
    } else if ("\\^$.|+()[]{}".includes(c)) {
      out += "\\" + c;
    } else if (c === "/") {
      out += "[/\\\\]";
    } else {
      out += c;
    }
  }
  return new RegExp("^" + out + "$", "i");
}

interface WalkEntry {
  path: string;
  isDir: boolean;
  size: number;
  mtime: Date;
}

function* walk(root: string, recursive: boolean, maxDepth: number, hidden: boolean): Generator<WalkEntry> {
  const stack: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
  while (stack.length > 0) {
    const { dir, depth } = stack.pop()!;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!hidden && entry.name.startsWith(".")) continue;
      const full = join(dir, entry.name);
      if (isReadDenied(full)) continue;
      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      yield { path: full, isDir: entry.isDirectory(), size: st.size, mtime: st.mtime };
      if (entry.isDirectory() && recursive && depth + 1 <= maxDepth && !SKIP_DIRS.has(entry.name)) {
        stack.push({ dir: full, depth: depth + 1 });
      }
    }
  }
}

function looksBinary(buf: Buffer): boolean {
  const limit = Math.min(buf.length, 8192);
  for (let i = 0; i < limit; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

export function registerFiles(server: McpServer): void {
  server.registerTool(
    "file_read",
    {
      title: "Read file",
      description:
        "Read a text file. Optionally start at a 1-based line offset and limit the number of lines. " +
        "Refuses binary files. Returns UTF-8 text.",
      inputSchema: {
        path: z.string().min(1).describe("File path (absolute or ~-relative)."),
        offset: z.number().int().min(1).optional().describe("1-based line to start from."),
        limit: z.number().int().min(1).max(20_000).optional().describe("Maximum number of lines (default all)."),
        numbered: z.boolean().optional().describe("Prefix each line with its number (default false)."),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ path, offset, limit, numbered }) => {
      try {
        const file = assertPathAllowed(path, "read");
        const buf = readFileSync(file);
        if (looksBinary(buf)) throw new Error(`${file} looks like a binary file`);
        const lines = buf.toString("utf8").replace(/\r\n/g, "\n").split("\n");
        const start = (offset ?? 1) - 1;
        const slice = lines.slice(start, limit ? start + limit : undefined);
        const body = numbered
          ? slice.map((line, i) => `${String(start + i + 1).padStart(6)}  ${line}`).join("\n")
          : slice.join("\n");
        return ok(`${file} (${lines.length} lines, ${buf.length} bytes)\n${truncate(body)}`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "file_write",
    {
      title: "Write file",
      description: "Create or overwrite (or append to) a UTF-8 text file. Parent directories are created.",
      inputSchema: {
        path: z.string().min(1).describe("File path (absolute or ~-relative)."),
        content: z.string().describe("Text to write."),
        append: z.boolean().optional().describe("Append instead of overwrite (default false)."),
      },
    },
    async ({ path, content, append }) => {
      try {
        const file = assertPathAllowed(path, "write");
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, content, { encoding: "utf8", flag: append ? "a" : "w" });
        const bytes = Buffer.byteLength(content, "utf8");
        return ok(`${append ? "appended" : "wrote"} ${bytes} bytes to ${file}`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "file_list",
    {
      title: "List directory",
      description:
        "List files and folders. Supports glob patterns, optional recursion and hidden files. " +
        "Skips node_modules, .git, dist and similar heavy folders when recursing.",
      inputSchema: {
        path: z.string().min(1).describe("Directory (or file) path."),
        pattern: z.string().optional().describe("Glob filter for names, e.g. `*.log` or `**/*.ts`."),
        recursive: z.boolean().optional().describe("Walk subdirectories (default false)."),
        max_depth: z.number().int().min(1).max(10).optional().describe("Recursion depth (default 3)."),
        include_hidden: z.boolean().optional().describe("Include dotfiles (default false)."),
        limit: z.number().int().min(1).max(2000).optional().describe("Maximum entries (default 200)."),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ path, pattern, recursive, max_depth, include_hidden, limit }) => {
      try {
        const root = assertPathAllowed(path, "read");
        const st = statSync(root);
        if (!st.isDirectory()) {
          return ok(`${root}\tfile\t${st.size} bytes\t${st.mtime.toISOString()}`);
        }
        const regex = pattern ? globToRegExp(pattern) : null;
        const max = limit ?? 200;
        const rows: string[] = [];
        let total = 0;
        for (const entry of walk(root, recursive ?? false, max_depth ?? 3, include_hidden ?? false)) {
          total++;
          const rel = relative(root, entry.path).replace(/\\/g, "/");
          if (regex && !regex.test(rel) && !regex.test(basename(entry.path))) continue;
          rows.push(
            `${entry.isDir ? "dir " : "file"}\t${entry.size}\t${entry.mtime.toISOString().slice(0, 19)}\t${rel}`,
          );
          if (rows.length >= max) break;
        }
        rows.sort((a, b) => (a.startsWith("dir") === b.startsWith("dir") ? a.localeCompare(b) : a.startsWith("dir") ? -1 : 1));
        return ok(`${root}\n${rows.join("\n")}${total > rows.length ? `\n… (${total - rows.length} more entries)` : ""}`);
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "file_search",
    {
      title: "Search in files",
      description:
        "Search file contents with a regular expression (like ripgrep). Returns `path:line: text` matches. " +
        "Skips binary files and heavy folders.",
      inputSchema: {
        path: z.string().min(1).describe("Directory to search."),
        pattern: z.string().min(1).describe("JavaScript regular expression."),
        include: z.string().optional().describe("Glob for file names, e.g. `*.ts`."),
        max_results: z.number().int().min(1).max(1000).optional().describe("Maximum matches (default 100)."),
        ignore_case: z.boolean().optional().describe("Case-insensitive search (default false)."),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ path, pattern, include, max_results, ignore_case }) => {
      try {
        const root = assertPathAllowed(path, "read");
        const re = new RegExp(pattern, ignore_case ? "i" : "");
        const includeRe = include ? globToRegExp(include) : null;
        const max = max_results ?? 100;
        const results: string[] = [];
        let scanned = 0;
        for (const entry of walk(root, true, 20, false)) {
          if (entry.isDir || entry.size > 4 * 1024 * 1024) continue;
          if (includeRe && !includeRe.test(basename(entry.path))) continue;
          let buf: Buffer;
          try {
            buf = readFileSync(entry.path);
          } catch {
            continue;
          }
          if (looksBinary(buf)) continue;
          scanned++;
          const lines = buf.toString("utf8").split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            if (re.test(lines[i])) {
              results.push(`${entry.path}:${i + 1}: ${lines[i].slice(0, 300)}`);
              if (results.length >= max) break;
            }
          }
          if (results.length >= max) break;
        }
        return ok(
          results.length === 0
            ? `No matches (scanned ${scanned} files).`
            : `${results.join("\n")}\n— ${results.length} match(es) in ${scanned} file(s)`,
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "file_delete",
    {
      title: "Delete file or folder",
      description: "Permanently delete a file, or a folder when recursive=true. Requires confirm=true.",
      inputSchema: {
        path: z.string().min(1).describe("Path to delete."),
        recursive: z.boolean().optional().describe("Delete directories recursively (default false)."),
        confirm: z.boolean().describe("Must be true to actually delete."),
      },
      annotations: { destructiveHint: true },
    },
    async ({ path, recursive, confirm }) => {
      try {
        if (!confirm) return fail(new Error("Refused: pass confirm=true to delete."));
        const target = assertPathAllowed(path, "write");
        if (!existsSync(target)) return fail(new Error(`Not found: ${target}`));
        const st = statSync(target);
        if (st.isDirectory() && !recursive) {
          return fail(new Error(`${target} is a directory; pass recursive=true to delete it.`));
        }
        rmSync(target, { recursive: recursive ?? false, force: true });
        return ok(`deleted ${target}`);
      } catch (err) {
        return fail(err);
      }
    },
  );
}
