import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { fail, ok, truncate } from "./common.js";

const SANDBOX_EXE = join(process.env.WINDIR ?? "C:\\Windows", "System32", "WindowsSandbox.exe");

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function waitForFile(file: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const started = Date.now();
    const tick = () => {
      if (existsSync(file)) return resolve(true);
      if (Date.now() - started >= timeoutMs) return resolve(false);
      setTimeout(tick, 500);
    };
    tick();
  });
}

export function registerSandbox(server: McpServer): void {
  server.registerTool(
    "sandbox_run",
    {
      title: "Run in Windows Sandbox",
      description:
        "Run a PowerShell command inside a disposable Windows Sandbox VM (not on the host). " +
        "Only a temporary folder is shared with the sandbox; networking, clipboard and devices are off by default. " +
        "The VM shuts down when the command finishes. Requires the Windows Sandbox feature (a reboot " +
        "after enabling it). Use it for untrusted code or risky experiments; use run_command for normal work.",
      inputSchema: {
        command: z.string().min(1).describe("PowerShell code to run inside the sandbox."),
        timeout_sec: z
          .number()
          .int()
          .min(10)
          .max(600)
          .optional()
          .describe("Command timeout inside the sandbox, default 120 seconds."),
        network: z
          .boolean()
          .optional()
          .describe("Allow network access inside the sandbox (default false)."),
      },
      annotations: { destructiveHint: true },
    },
    async ({ command, timeout_sec, network }) => {
      if (!existsSync(SANDBOX_EXE)) {
        return fail(
          new Error(
            "Windows Sandbox is not installed. Enable it in an elevated PowerShell:\n" +
              "  dism.exe /online /enable-feature /featurename:Containers-DisposableClientVM /all /norestart\n" +
              "then reboot Windows.",
          ),
        );
      }

      const jobId = randomUUID();
      const jobDir = join(tmpdir(), "computer-access", "sandbox", jobId);
      const sandboxDir = "C:\\Users\\WDAGUtilityAccount\\Desktop\\job";
      const resultPath = join(jobDir, "result.json");
      const stdoutPath = join(jobDir, "stdout.txt");
      const stderrPath = join(jobDir, "stderr.txt");
      const timeoutSec = timeout_sec ?? 120;

      try {
        mkdirSync(jobDir, { recursive: true });

        const commandScript = `$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$OutputEncoding = [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
${command}
`;
        writeFileSync(join(jobDir, "command.ps1"), "\uFEFF" + commandScript, "utf8");

        const runnerScript = `$ErrorActionPreference = 'Continue'
$job = $PSScriptRoot
$out = Join-Path $job 'stdout.txt'
$err = Join-Path $job 'stderr.txt'
$cmd = Join-Path $job 'command.ps1'
$p = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File', $cmd) -Wait -PassThru -RedirectStandardOutput $out -RedirectStandardError $err -WindowStyle Hidden
$result = [ordered]@{
  exitCode = $p.ExitCode
  finished = (Get-Date).ToString('o')
}
($result | ConvertTo-Json -Compress) | Set-Content -LiteralPath (Join-Path $job 'result.json') -Encoding UTF8
Start-Sleep -Milliseconds 800
shutdown.exe /s /t 0
`;
        writeFileSync(join(jobDir, "run.ps1"), "\uFEFF" + runnerScript, "utf8");

        const wsb = `<Configuration>
  <Networking>${network ? "Enable" : "Disable"}</Networking>
  <ClipboardRedirection>Disable</ClipboardRedirection>
  <PrinterRedirection>Disable</PrinterRedirection>
  <MappedFolders>
    <MappedFolder>
      <HostFolder>${xmlEscape(jobDir)}</HostFolder>
      <SandboxFolder>${sandboxDir}</SandboxFolder>
      <ReadOnly>false</ReadOnly>
    </MappedFolder>
  </MappedFolders>
  <LogonCommand>
    <Command>powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ${sandboxDir}\\run.ps1</Command>
  </LogonCommand>
</Configuration>
`;
        const wsbPath = join(jobDir, "sandbox.wsb");
        writeFileSync(wsbPath, wsb, "utf8");

        const launcher = spawn(SANDBOX_EXE, [wsbPath], {
          detached: true,
          stdio: "ignore",
          windowsHide: false,
        });
        launcher.unref();

        // VM boot + logon + command + shutdown. Startup alone takes 10-40 s.
        const arrived = await waitForFile(resultPath, (timeoutSec + 120) * 1000);
        if (!arrived) {
          return fail(
            new Error(
              `Windows Sandbox did not return a result within ${timeoutSec + 120}s. ` +
                `The feature may need a reboot, or the VM is still running. Job folder: ${jobDir}`,
            ),
          );
        }

        const rawResult = JSON.parse(readFileSync(resultPath, "utf8").replace(/^\uFEFF/, ""));
        const stdout = existsSync(stdoutPath) ? readFileSync(stdoutPath, "utf8") : "";
        const stderr = existsSync(stderrPath) ? readFileSync(stderrPath, "utf8") : "";
        const body = [
          `Windows Sandbox — exit code ${rawResult.exitCode ?? "?"} (network ${network ? "on" : "off"}, timeout ${timeoutSec}s)`,
          "--- stdout ---",
          truncate(stdout.trimEnd()),
          "--- stderr ---",
          truncate(stderr.trimEnd()),
        ].join("\n");

        try {
          rmSync(jobDir, { recursive: true, force: true });
        } catch {
          /* the VM may still hold the mapped folder */
        }
        return ok(body);
      } catch (err) {
        return fail(err);
      }
    },
  );
}
