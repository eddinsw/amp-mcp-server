import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AmpClient } from "../amp-client.js";
import { withTrace, type Logger } from "../logger.js";
import { DESTRUCTIVE, READ_ONLY } from "./shared.js";

export function registerConsoleTools(
  server: McpServer,
  amp: AmpClient,
  log: Logger,
  allowWrites: boolean,
): void {
  server.registerTool(
    "amp_get_console_output",
    {
      annotations: READ_ONLY,
      title: "Get console output",
      description:
        "Read recent console output for one AMP instance, oldest first (up to 500 entries). History is collected from the first read after this server starts, so an empty first result does not mean the console is silent. Pass `lines` to limit to the most recent N entries.",
      inputSchema: {
        instanceId: z.string().describe("Instance UUID, as returned by amp_list_instances"),
        lines: z
          .number()
          .int()
          .positive()
          .max(500)
          .optional()
          .describe("Limit to the most recent N console entries (default: all held, up to 500)."),
      },
    },
    withTrace(log, "amp_get_console_output", async ({ instanceId, lines }) => {
      const all = await amp.getConsole(instanceId);
      const text = (lines ? all.slice(-lines) : all)
        .map((e) => `[${e.Timestamp}] [${e.Type}] ${e.Source}: ${e.Contents}`)
        .join("\n");
      return {
        content: [{ type: "text" as const, text: text || "(no console output)" }],
      };
    }),
  );

  if (!allowWrites) return;

  server.registerTool(
    "amp_send_console_command",
    {
      annotations: DESTRUCTIVE,
      title: "Send console command",
      description:
        "Send a command to one AMP instance's console (e.g. `say hello`, `op someuser`, `save-all`). Do NOT include a trailing newline.",
      inputSchema: {
        instanceId: z.string().describe("Instance UUID, as returned by amp_list_instances"),
        command: z.string().min(1).describe("Command text to send to the instance console."),
      },
    },
    withTrace(log, "amp_send_console_command", async ({ instanceId, command }) =>
      amp.withInstance(instanceId, async (inst) => {
        await inst.Core.SendConsoleMessage(command);
        return { content: [{ type: "text" as const, text: `sent: ${command}` }] };
      }),
    ),
  );
}
