import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["dist/index.js"],
  cwd: process.cwd(),
  stderr: "inherit",
});

const client = new Client({ name: "smoke", version: "0.0.0" }, { capabilities: {} });
await client.connect(transport);

const tools = await client.listTools();
console.log("TOOLS:", tools.tools.map((t) => t.name).join(", "));

const run = await client.callTool({
  name: "run_command",
  arguments: { command: "Write-Output 'привет из powershell'; Write-Output $PSVersionTable.PSVersion.ToString()" },
});
console.log("RUN:", run.content[0].text, "isError:", run.isError ?? false);

const wins = await client.callTool({ name: "list_windows", arguments: {} });
console.log("WINDOWS:", wins.content[0].text.split("\n").slice(0, 6).join("\n"));

const shot = await client.callTool({ name: "screenshot", arguments: {} });
const img = shot.content.find((c) => c.type === "image");
console.log("SHOT text:", shot.content[0].text);
console.log("SHOT image bytes(base64):", img ? img.data.length : "none");

await client.close();
