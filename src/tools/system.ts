import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { psNative } from "../native.js";
import { psQuote } from "../powershell.js";
import { fail, ok } from "./common.js";

export function registerSystem(server: McpServer): void {
  server.registerTool(
    "system_info",
    {
      title: "System information",
      description:
        "Report OS version, host name, uptime, CPU, RAM, disks, battery, time zone and local time.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const script = `
$os = Get-CimInstance Win32_OperatingSystem
$cs = Get-CimInstance Win32_ComputerSystem
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$up = (Get-Date) - $os.LastBootUpTime
"os: $($os.Caption) $($os.Version) build $($os.BuildNumber)"
"host: $([Environment]::MachineName)  user: $($env:USERNAME)  domain: $($cs.Domain)"
"uptime: $([int]$up.TotalDays)d $($up.Hours)h $($up.Minutes)m"
"cpu: $($cpu.Name.Trim())  cores=$($cpu.NumberOfCores) threads=$($cpu.NumberOfLogicalProcessors) load=$($cpu.LoadPercentage)%"
"ram: " + [math]::Round($os.FreePhysicalMemory / 1MB, 1) + " GB free of " + [math]::Round($cs.TotalPhysicalMemory / 1GB, 1) + " GB"
foreach ($d in Get-CimInstance Win32_LogicalDisk -Filter "DriveType=3") {
    $size = 0; $free = 0
    if ($d.Size) { $size = [math]::Round($d.Size / 1GB, 1) }
    if ($d.FreeSpace) { $free = [math]::Round($d.FreeSpace / 1GB, 1) }
    "disk $($d.DeviceID) $free GB free of $size GB"
}
$bat = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1
if ($bat) { "battery: $($bat.EstimatedChargeRemaining)% status=$($bat.BatteryStatus)" } else { "battery: none" }
"timezone: $((Get-TimeZone).DisplayName)  local_time: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
`;
        return ok(await psNative(script, 30_000));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "clipboard_read",
    {
      title: "Read clipboard",
      description: "Return the current clipboard text (empty if it holds non-text data).",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const script = `
Add-Type -AssemblyName System.Windows.Forms
$text = $null
for ($i = 0; $i -lt 10; $i++) {
    try { $text = [System.Windows.Forms.Clipboard]::GetText(); break } catch { Start-Sleep -Milliseconds 100 }
}
if ([string]::IsNullOrEmpty($text)) { "(clipboard is empty or contains non-text data)" } else { $text }
`;
        return ok(await psNative(script, 20_000));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "clipboard_write",
    {
      title: "Write clipboard",
      description: "Put text on the clipboard.",
      inputSchema: {
        text: z.string().describe("Text to copy."),
      },
    },
    async ({ text }) => {
      try {
        const script = `
Add-Type -AssemblyName System.Windows.Forms
$t = ${psQuote(text)}
for ($i = 0; $i -lt 10; $i++) {
    try { [System.Windows.Forms.Clipboard]::SetText($t); break } catch { Start-Sleep -Milliseconds 100 }
}
"copied " + $t.Length + " characters"
`;
        return ok(await psNative(script, 20_000));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "notify",
    {
      title: "Desktop notification",
      description: "Show a Windows toast notification with a title and message.",
      inputSchema: {
        title: z.string().min(1).describe("Notification title."),
        message: z.string().default("").describe("Notification body."),
      },
    },
    async ({ title, message }) => {
      try {
        const script = `
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
$template = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
$texts = $template.GetElementsByTagName('text')
$texts.Item(0).AppendChild($template.CreateTextNode(${psQuote(title)})) | Out-Null
$texts.Item(1).AppendChild($template.CreateTextNode(${psQuote(message)})) | Out-Null
$toast = [Windows.UI.Notifications.ToastNotification]::new($template)
$appId = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe'
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
"notification shown"
`;
        return ok(await psNative(script, 20_000));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "lock_screen",
    {
      title: "Lock screen",
      description: "Lock the Windows session (Win+L equivalent).",
      inputSchema: {},
      annotations: { destructiveHint: true },
    },
    async () => {
      try {
        return ok(await psNative(`rundll32.exe user32.dll,LockWorkStation; "screen locked"`, 15_000));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "power_action",
    {
      title: "Power action",
      description:
        "Shut down, restart, sleep, hibernate or log off the computer. Requires confirm=true. " +
        "Only use when the user explicitly asks for it.",
      inputSchema: {
        action: z.enum(["shutdown", "restart", "sleep", "hibernate", "logoff"]).describe("Power action."),
        confirm: z.boolean().describe("Must be true to actually perform it."),
      },
      annotations: { destructiveHint: true },
    },
    async ({ action, confirm }) => {
      try {
        if (!confirm) return fail(new Error("Refused: pass confirm=true to perform a power action."));
        const script = `
switch (${JSON.stringify(action)}) {
    'shutdown' { shutdown.exe /s /t 0 }
    'restart' { shutdown.exe /r /t 0 }
    'logoff' { shutdown.exe /l }
    'hibernate' { shutdown.exe /h }
    'sleep' { rundll32.exe powrprof.dll,SetSuspendState 0,1,0 }
}
"${action} requested"
`;
        return ok(await psNative(script, 15_000));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "volume",
    {
      title: "System volume",
      description: "Get or set the master volume (0-100) or mute/unmute the default output device.",
      inputSchema: {
        action: z.enum(["get", "set", "mute", "unmute"]).describe("Action."),
        level: z.number().int().min(0).max(100).optional().describe("Volume level for `set`."),
      },
    },
    async ({ action, level }) => {
      try {
        if (action === "get") return ok(await psNative(`[Comp]::VolumeGet()`, 20_000));
        if (action === "set") {
          if (level === undefined) return fail(new Error("Provide level (0-100) for action=set."));
          return ok(await psNative(`[Comp]::VolumeSet(${level})`, 20_000));
        }
        return ok(await psNative(`[Comp]::VolumeMute(${action === "mute" ? "$true" : "$false"})`, 20_000));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "wait",
    {
      title: "Wait",
      description: "Pause for N milliseconds — useful between UI actions (e.g. after launching an app).",
      inputSchema: {
        ms: z.number().int().min(50).max(300_000).describe("Milliseconds to wait."),
      },
    },
    async ({ ms }) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      return ok(`waited ${ms} ms`);
    },
  );
}
