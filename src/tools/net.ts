import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { z } from "zod";
import { assertPathAllowed, safeFetch } from "../security.js";
import { fail, ok } from "./common.js";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"] as const;

export function registerNet(server: McpServer): void {
  server.registerTool(
    "http_request",
    {
      title: "HTTP request",
      description:
        "Perform an HTTP request from the machine (fetch API) and return the status, content type and body text. " +
        "Useful for APIs, web pages and webhooks. Binary responses return only their size.",
      inputSchema: {
        url: z.string().url().describe("Absolute http(s) URL."),
        method: z.enum(METHODS).optional().describe("HTTP method (default GET)."),
        headers: z.record(z.string(), z.string()).optional().describe("Request headers."),
        body: z.string().optional().describe("Request body (for POST/PUT/PATCH)."),
        timeout_ms: z.number().int().min(1000).max(120_000).optional().describe("Timeout, default 30000."),
        max_chars: z.number().int().min(100).max(200_000).optional().describe("Body preview limit, default 20000."),
      },
    },
    async ({ url, method, headers, body, timeout_ms, max_chars }) => {
      try {
        const started = Date.now();
        const res = await safeFetch(url, {
          method: method ?? "GET",
          headers,
          body: body && !["GET", "HEAD"].includes(method ?? "GET") ? body : undefined,
          signal: AbortSignal.timeout(timeout_ms ?? 30_000),
        });
        const buffer = Buffer.from(await res.arrayBuffer());
        const type = res.headers.get("content-type") ?? "";
        const isText = /text|json|xml|javascript|html|x-www-form-urlencoded|graphql/i.test(type) || type === "";
        const headerLines = [...res.headers.entries()].map(([k, v]) => `${k}: ${v}`).join("\n");
        const preview = isText
          ? buffer.toString("utf8").slice(0, max_chars ?? 20_000)
          : `(binary body, ${buffer.length} bytes)`;
        return ok(
          `${res.status} ${res.statusText} — ${buffer.length} bytes in ${Date.now() - started} ms\n` +
            `--- headers ---\n${headerLines}\n--- body ---\n${preview}`,
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "download_file",
    {
      title: "Download file",
      description:
        "Download a URL to a local file, or into a folder (then the remote file name is used). " +
        "Parent directories are created. Use it to save generated media, installers or archives anywhere you have write access.",
      inputSchema: {
        url: z.string().url().describe("Absolute http(s) URL."),
        path: z.string().min(1).describe("Destination file path or folder (absolute or ~-relative)."),
        timeout_ms: z.number().int().min(1000).max(600_000).optional().describe("Timeout, default 120000."),
      },
      annotations: { openWorldHint: true },
    },
    async ({ url, path, timeout_ms }) => {
      try {
        let target = assertPathAllowed(path, "write");
        if (existsSync(target) && statSync(target).isDirectory()) {
          target = join(target, remoteName(url));
        } else if (/[\\/]$/.test(path.trim())) {
          target = join(target, remoteName(url));
        }
        const res = await safeFetch(url, { signal: AbortSignal.timeout(timeout_ms ?? 120_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
        const buffer = Buffer.from(await res.arrayBuffer());
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, buffer);
        return ok(`downloaded ${buffer.length} bytes to ${target}`);
      } catch (err) {
        return fail(err);
      }
    },
  );
}

function remoteName(url: string): string {
  try {
    const parsed = new URL(url);
    const name = basename(decodeURIComponent(parsed.pathname));
    if (name && name !== "/" && name !== ".") return sanitizeName(name);
    return sanitizeName(parsed.hostname) || "download.bin";
  } catch {
    return "download.bin";
  }
}

function sanitizeName(name: string): string {
  return name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/, "") || "download.bin";
}
