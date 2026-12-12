import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { auditTail, security, securitySummary } from "../security.js";
import { fail, ok } from "./common.js";

export function registerSecurity(server: McpServer): void {
  server.registerTool(
    "security_status",
    {
      title: "Security status",
      description:
        "Show the active sandbox policy: constrained PowerShell, write roots, protected paths, " +
        "blocked commands/apps/processes, network rules, rate limit and the audit log location. " +
        "Optionally return the most recent audit entries. Configuration is edited on disk, not by tools.",
      inputSchema: {
        audit_lines: z
          .number()
          .int()
          .min(0)
          .max(100)
          .optional()
          .describe("Include this many recent audit entries (default 0)."),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ audit_lines }) => {
      try {
        const parts = [securitySummary()];
        if ((audit_lines ?? 0) > 0) {
          parts.push("--- recent audit ---", auditTail(audit_lines));
        }
        if (security.sandbox.enabled && security.sandbox.powershell !== "constrained") {
          parts.push("WARNING: PowerShell is running in FULL language mode (sandbox.powershell).");
        }
        return ok(parts.join("\n"));
      } catch (err) {
        return fail(err);
      }
    },
  );
}
