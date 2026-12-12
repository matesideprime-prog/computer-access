#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, resolve } from "node:path";
import { z } from "zod";
import { psNative } from "./native.js";
import { psQuote, runPowerShell } from "./powershell.js";
import {
  SecurityError,
  assertAppAllowed,
  assertCommandAllowed,
  assertCommandPathsAllowed,
  assertPathAllowed,
  assertProcessInputAllowed,
  auditCall,
  rateLimitOk,
  security,
} from "./security.js";
import { registerFiles } from "./tools/files.js";
import { registerNet } from "./tools/net.js";
import { registerProcesses } from "./tools/processes.js";
import { registerSandbox } from "./tools/sandbox.js";
import { registerScreen } from "./tools/screen.js";
import { registerSecurity } from "./tools/security.js";
import { registerSystem } from "./tools/system.js";
import { registerUi } from "./tools/ui.js";
import { registerWindows } from "./tools/windows.js";

const MAX_TEXT = 40_000;

function ok(text: string): CallToolResult {
  return { content: [{ type: "text", text: text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) + "\n… (truncated)" : text }] };
}

function fail(err: unknown): CallToolResult {
  const message = err instanceof Error ? err.message : String(err);
  if (err instanceof SecurityError) {
    return { content: [{ type: "text", text: `Blocked by security policy: ${message}` }], isError: true };
  }
  return { content: [{ type: "text", text: `Error: ${message}` }], isError: true };
}

function expandPath(p: string): string {
  const expanded = p.replace(/^~(?=$|[\\/])/, homedir());
  return isAbsolute(expanded) ? expanded : resolve(homedir(), expanded);
}

function normalizeCombo(spec: string): string {
  let s = spec.trim().toLowerCase().replace(/\s+/g, "");
  if (s.endsWith("++")) s = s.slice(0, -2) + "+plus";
  return s;
}

/** Refuses keyboard/mouse input into terminals, UAC and admin tools. */
async function assertPointInputAllowed(x?: number, y?: number): Promise<void> {
  if (!security.sandbox.enabled || security.sandbox.allow_terminal_input) return;
  const script =
    x !== undefined && y !== undefined
      ? `[Comp]::ProcessAtPoint(${x}, ${y})`
      : `[Comp]::GetForegroundProcess()`;
  const processName = await psNative(script, 10_000);
  assertProcessInputAllowed(processName);
}

const server = new McpServer(
  { name: "computer-access", version: "0.5.0" },
  {
    instructions:
      "Tools for controlling a Windows computer. Use list_windows/focus_window to switch apps, " +
      "ui_tree/ui_action to reliably click controls by name, press_keys and type_text to operate the focused app, " +
      "mouse_move/mouse_click/scroll/mouse_drag for pointer actions, screenshot to see the screen (optionally a region), " +
      "launch_app to start programs and run_command for shell tasks. " +
      "file_* manage files on disk, process_* inspect and stop processes, window_action moves/closes windows, " +
      "clipboard_* read and write the clipboard, system_info/screen_info/pixel_color inspect the machine, " +
      "volume controls audio, notify shows toasts, http_request/download_file access the network, " +
      "lock_screen and power_action (requires confirm=true) control the session. " +
      "A security sandbox is active: dangerous commands, protected paths, terminals/UAC input and " +
      "private-network requests are blocked, and every call is audited. Use security_status to inspect it. " +
      "For untrusted code use sandbox_run, which executes inside a disposable Windows Sandbox VM. " +
      "Coordinates are absolute virtual-screen pixels.",
  },
);

// Audit and rate-limit every tool call, including tools that never throw.
const originalRegisterTool = server.registerTool.bind(server) as any;
(server as any).registerTool = (name: string, definition: any, handler: any) => {
  const wrapped = async (...args: any[]) => {
    if (!rateLimitOk()) {
      auditCall({ tool: name, args: args[0], decision: "blocked", detail: "rate limit exceeded" });
      return {
        content: [{ type: "text", text: "Blocked by security policy: rate limit exceeded, try again later." }],
        isError: true,
      };
    }
    const started = Date.now();
    try {
      const result = await handler(...args);
      const text = result?.content?.find((item: any) => item.type === "text")?.text ?? "";
      const decision = result?.isError
        ? text.includes("Blocked by security policy")
          ? "blocked"
          : "error"
        : "ok";
      auditCall({
        tool: name,
        args: args[0],
        decision,
        detail: decision === "ok" ? undefined : text.slice(0, 500),
        durationMs: Date.now() - started,
      });
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      auditCall({
        tool: name,
        args: args[0],
        decision: err instanceof SecurityError ? "blocked" : "error",
        detail: message,
        durationMs: Date.now() - started,
      });
      throw err;
    }
  };
  return originalRegisterTool(name, definition, wrapped);
};

