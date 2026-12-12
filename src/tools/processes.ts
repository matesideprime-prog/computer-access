import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { psNative } from "../native.js";
import { psQuote } from "../powershell.js";
import { assertProcessAllowed } from "../security.js";
import { fail, ok } from "./common.js";

export function registerProcesses(server: McpServer): void {
  server.registerTool(
    "process_list",
    {
      title: "List processes",
      description:
        "List running processes sorted by memory usage: pid, name, RAM (MB), start time, main window title. " +
        "Optional name filter (wildcards allowed, e.g. `chrome*`).",
      inputSchema: {
        name_filter: z.string().optional().describe("Wildcard filter for the process name, e.g. `chrome*`."),
        limit: z.number().int().min(1).max(500).optional().describe("Maximum rows (default 40)."),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ name_filter, limit }) => {
      try {
        const filter = psQuote(name_filter ?? "*");
        const script = `
$procs = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like ${filter} } | Sort-Object WorkingSet64 -Descending | Select-Object -First ${limit ?? 40}
"pid|name|ram_mb|started|window"
foreach ($p in $procs) {
    $start = ''
    try { $start = $p.StartTime.ToString('yyyy-MM-dd HH:mm') } catch { }
    $title = ''
    try { $title = $p.MainWindowTitle } catch { }
    "$($p.Id)|$($p.ProcessName)|$([int]($p.WorkingSet64 / 1MB))|$start|$title"
}
`;
        return ok(await psNative(script, 30_000));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "process_kill",
    {
      title: "Kill process",
      description: "Force-terminate a process by pid or by name. Requires confirm=true.",
      inputSchema: {
        pid: z.number().int().positive().optional().describe("Process id."),
        name: z.string().optional().describe("Process name without .exe, e.g. `notepad`."),
        confirm: z.boolean().describe("Must be true to actually kill."),
      },
      annotations: { destructiveHint: true },
    },
    async ({ pid, name, confirm }) => {
      try {
        if (!confirm) return fail(new Error("Refused: pass confirm=true to kill a process."));
        if (!pid && !name) return fail(new Error("Provide pid or name."));
        if (name) assertProcessAllowed(name);
        if (pid) {
          const processName = await psNative(`(Get-Process -Id ${pid} -ErrorAction Stop).ProcessName`, 10_000);
          assertProcessAllowed(processName);
        }
        const target = pid ? `-Id ${pid}` : `-Name ${psQuote(name!)}`;
        return ok(await psNative(`Stop-Process ${target} -Force -ErrorAction Stop; "killed ${pid ?? name}"`, 20_000));
      } catch (err) {
        return fail(err);
      }
    },
  );
}
