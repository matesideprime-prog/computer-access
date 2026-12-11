import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { psNative } from "../native.js";
import { fail, ok, windowResolveLines } from "./common.js";

export function registerWindows(server: McpServer): void {
  server.registerTool(
    "window_action",
    {
      title: "Window action",
      description:
        "Manipulate a window: minimize, maximize, restore, close, hide, show, move/resize, or get its position. " +
        "Identify the window by hwnd, pid or title substring.",
      inputSchema: {
        action: z
          .enum(["minimize", "maximize", "restore", "close", "hide", "show", "move", "get"])
          .describe("What to do with the window."),
        hwnd: z.number().int().optional().describe("Window handle from list_windows."),
        pid: z.number().int().optional().describe("Process id owning the window."),
        title_contains: z.string().optional().describe("Case-insensitive part of the window title."),
        x: z.number().int().optional().describe("New X for move."),
        y: z.number().int().optional().describe("New Y for move."),
        width: z.number().int().min(1).optional().describe("New width for move (omit to keep)."),
        height: z.number().int().min(1).optional().describe("New height for move (omit to keep)."),
      },
    },
    async ({ action, hwnd, pid, title_contains, x, y, width, height }) => {
      try {
        if (!hwnd && !pid && !title_contains) {
          return fail(new Error("Provide hwnd, pid or title_contains."));
        }
        const resolve = windowResolveLines({ hwnd, pid, title_contains });
        const body =
          action === "get"
            ? `"position: " + [Comp]::WindowRect($h.ToInt64())`
            : `[Comp]::WindowAction($h.ToInt64(), '${action}', ${x ?? -200000}, ${y ?? -200000}, ${width ?? 0}, ${
                height ?? 0
              })`;
        const script = `
${resolve.join("\n")}
if ($h -eq [IntPtr]::Zero) { throw "Window not found ($how)" }
${body}
" [$how]"
`;
        return ok(await psNative(script, 20_000));
      } catch (err) {
        return fail(err);
      }
    },
  );
}
