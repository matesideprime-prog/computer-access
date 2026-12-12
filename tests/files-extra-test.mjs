import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["dist/index.js"],
  cwd: process.cwd(),
  stderr: "inherit",
});

const client = new Client({ name: "files-extra-test", version: "0.0.0" }, { capabilities: {} });
await client.connect(transport);

const root = join(tmpdir(), "computer-access-files-test");
rmSync(root, { recursive: true, force: true });
mkdirSync(root, { recursive: true });

const subA = join(root, "a");
const subB = join(root, "b");
const subC = join(root, "c");
const txt = join(subA, "hello.txt");

let failed = 0;
async function call(name, args = {}, show = 300, expectError = false) {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
  const bad = (res.isError === true) !== expectError;
  if (bad) failed++;
  console.log(`\n=== ${name} ${bad ? "FAILED" : "ok"} ===`);
  console.log(text.slice(0, show));
  return { res, text };
}

await call("file_mkdir", { path: subA });
await call("file_mkdir", { path: subB });
await call("file_write", { path: txt, content: "привет, файловые операции\n" });

await call("file_copy", { path: txt, destination: join(subB, "copy.txt") });
if (!existsSync(join(subB, "copy.txt"))) failed++;
await call("file_move", { path: join(subB, "copy.txt"), destination: join(subB, "moved.txt") });
if (!existsSync(join(subB, "moved.txt"))) failed++;

// Destination as an existing folder keeps the source name.
await call("file_copy", { path: txt, destination: subB });
if (!existsSync(join(subB, "hello.txt"))) failed++;

await call("file_info", { path: txt });
const hash = await call("file_hash", { path: txt });
const expected = createHash("sha256").update(readFileSync(txt)).digest("hex");
if (!hash.text.includes(expected)) {
  failed++;
  console.log("HASH MISMATCH");
}

const zip = join(root, "archive.zip");
const zipped = await call("file_zip", { path: subA, destination: zip });
if (!existsSync(zip)) failed++;
await call("file_unzip", { path: zip, destination: subC });
if (!existsSync(join(subC, "hello.txt")) && !existsSync(join(subC, "a", "hello.txt"))) failed++;

// Download into an existing folder using the remote name (host for a bare domain).
await call("download_file", { url: "https://example.com", path: subB });
if (!existsSync(join(subB, "example.com"))) failed++;

await call("file_delete", { path: root, recursive: true, confirm: true });

rmSync(root, { recursive: true, force: true });
await client.close();
console.log(`\nfailed checks: ${failed}`);
process.exit(failed === 0 ? 0 : 1);
