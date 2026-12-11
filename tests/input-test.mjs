import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { existsSync, readFileSync, unlinkSync } from "node:fs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const formFile = "C:\\Projects\\computer-access\\tests\\form-text.txt";
const formScript = "C:\\Projects\\computer-access\\tests\\typeform.ps1";
if (existsSync(formFile)) unlinkSync(formFile);

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["dist/index.js"],
  cwd: process.cwd(),
  stderr: "inherit",
});
const client = new Client({ name: "input-test", version: "0.0.0" }, { capabilities: {} });
await client.connect(transport);

async function call(name, args) {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content.find((c) => c.type === "text")?.text ?? "";
  console.log(`[${name}]`, r.isError ? "ERROR" : "ok", "->", text.replace(/\n/g, " | ").slice(0, 160));
  if (r.isError) throw new Error(text);
  return text;
}

await call("launch_app", {
  path: "powershell.exe",
  args: `-NoProfile -ExecutionPolicy Bypass -File "${formScript}"`,
});
await sleep(2500);

const windows = await call("list_windows", {});
const line = windows.split("\n").find((l) => l.includes("MCPTYPE"));
if (!line) throw new Error("test window not found");
const [hwnd, pid] = line.split("\t");
console.log("found window:", line);

await call("focus_window", { hwnd: Number(hwnd) });
await sleep(400);

const text = "Привет, Claude!\nСтрока 2 — тест 🚀 123";
await call("type_text", { text });
await sleep(1200);

const saved = readFileSync(formFile, "utf8");
const normalize = (s) => s.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
console.log("FORM TEXT >>>", JSON.stringify(saved));
console.log("MATCH:", normalize(saved) === normalize(text));

await call("mouse_move", { x: 400, y: 300 });
await sleep(200);

if (pid) await call("run_command", { command: `Stop-Process -Id ${pid} -ErrorAction SilentlyContinue` });

await client.close();
