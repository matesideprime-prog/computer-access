import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface PsResult {
  stdout: string;
  stderr: string;
  exitCode: number;
  timedOut: boolean;
}

const SCRIPT_DIR = join(tmpdir(), "computer-access");
const PREAMBLE = `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
`;

/**
 * Runs a PowerShell script in a fresh process.
 * The script is written to a temporary .ps1 file with a UTF-8 BOM, so
 * Cyrillic and other non-ASCII text inside the script survives regardless
 * of the console code page.
 *
 * `languageMode: "constrained"` downgrades the session before running the
 * body: Add-Type, arbitrary .NET calls and COM are rejected. The server's own
 * native helper is NOT run through this path, only user `run_command` scripts.
 */
export function runPowerShell(
  script: string,
  timeoutMs = 60_000,
  options: { languageMode?: "full" | "constrained" } = {},
): Promise<PsResult> {
  return new Promise((resolve, reject) => {
    if (!existsSync(SCRIPT_DIR)) mkdirSync(SCRIPT_DIR, { recursive: true });
    const file = join(SCRIPT_DIR, `run-${randomUUID()}.ps1`);
    const lock = options.languageMode === "constrained" ? "$ExecutionContext.SessionState.LanguageMode = 'ConstrainedLanguage'\n" : "";
    writeFileSync(file, "\uFEFF" + PREAMBLE + lock + script, "utf8");

    const child = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", file],
      { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );

    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => (stdout += chunk));
    child.stderr.on("data", (chunk: string) => (stderr += chunk));

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, timeoutMs);

    const cleanup = () => {
      clearTimeout(timer);
      try {
        unlinkSync(file);
      } catch {
        /* ignore */
      }
    };

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ stdout, stderr, exitCode: code ?? -1, timedOut });
    });
  });
}

/** Quote a value as a PowerShell single-quoted literal. */
export function psQuote(value: string): string {
  return "'" + value.replace(/'/g, "''") + "'";
}
