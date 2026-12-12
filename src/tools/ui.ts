import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { psNative } from "../native.js";
import { assertProcessInputAllowed } from "../security.js";
import { fail, ok, windowResolveLines } from "./common.js";

const RESOLVE_SCHEMA = {
  hwnd: z.number().int().optional().describe("Window handle from list_windows."),
  pid: z.number().int().optional().describe("Process id owning the window."),
  title_contains: z.string().optional().describe("Case-insensitive part of the window title."),
};

function resolveBlock(hwnd?: number, pid?: number, title?: string): string {
  const lines = windowResolveLines({ hwnd, pid, title_contains: title });
  return `
${lines.join("\n")}
if ($h -eq [IntPtr]::Zero) { throw "Window not found ($how)" }
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::FromHandle($h)
if ($null -eq $root) { throw "No UI Automation element for $how" }
`;
}

async function windowProcessName(hwnd?: number, pid?: number, title?: string): Promise<string> {
  const lines = windowResolveLines({ hwnd, pid, title_contains: title });
  const script = `${lines.join("\n")}
if ($h -eq [IntPtr]::Zero) { throw "Window not found ($how)" }
[Comp]::GetWindowProcess($h.ToInt64())
`;
  return (await psNative(script, 15_000)).trim();
}

export function registerUi(server: McpServer): void {
  server.registerTool(
    "ui_tree",
    {
      title: "UI Automation tree",
      description:
        "Dump UI Automation elements of a window (buttons, edits, menu items) with their names, control types and bounds. " +
        "Use it to find reliable targets for ui_action instead of guessing coordinates.",
      inputSchema: {
        ...RESOLVE_SCHEMA,
        max_nodes: z.number().int().min(1).max(1000).optional().describe("Maximum elements (default 200)."),
        include_empty: z.boolean().optional().describe("Include elements without a name (default false)."),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ hwnd, pid, title_contains, max_nodes, include_empty }) => {
      try {
        if (!hwnd && !pid && !title_contains) return fail(new Error("Provide hwnd, pid or title_contains."));
        const script = String.raw`${resolveBlock(hwnd, pid, title_contains)}
$all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
"type|name|automationId|bounds"
$count = 0
for ($i = 0; $i -lt $all.Count -and $count -lt ${max_nodes ?? 200}; $i++) {
    $e = $all.Item($i)
    $name = $e.Current.Name
    if (-not ${include_empty ? "$true" : "$false"}) {
        if ([string]::IsNullOrWhiteSpace($name)) { continue }
    }
    $ct = $e.Current.ControlType.ProgrammaticName -replace '^ControlType\.', ''
    $r = $e.Current.BoundingRectangle
    $aid = $e.Current.AutomationId
    "$ct|$name|$aid|$([int]$r.X),$([int]$r.Y),$([int]$r.Width),$([int]$r.Height)"
    $count++
}
if ($count -eq 0) { "no elements" }
`;
        return ok(await psNative(script, 60_000));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "ui_action",
    {
      title: "UI Automation action",
      description:
        "Act on a UI element by its name (and optional control type): invoke a button, toggle a checkbox, select a tab, " +
        "expand a combo, or set a text value. Falls back to clicking the element's center for plain `click`.",
      inputSchema: {
        ...RESOLVE_SCHEMA,
        name: z.string().min(1).describe("Element name (visible text), exact or substring."),
        action: z
          .enum(["invoke", "click", "toggle", "select", "expand", "collapse", "set_value", "focus"])
          .describe("Action to perform."),
        value: z.string().optional().describe("Value for set_value."),
        control_type: z.string().optional().describe("Optional control type filter, e.g. `Button`, `Edit`, `TabItem`."),
        exact: z.boolean().optional().describe("Require an exact name match (default false = substring)."),
      },
    },
    async ({ hwnd, pid, title_contains, name, action, value, control_type, exact }) => {
      try {
        if (!hwnd && !pid && !title_contains) return fail(new Error("Provide hwnd, pid or title_contains."));
        assertProcessInputAllowed(await windowProcessName(hwnd, pid, title_contains));
        const nameQ = JSON.stringify(name);
        const typeFilter = control_type
          ? `$wantType = 'ControlType.' + ${JSON.stringify(control_type)}`
          : `$wantType = $null`;
        const script = String.raw`${resolveBlock(hwnd, pid, title_contains)}
$needle = ${nameQ}
$exact = ${exact ? "$true" : "$false"}
${typeFilter}
$all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
$target = $null
for ($i = 0; $i -lt $all.Count; $i++) {
    $e = $all.Item($i)
    $n = $e.Current.Name
    if ([string]::IsNullOrWhiteSpace($n)) { continue }
    if ($exact) { if ($n -ne $needle) { continue } } else { if (-not $n.Contains($needle)) { continue } }
    if ($wantType -and $e.Current.ControlType.ProgrammaticName -ne $wantType) { continue }
    $target = $e
    break
}
if ($null -eq $target) { throw "Element not found: $needle" }

$p = $null
$done = $false
switch (${JSON.stringify(action)}) {
    "invoke" {
        if ($target.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) { $p.Invoke(); $done = $true; "invoked" }
    }
    "toggle" {
        if ($target.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$p)) { $p.Toggle(); $done = $true; "toggled" }
    }
    "select" {
        if ($target.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$p)) { $p.Select(); $done = $true; "selected" }
    }
    "expand" {
        if ($target.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$p)) { $p.Expand(); $done = $true; "expanded" }
    }
    "collapse" {
        if ($target.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$p)) { $p.Collapse(); $done = $true; "collapsed" }
    }
    "set_value" {
        if ($target.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$p)) { $p.SetValue(${JSON.stringify(value ?? "")}); $done = $true; "value set" }
    }
    "focus" {
        $target.SetFocus(); $done = $true; "focused"
    }
}
if (-not $done) {
    $r = $target.Current.BoundingRectangle
    $cx = [int]($r.X + $r.Width / 2)
    $cy = [int]($r.Y + $r.Height / 2)
    [Comp]::MoveTo($cx, $cy)
    Start-Sleep -Milliseconds 80
    [Comp]::Click('left', 1) | Out-Null
    "clicked at $cx,$cy"
} else {
    " $needle"
}
`;
        return ok(await psNative(script, 60_000));
      } catch (err) {
        return fail(err);
      }
    },
  );
}
