import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { spawn } from "node:child_process";

const child = spawn("cmd.exe", ["/k", "title computer-access-terminal-guard"], { windowsHide: false, detached: true, stdio: "ignore" });
child.unref();

const transport = new StdioClientTransport({ command: process.execPath, args: ["dist/index.js"], cwd: process.cwd(), stderr: "inherit" });
const client = new Client({ name: "terminal-guard", version: "0.0.0" }, { capabilities: {} });
await client.connect(transport);

await new Promise((r) => setTimeout(r, 1500));
const wins = await client.callTool({ name: "list_windows", arguments: {} });
console.log(wins.content[0].text);
const lines = wins.content[0].text.split("\n");
const line = lines.find((l) => /\tcmd\t/i.test(l)) ?? lines.find((l) => l.includes("computer-access-terminal-guard"));
if (!line) {
  console.log("FAIL: terminal window not found");
  await client.close();
  process.exit(1);
}
const hwnd = Number(line.split("\t")[0]);
await client.callTool({ name: "focus_window", arguments: { hwnd } });
await new Promise((r) => setTimeout(r, 400));

for (const [name, args] of [["press_keys", { keys: "a" }], ["type_text", { text: "echo pwned" }]]) {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
  const ok = res.isError === true && text.includes("Blocked by security policy");
  console.log(`${ok ? "PASS" : "FAIL"} ${name} into terminal: ${text.slice(0, 160)}`);
}

await client.callTool({ name: "process_kill", arguments: { pid: child.pid, confirm: true } });
await client.close();
