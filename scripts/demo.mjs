#!/usr/bin/env node
// Records the README demo: opens Calculator, types 2+2=, and captures the window
// as an animated GIF (docs/demo.gif) plus a final PNG (docs/demo.png).
// Safe to run repeatedly.
//
// Usage:
//   npm run build
//   npm run demo -- --yes
//
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import gifenc from "gifenc";
import pngjs from "pngjs";
const { GIFEncoder, applyPalette, quantize } = gifenc;
const { PNG } = pngjs;

const yes = process.argv.includes("--yes");
const pngPath = resolve("docs", "demo.png");
const gifPath = resolve("docs", "demo.gif");

if (!yes) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(
    "Демо откроет Калькулятор, нажмёт 2+2= и запишет docs/demo.gif и docs/demo.png. Продолжить? [y/N] ",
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
  let focused = false;
  for (let attempt = 1; attempt <= 5 && !focused; attempt++) {
    try {
      await call("focus_window", { hwnd });
      focused = true;
    } catch (err) {
      console.warn(`focus attempt ${attempt} failed: ${err.message}`);
      await wait(600);
    }
  }
  if (!focused) console.warn("Could not explicitly focus the window; relying on the launch focus.");
  await call("window_action", { action: "move", hwnd, x: 80, y: 80, width: 380, height: 620 });
  await wait(700);

  const rectText = textOf(await call("window_action", { action: "get", hwnd }));
  console.log(rectText);
  const numbers = rectText.match(/-?\d+/g)?.map(Number) ?? [];
  if (numbers.length < 4) throw new Error(`Cannot parse window rect: ${rectText}`);
  const [x, y, width, height] = numbers;

  const frames = [];
  async function grab(delay) {
    const res = await call("screenshot", { x, y, width, height, max_width: 0 });
    const image = res.content.find((c) => c.type === "image");
    if (!image) throw new Error("screenshot returned no image");
    frames.push({ png: PNG.sync.read(Buffer.from(image.data, "base64")), delay });
  }

  await grab(900);
  for (const [key, delay] of [
    ["2", 500],
    ["shift+equal", 500],
    ["2", 500],
    ["enter", 1800],
  ]) {
    await call("press_keys", { keys: key });
    await wait(220);
    await grab(delay);
  }

  mkdirSync(dirname(pngPath), { recursive: true });
  const last = frames[frames.length - 1];
  writeFileSync(pngPath, PNG.sync.write(last.png));

  const gif = GIFEncoder();
  for (const { png, delay } of frames) {
    const palette = quantize(png.data, 256);
    const index = applyPalette(png.data, palette);
    gif.writeFrame(index, png.width, png.height, { palette, delay });
  }
  gif.finish();
  writeFileSync(gifPath, gif.bytes());

  console.log(`\nDemo GIF: ${gifPath}`);
  console.log(`Demo screenshot: ${pngPath}`);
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
