import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import { SecurityError } from "../security.js";
import { psQuote } from "../powershell.js";

export const MAX_TEXT = 40_000;

export function ok(text: string): CallToolResult {
  return {
    content: [
      { type: "text", text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) + "\n… (truncated)" : text },
    ],
  };
}

export function fail(err: unknown): CallToolResult {
  const message = err instanceof Error ? err.message : String(err);
  if (err instanceof SecurityError) {
    return { content: [{ type: "text", text: `Blocked by security policy: ${message}` }], isError: true };
  }
  return { content: [{ type: "text", text: `Error: ${message}` }], isError: true };
}

export function expandPath(p: string): string {
  const expanded = p.replace(/^~(?=$|[\\/])/, homedir());
  return isAbsolute(expanded) ? expanded : resolve(homedir(), expanded);
}

export function truncate(text: string, max = MAX_TEXT): string {
  return text.length > max ? text.slice(0, max) + "\n… (truncated)" : text;
}

/**
 * PowerShell lines that resolve a window handle by hwnd, pid or title into
 * `$h` (IntPtr) and `$how` (human readable description).
 */
export function windowResolveLines(opts: {
  hwnd?: number;
  pid?: number;
  title_contains?: string;
}): string[] {
  if (opts.hwnd) return [`$h = [IntPtr]${opts.hwnd}; $how = 'hwnd ${opts.hwnd}'`];
  if (opts.pid) {
    return [
      `$v = [Comp]::FindWindowByPid(${opts.pid})
if ($v -eq 0) {
    $pname = (Get-Process -Id ${opts.pid} -ErrorAction SilentlyContinue).ProcessName
    if ($pname) { $v = [Comp]::FindWindowByProcessName($pname) }
}
$h = [IntPtr]$v; $how = 'pid ${opts.pid}'`,
    ];
  }
  if (opts.title_contains) {
    return [
      `$v = [Comp]::FindWindowByTitle(${psQuote(opts.title_contains)}); $h = [IntPtr]$v; $how = 'title'`,
    ];
  }
  return [];
}
