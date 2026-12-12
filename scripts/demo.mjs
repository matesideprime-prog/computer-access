#!/usr/bin/env node
// Records the README demo screenshot: opens Calculator, types 2+2=, captures the
// window to docs/demo.png and closes it. Safe to run repeatedly.
//
// Usage:
//   npm run build
//   npm run demo -- --yes
//
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline/promises";

const yes = process.argv.includes("--yes");
const outPath = resolve("docs", "demo.png");

if (!yes) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(
    "Демо откроет Калькулятор, нажмёт 2+2= и сделает скриншот окна в docs/demo.png. Продолжить? [y/N] ",
  );
  rl.close();
  if (!/^y(es)?$/i.test(answer.trim())) {
    console.log("Отменено.");
    process.exit(0);
  }
}

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [resolve("dist", "index.js")],
  cwd: process.cwd(),
  stderr: "inherit",
});
const client = new Client({ name: "computer-access-demo", version: "0.0.0" }, { capabilities: {} });
await client.connect(transport);

async function call(name, args = {}) {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");
  if (res.isError) throw new Error(`${name}: ${text}`);
  return res;
}

function textOf(res) {
  return res.content
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let calcPid = null;
let hwnd = null;

try {
  const launched = textOf(await call("launch_app", { path: "calc" }));
  console.log(launched);
  const pidMatch = launched.match(/pid=(\d+)/);
  if (pidMatch) calcPid = Number(pidMatch[1]);

  await wait(2000);
  const windows = textOf(await call("list_windows"));
  const line = windows
    .split(/\r?\n/)
    .find((row) => /calculator|калькулятор/i.test(row) && !row.startsWith("hwnd"));
  if (!line) throw new Error("Calculator window not found. Is the app installed?");
  hwnd = Number(line.split("\t")[0]);
  if (!calcPid) {
    const pidCol = Number(line.split("\t")[1]);
    if (Number.isFinite(pidCol)) calcPid = pidCol;
  }

  await call("window_action", { action: "restore", hwnd });
  await call("focus_window", { hwnd });
  await wait(500);

  for (const key of ["2", "shift+equal", "2", "enter"]) {
    await call("press_keys", { keys: key });
    await wait(180);
  }
  await wait(500);

  const rectText = textOf(await call("window_action", { action: "get", hwnd }));
  console.log(rectText);
  const numbers = rectText.match(/-?\d+/g)?.map(Number) ?? [];
  if (numbers.length < 4) throw new Error(`Cannot parse window rect: ${rectText}`);
  const [x, y, width, height] = numbers;

  mkdirSync(dirname(outPath), { recursive: true });
  await call("screenshot", { x, y, width, height, save_path: outPath, max_width: 0 });
  console.log(`\nDemo screenshot saved: ${outPath}`);
} finally {
  try {
    if (hwnd) await call("window_action", { action: "close", hwnd });
  } catch (err) {
    console.warn(`cleanup window: ${err.message}`);
  }
  try {
    if (calcPid) await call("process_kill", { pid: calcPid, confirm: true });
  } catch {
    // Calculator on Windows 11 is a UWP app: the launcher pid exits on its own.
  }
  await client.close();
}
