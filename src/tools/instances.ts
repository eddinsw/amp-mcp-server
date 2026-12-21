import { lookupState } from "@neuralnexus/ampapi";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AmpClient } from "../amp-client.js";
import { withTrace, type Logger } from "../logger.js";
import { DESTRUCTIVE, instanceIdField, jsonContent, READ_ONLY, WRITE } from "./shared.js";

export function registerInstanceTools(
  server: McpServer,
  amp: AmpClient,
  log: Logger,
  allowWrites: boolean,
): void {
  server.registerTool(
    "amp_list_instances",
    {
      annotations: READ_ONLY,
      title: "List AMP instances",
      description:
        "Enumerate all instances managed by the AMP controller. Returns InstanceID, name, module type, running state, and parent target for each game-server instance.",
      inputSchema: {},
    },
    withTrace(log, "amp_list_instances", async () => {
      const instances = await amp.listInstances();
      return jsonContent(
        instances.map((i) => ({
          InstanceID: i.InstanceID,
          InstanceName: i.InstanceName,
          FriendlyName: i.FriendlyName,
          Module: i.Module,
          ModuleDisplayName: i.ModuleDisplayName,
          Running: i.Running,
          AppState: lookupState(i.AppState),
          Suspended: i.Suspended,
          Target: i.TargetFriendlyName,
        })),
      );
    }),
  );

  server.registerTool(
    "amp_get_instance_status",
    {
      annotations: READ_ONLY,
      title: "Get instance status",
      description:
        "Get state, uptime, and metrics (CPU, RAM, players) for a single AMP instance. Pass an InstanceID from amp_list_instances.",
      inputSchema: instanceIdField,
    },
    withTrace(log, "amp_get_instance_status", async ({ instanceId }) =>
      amp.withInstance(instanceId, async (inst) => {
        const status = await inst.Core.GetStatus();
        return jsonContent({ ...status, StateName: lookupState(status.State) });
      }),
    ),
  );

  server.registerTool(
    "amp_get_active_users",
    {
      annotations: READ_ONLY,
      title: "Get active users",
      description:
        "List currently connected users / players for one AMP instance. Returns a map of session UID to username.",
      inputSchema: instanceIdField,
    },
    withTrace(log, "amp_get_active_users", async ({ instanceId }) =>
      amp.withInstance(instanceId, async (inst) => jsonContent(await inst.Core.GetUserList())),
    ),
  );

  if (!allowWrites) return;

  server.registerTool(
    "amp_start_instance",
    {
      annotations: WRITE,
      title: "Start instance",
      description: 
        "Start a stopped AMP instance (the AMP process that hosts a game server). This does not necessarily start the game server itself: if the instance is Running but its AppState is Stopped, use amp_start_application.",
      inputSchema: instanceIdField,
    },
    withTrace(log, "amp_start_instance", async ({ instanceId }) =>
      amp.withController(async (c) => jsonContent(await c.ADSModule.StartInstance(await amp.getInstanceName(instanceId)))),
    ),
  );

  server.registerTool(
    "amp_stop_instance",
    {
      annotations: DESTRUCTIVE,
      title: "Stop instance",
      description: 
        "Stop a running AMP instance, including the game server in it. The instance is then unavailable to per-instance tools. To stop only the game server, use amp_stop_application.",
      inputSchema: instanceIdField,
    },
    withTrace(log, "amp_stop_instance", async ({ instanceId }) =>
      amp.withController(async (c) => jsonContent(await c.ADSModule.StopInstance(await amp.getInstanceName(instanceId)))),
    ),
  );

  server.registerTool(
    "amp_restart_instance",
    {
      annotations: DESTRUCTIVE,
      title: "Restart instance",
      description: 
        "Restart an AMP instance (the AMP process and the game server in it). To restart only the game server, use amp_restart_application.",
      inputSchema: instanceIdField,
    },
    withTrace(log, "amp_restart_instance", async ({ instanceId }) =>
      amp.withController(async (c) => jsonContent(await c.ADSModule.RestartInstance(await amp.getInstanceName(instanceId)))),
    ),
  );

  server.registerTool(
    "amp_start_application",
    {
      annotations: WRITE,
      title: "Start game server",
      description:
        "Start the game server inside an AMP instance. The instance itself must already be Running (see amp_list_instances); if not, use amp_start_instance first.",
      inputSchema: instanceIdField,
    },
    withTrace(log, "amp_start_application", async ({ instanceId }) =>
      amp.withInstance(instanceId, async (inst) => jsonContent(await inst.Core.Start())),
    ),
  );

  server.registerTool(
    "amp_stop_application",
    {
      annotations: DESTRUCTIVE,
      title: "Stop game server",
      description:
        "Stop the game server inside an AMP instance, disconnecting its players. The instance stays Running, so its status and console remain available.",
      inputSchema: instanceIdField,
    },
    withTrace(log, "amp_stop_application", async ({ instanceId }) =>
      amp.withInstance(instanceId, async (inst) => {
        // Core.Stop returns nothing; AMP reports failures by throwing.
        await inst.Core.Stop();
        return jsonContent({ ok: true, instanceId });
      }),
    ),
  );

  server.registerTool(
    "amp_restart_application",
    {
      annotations: DESTRUCTIVE,
      title: "Restart game server",
      description:
        "Restart the game server inside an AMP instance, disconnecting its players. The instance itself stays Running.",
      inputSchema: instanceIdField,
    },
    withTrace(log, "amp_restart_application", async ({ instanceId }) =>
      amp.withInstance(instanceId, async (inst) => jsonContent(await inst.Core.Restart())),
    ),
  );
}
