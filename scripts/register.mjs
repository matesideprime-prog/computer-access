// Registers this MCP server in every Claude Desktop config file it can find.
// Usage: node scripts/register.mjs
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entryPoint = join(repoRoot, "dist", "index.js");
if (!existsSync(entryPoint)) {
  console.error(`Build output not found: ${entryPoint}\nRun "npm run build" first.`);
  process.exit(1);
}

const NAME = "computer-access";
const ENTRY = {
  command: process.execPath.replace(/\\/g, "/"),
  args: [entryPoint.replace(/\\/g, "/")],
};

const candidates = [];
if (process.env.APPDATA) candidates.push(join(process.env.APPDATA, "Claude", "claude_desktop_config.json"));

const dataRoot = join(process.env.LOCALAPPDATA ?? "", "Claude-Data");
if (existsSync(dataRoot)) {
  for (const dir of readdirSync(dataRoot, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    candidates.push(join(dataRoot, dir.name, "claude_desktop_config.json"));
  }
}

let touched = 0;
for (const file of candidates) {
  if (!existsSync(file)) continue;
  try {
    const raw = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
    const cfg = JSON.parse(raw);
    cfg.mcpServers = cfg.mcpServers ?? {};
    cfg.mcpServers[NAME] = ENTRY;
    if (!existsSync(file + ".bak")) writeFileSync(file + ".bak", raw, "utf8");
    writeFileSync(file, JSON.stringify(cfg, null, 2), "utf8");
    console.log(`updated: ${file}`);
    touched++;
  } catch (err) {
    console.error(`skip ${file}: ${err.message}`);
  }
}

if (touched === 0) {
  console.error("No Claude Desktop config found. Start Claude Desktop once, then run again.");
  process.exit(1);
}
console.log("\nRestart Claude Desktop (quit from tray) to load the server.");
