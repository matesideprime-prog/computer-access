import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["dist/index.js"],
  cwd: process.cwd(),
  stderr: "inherit",
});

const client = new Client({ name: "security-test", version: "0.0.0" }, { capabilities: {} });
await client.connect(transport);

let failures = 0;
async function expectBlocked(name, args, label) {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
  const ok = res.isError === true && text.includes("Blocked by security policy");
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"} blocked: ${label}`);
  if (!ok) console.log("  ->", text.slice(0, 300));
}

async function expectOk(name, args, label, check) {
  const res = await client.callTool({ name, arguments: args });
  const text = res.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
  const ok = res.isError !== true && (!check || check(text));
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"} allowed: ${label}`);
  if (!ok) console.log("  ->", text.slice(0, 300));
  return text;
}


await expectOk("security_status", { audit_lines: 2 }, "security status", (t) => t.includes("sandbox: enabled"));

await expectBlocked("run_command", { command: "Remove-Item C:\\Windows\\Temp\\x -Recurse -Force" }, "delete under C:\\Windows");
await expectBlocked("run_command", { command: "Get-Content C:\\Users\\x\\.ssh\\id_rsa" }, "read .ssh via shell");
await expectBlocked("run_command", { command: "Add-Type -AssemblyName System.Windows.Forms" }, "Add-Type");
await expectBlocked("run_command", { command: "cmd /c echo hi" }, "nested cmd");
await expectBlocked("run_command", { command: "Invoke-WebRequest https://example.com" }, "web request from shell");
await expectOk(
  "run_command",
  { command: "[System.IO.File]::ReadAllText('C:\\Windows\\win.ini')" },
  "arbitrary .NET in constrained mode",
  (t) => t.includes("exit_code: 1"),
);

await expectOk("run_command", { command: "Write-Output 'sandbox-ok'; Get-ChildItem $env:TEMP -Name | Select-Object -First 1" }, "normal PowerShell", (t) => t.includes("sandbox-ok"));

await expectBlocked("file_read", { path: "~/.ssh/id_rsa" }, "file_read credentials");
await expectBlocked("file_write", { path: "C:\\Windows\\computer-access-pwn.txt", content: "x" }, "file_write into Windows");
await expectBlocked("file_write", { path: "C:\\Projects\\computer-access\\.git\\pwn", content: "x" }, "file_write into repo .git");
await expectBlocked("file_delete", { path: "C:\\Windows\\notepad.exe", confirm: true }, "file_delete system file");
await expectOk("file_write", { path: join(tmpdir(), "computer-access-security-ok.txt"), content: "ok" }, "file_write temp");

await expectBlocked("launch_app", { path: "cmd.exe" }, "launch cmd");
await expectBlocked("process_kill", { name: "lsass", confirm: true }, "kill lsass");

await expectBlocked("http_request", { url: "http://169.254.169.254/latest/meta-data/" }, "cloud metadata");
await expectBlocked("http_request", { url: "http://127.0.0.1:9/" }, "localhost");
await expectBlocked("download_file", { url: "https://example.com", path: "C:\\Windows\\pwn.html" }, "download into Windows");

const status = await expectOk("security_status", { audit_lines: 3 }, "audit tail", (t) => t.includes("recent audit"));
const auditPath = status.match(/audit log: (.+)/)?.[1]?.trim();
if (auditPath) {
  console.log("audit exists:", existsSync(auditPath), "entries:", readFileSync(auditPath, "utf8").trim().split(/\r?\n/).length);
}

await client.close();
console.log(`\nfailures: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
