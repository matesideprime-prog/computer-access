import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["dist/index.js"],
  cwd: process.cwd(),
  stderr: "inherit",
});

const client = new Client({ name: "tools-test", version: "0.0.0" }, { capabilities: {} });
await client.connect(transport);

const dir = join(tmpdir(), "computer-access-test");
rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const file = join(dir, "hello.txt");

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

await call("system_info", {}, 800);
await call("screen_info");
await call("pixel_color", { x: 10, y: 10 });
await call("volume", { action: "get" });
await call("volume", { action: "set", level: 40 });
await call("volume", { action: "get" });

await call("file_write", { path: file, content: "первая строка\nsecond line\nтретья строка\n" });
await call("file_write", { path: file, content: "appended\n", append: true });
await call("file_read", { path: file, numbered: true });
await call("file_list", { path: dir });
await call("file_search", { path: dir, pattern: "строка" });
await call("file_delete", { path: file, confirm: true });
await call("file_delete", { path: file, confirm: false }, 300, true);

await call("process_list", { name_filter: "node*", limit: 5 });
await call("clipboard_write", { text: "буфер обмена ✅" });
await call("clipboard_read");

await call("http_request", { url: "https://example.com", max_chars: 120 }, 500);
const dl = join(dir, "example.html");
await call("download_file", { url: "https://example.com", path: dl });
console.log("downloaded file exists:", existsSync(dl));

const wins = await call("list_windows", {}, 400);
const line = wins.text.split("\n").find((l) => /OpenCode/.test(l));
if (line) {
  const [hwnd] = line.split("\t");
  await call("window_action", { action: "get", hwnd: Number(hwnd) });
  await call("ui_tree", { hwnd: Number(hwnd), max_nodes: 12 }, 900);
}

await call("screenshot", { x: 0, y: 0, width: 400, height: 300 }, 300);
await call("notify", { title: "computer-access", message: "Тест уведомлений" });
await call("wait", { ms: 100 });

rmSync(dir, { recursive: true, force: true });
await client.close();
console.log(`\nfailed tools: ${failed}`);
process.exit(failed === 0 ? 0 : 1);