server.registerTool(
  "run_command",
  {
    title: "Run PowerShell command",
    description:
      "Run a PowerShell command/script on the Windows machine and return stdout, stderr and exit code. " +
      "Use it for file operations, process management, system info, or anything not covered by the other tools. " +
      "Runs as the current user with full permissions. Default working directory is the user's home folder.",
    inputSchema: {
      command: z.string().min(1).describe("PowerShell code to execute."),
      cwd: z.string().optional().describe("Working directory. Defaults to the user's home folder."),
      timeout_ms: z.number().int().min(1000).max(600_000).optional().describe("Timeout in milliseconds (default 60000)."),
    },
  },
  async ({ command, cwd, timeout_ms }) => {
    try {
      assertCommandAllowed(command);
      assertCommandPathsAllowed(command);
      const dir = expandPath(cwd ?? homedir());
      const script = `Set-Location -LiteralPath ${psQuote(dir)}\n${command}\n`;
      const res = await runPowerShell(script, timeout_ms ?? 60_000, {
        languageMode: security.sandbox.enabled ? security.sandbox.powershell : "full",
      });
      const parts = [
        `exit_code: ${res.exitCode}${res.timedOut ? " (timed out, killed)" : ""}`,
        `cwd: ${dir}`,
        "--- stdout ---",
        res.stdout.trimEnd(),
        "--- stderr ---",
        res.stderr.trimEnd(),
      ];
      return ok(parts.join("\n"));
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "launch_app",
  {
    title: "Launch program",
    description:
      "Start a program, open a file/folder, or trigger a protocol handler (e.g. " +
      "`C:\\Games\\Game.exe`, `notepad`, `steam://rungameid/730`, `ms-settings:`). Returns the process id when available.",
    inputSchema: {
      path: z.string().min(1).describe("Executable, document, folder or URI to launch."),
      args: z.string().optional().describe("Command-line arguments as one string, e.g. `--windowed --name \"Player\"`."),
      working_dir: z.string().optional().describe("Working directory for the new process."),
    },
  },
  async ({ path, args, working_dir }) => {
    try {
      assertAppAllowed(path);
      const target = path;
      const argPart = args ? ` -ArgumentList ${psQuote(args)}` : "";
      const wdPart = working_dir ? ` -WorkingDirectory ${psQuote(expandPath(working_dir))}` : "";
      const script = `
$target = ${psQuote(target)}
$p = $null
try { $p = Start-Process -FilePath $target${argPart}${wdPart} -PassThru } catch { }
if ($null -eq $p) { Start-Process -FilePath $target${argPart}${wdPart} }
if ($null -ne $p) {
    Start-Sleep -Milliseconds 300
    if ($p.HasExited) {
        "pid=" + $p.Id + " process=" + $p.ProcessName + " (process exited right after start - the app probably reused an existing instance or handed off to another process)"
    } else {
        "pid=" + $p.Id + " process=" + $p.ProcessName
    }
} else {
    "started (no process id - likely a protocol handler or shell link)"
}
`;
      const out = await psNative(script, 20_000);
      return ok(out || "started");
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "list_windows",
  {
    title: "List windows",
    description: "List visible top-level windows: handle (hwnd), process id, process name and title.",
    inputSchema: {},
    annotations: { readOnlyHint: true },
  },
  async () => {
    try {
      const out = await psNative(`[Comp]::ListWindows()`, 20_000);
      const lines = out.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length === 0) return ok("No visible windows with a title.");
      const body = lines
        .map((l) => {
          const [hwnd, pid, proc, ...title] = l.split("\t");
          return `${hwnd}\t${pid}\t${proc}\t${title.join("\t")}`;
        })
        .join("\n");
      return ok(`hwnd\tpid\tprocess\ttitle\n${body}`);
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "focus_window",
  {
    title: "Focus window",
    description: "Bring a window to the foreground and give it keyboard focus.",
    inputSchema: {
      title_contains: z.string().optional().describe("Case-insensitive part of the window title."),
      pid: z.number().int().optional().describe("Process id of the window to focus."),
      hwnd: z.number().int().optional().describe("Window handle from list_windows."),
    },
  },
  async ({ title_contains, pid, hwnd }) => {
    try {
      if (!title_contains && !pid && !hwnd) return fail(new Error("Provide title_contains, pid or hwnd."));
      const lines: string[] = [];
      if (hwnd) lines.push(`$h = [IntPtr]${hwnd}; $how = 'hwnd ${hwnd}'`);
      else if (pid)
        lines.push(`$v = [Comp]::FindWindowByPid(${pid})
if ($v -eq 0) {
    $pname = (Get-Process -Id ${pid} -ErrorAction SilentlyContinue).ProcessName
    if ($pname) { $v = [Comp]::FindWindowByProcessName($pname) }
}
$h = [IntPtr]$v; $how = 'pid ${pid}'`);
      else lines.push(`$v = [Comp]::FindWindowByTitle(${psQuote(title_contains!)}); $h = [IntPtr]$v; $how = 'title'`);
      const script = `
${lines.join("\n")}
if ($h -eq [IntPtr]::Zero) { throw "Window not found ($how)" }
if (-not [Comp]::Focus($h)) { throw "Could not bring the window to the foreground" }
Start-Sleep -Milliseconds 150
"focused $how -> hwnd " + $h.ToInt64()
`;
      return ok(await psNative(script, 20_000));
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "press_keys",
  {
    title: "Press keys",
    description:
      "Press a key or a key combination in the focused window. " +
      "Examples: `enter`, `tab`, `esc`, `f5`, `ctrl+s`, `ctrl+shift+esc`, `alt+tab`, `win+r`, `ctrl+a`, `shift+up`.",
    inputSchema: {
      keys: z.string().min(1).describe("Key combination, e.g. `ctrl+s`."),
      repeat: z.number().int().min(1).max(100).optional().describe("How many times to press (default 1)."),
    },
  },
  async ({ keys, repeat }) => {
    try {
      await assertPointInputAllowed();
      const combo = normalizeCombo(keys);
      return ok(await psNative(`[Comp]::PressCombo(${psQuote(combo)}, ${repeat ?? 1})`, 20_000));
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "type_text",
  {
    title: "Type text",
    description:
      "Type text into the focused window using Unicode keyboard events (works with Cyrillic, Chinese, emoji, etc.). " +
      "Use `\\n` for Enter and `\\t` for Tab.",
    inputSchema: {
      text: z.string().min(1).describe("Text to type."),
    },
  },
  async ({ text }) => {
    try {
      await assertPointInputAllowed();
      return ok(await psNative(`[Comp]::TypeText(${psQuote(text)})`, 60_000));
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "mouse_move",
  {
    title: "Move mouse",
    description: "Move the mouse cursor to absolute screen coordinates (virtual screen pixels).",
    inputSchema: {
      x: z.number().int().describe("Screen X coordinate."),
      y: z.number().int().describe("Screen Y coordinate."),
    },
  },
  async ({ x, y }) => {
    try {
      const pos = await psNative(`[Comp]::MoveTo(${x}, ${y}); [Comp]::GetPos()`, 20_000);
      return ok(`cursor at ${pos}`);
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "mouse_click",
  {
    title: "Click mouse",
    description:
      "Click a mouse button, optionally moving the cursor to (x, y) first. " +
      "Double-click with clicks=2, right-click with button='right'.",
    inputSchema: {
      button: z.enum(["left", "right", "middle"]).optional().describe("Mouse button (default left)."),
      clicks: z.number().int().min(1).max(10).optional().describe("Number of clicks (default 1)."),
      x: z.number().int().optional().describe("Optional X coordinate to move to before clicking."),
      y: z.number().int().optional().describe("Optional Y coordinate to move to before clicking."),
    },
  },
  async ({ button, clicks, x, y }) => {
    try {
      await assertPointInputAllowed(x, y);
      const move = x !== undefined && y !== undefined ? `[Comp]::MoveTo(${x}, ${y}); Start-Sleep -Milliseconds 60; ` : "";
      return ok(await psNative(`${move}[Comp]::Click(${psQuote(button ?? "left")}, ${clicks ?? 1})`, 20_000));
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "scroll",
  {
    title: "Scroll",
    description: "Scroll the mouse wheel. Positive values scroll up, negative down.",
    inputSchema: {
      notches: z.number().int().min(-100).max(100).describe("Wheel notches; positive = up, negative = down."),
      x: z.number().int().optional().describe("Optional X coordinate to move to first."),
      y: z.number().int().optional().describe("Optional Y coordinate to move to first."),
    },
  },
  async ({ notches, x, y }) => {
    try {
      const move = x !== undefined && y !== undefined ? `[Comp]::MoveTo(${x}, ${y}); Start-Sleep -Milliseconds 60; ` : "";
      return ok(await psNative(`${move}[Comp]::Scroll(${notches})`, 20_000));
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "mouse_drag",
  {
    title: "Drag mouse",
    description: "Drag with a mouse button from one screen point to another (e.g. move a window or select text).",
    inputSchema: {
      from_x: z.number().int().describe("Start X."),
      from_y: z.number().int().describe("Start Y."),
      to_x: z.number().int().describe("End X."),
      to_y: z.number().int().describe("End Y."),
      button: z.enum(["left", "right", "middle"]).optional().describe("Mouse button (default left)."),
    },
  },
  async ({ from_x, from_y, to_x, to_y, button }) => {
    try {
      await assertPointInputAllowed(from_x, from_y);
      const b = button ?? "left";
      return ok(
        await psNative(`[Comp]::Drag(${from_x}, ${from_y}, ${to_x}, ${to_y}, ${psQuote(b)})`, 30_000),
      );
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "screenshot",
  {
    title: "Screenshot",
    description:
      "Capture the screen (or a region) and return it as a PNG image plus the coordinate mapping. " +
      "By default captures all monitors. The image may be downscaled; use the reported scale factor to convert " +
      "image pixels back to screen coordinates.",
    inputSchema: {
      x: z.number().int().optional().describe("Region left edge (screen coordinates)."),
      y: z.number().int().optional().describe("Region top edge (screen coordinates)."),
      width: z.number().int().min(1).optional().describe("Region width (requires x, y and height too)."),
      height: z.number().int().min(1).optional().describe("Region height (requires x, y and width too)."),
      max_width: z
        .number()
        .int()
        .min(0)
        .max(7680)
        .optional()
        .describe("Downscale the image so it is not wider than this (default 1568, 0 = no downscale)."),
      save_path: z.string().optional().describe("Optional path to also save the PNG to (absolute or ~-relative)."),
    },
    annotations: { readOnlyHint: true },
  },
  async ({ x, y, width, height, max_width, save_path }) => {
    try {
      const maxW = max_width ?? 1568;
      const outPath = save_path ? assertPathAllowed(save_path, "write") : "";
      const hasRegion = x !== undefined && y !== undefined && width !== undefined && height !== undefined;
      const regionBlock = hasRegion
        ? `$left = ${x}; $top = ${y}; $srcW = ${width}; $srcH = ${height}`
        : `$vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
$left = $vs.Left; $top = $vs.Top; $srcW = $vs.Width; $srcH = $vs.Height`;
      const script = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
${regionBlock}
$maxW = ${maxW}
$scale = 1.0
if ($maxW -gt 0 -and $srcW -gt $maxW) { $scale = $maxW / $srcW }
$w = [int][Math]::Round($srcW * $scale)
$h = [int][Math]::Round($srcH * $scale)
if ($w -lt 1) { $w = 1 }
if ($h -lt 1) { $h = 1 }
$full = New-Object System.Drawing.Bitmap $srcW, $srcH
$g1 = [System.Drawing.Graphics]::FromImage($full)
$g1.CopyFromScreen($left, $top, 0, 0, $full.Size)
$g1.Dispose()
if ($w -ne $srcW -or $h -ne $srcH) {
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $g2 = [System.Drawing.Graphics]::FromImage($bmp)
    $g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g2.DrawImage($full, 0, 0, $w, $h)
    $g2.Dispose()
    $full.Dispose()
} else {
    $bmp = $full
}
$dir = Join-Path $env:TEMP 'computer-access\\shots'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$path = Join-Path $dir ('shot-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '.png')
$bmp.Save($path, [System.Drawing.Imaging.ImageFormat]::Png)
$bmp.Dispose()
$path + '|' + $left + '|' + $top + '|' + $srcW + '|' + $srcH + '|' + $w + '|' + $h
`;
      const line = await psNative(script, 30_000);
      const [shotPath, leftStr, topStr, srcWStr, srcHStr, wStr, hStr] = line.trim().split("|");
      const left = Number(leftStr);
      const top = Number(topStr);
      const srcW = Number(srcWStr);
      const srcH = Number(srcHStr);
      const imgW = Number(wStr);
      const imgH = Number(hStr);
      const factor = srcW / imgW;

      let fileToRead = shotPath;
      if (outPath) {
        mkdirSync(dirname(outPath), { recursive: true });
        copyFileSync(shotPath, outPath);
        fileToRead = outPath;
      }

      const data = readFileSync(fileToRead).toString("base64");
      const mapping =
        factor === 1
          ? `image ${imgW}x${imgH} maps 1:1 to screen pixels; virtual screen origin (${left}, ${top}).`
          : `image ${imgW}x${imgH} is scaled ${factor.toFixed(3)}x down from ${srcW}x${srcH}; ` +
            `convert image pixel (ix, iy) to screen coordinates: x = ${left} + round(ix * ${factor.toFixed(3)}), ` +
            `y = ${top} + round(iy * ${factor.toFixed(3)}).`;
      const text = `Screenshot saved to: ${fileToRead}\n${mapping}`;

      return {
        content: [
          { type: "text", text },
          { type: "image", data, mimeType: "image/png" },
        ],
      };
    } catch (err) {
      return fail(err);
    }
  },
);

async function main() {
  registerFiles(server);
  registerProcesses(server);
  registerWindows(server);
  registerScreen(server);
  registerUi(server);
  registerNet(server);
  registerSystem(server);
  registerSecurity(server);
  registerSandbox(server);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("computer-access is running");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
