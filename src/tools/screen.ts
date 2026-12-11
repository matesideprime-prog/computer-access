import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { psNative } from "../native.js";
import { fail, ok } from "./common.js";

export function registerScreen(server: McpServer): void {
  server.registerTool(
    "screen_info",
    {
      title: "Screen info",
      description:
        "Describe the display setup: virtual screen bounds, every monitor (bounds, primary) and the current cursor position.",
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const script = `
Add-Type -AssemblyName System.Windows.Forms
$vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
"virtual_screen: $($vs.X),$($vs.Y) $($vs.Width)x$($vs.Height)"
"cursor: " + [Comp]::GetPos()
$i = 0
foreach ($s in [System.Windows.Forms.Screen]::AllScreens) {
    $i++
    $b = $s.Bounds
    $wa = $s.WorkingArea
    "monitor_\${i}: $($s.DeviceName) primary=$($s.Primary) bounds=$($b.X),$($b.Y) $($b.Width)x$($b.Height) workarea=$($wa.X),$($wa.Y) $($wa.Width)x$($wa.Height)"
}
`;
        return ok(await psNative(script, 20_000));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    "pixel_color",
    {
      title: "Pixel color",
      description: "Read the screen color at absolute screen coordinates (hex + RGB).",
      inputSchema: {
        x: z.number().int().describe("Screen X."),
        y: z.number().int().describe("Screen Y."),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ x, y }) => {
      try {
        const script = `
Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap 1, 1
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen(${x}, ${y}, 0, 0, (New-Object System.Drawing.Size 1, 1))
$c = $bmp.GetPixel(0, 0)
$g.Dispose(); $bmp.Dispose()
"#{0:X2}{1:X2}{2:X2} ({0}, {1}, {2})" -f $c.R, $c.G, $c.B
`;
        return ok(await psNative(script, 20_000));
      } catch (err) {
        return fail(err);
      }
    },
  );
}
