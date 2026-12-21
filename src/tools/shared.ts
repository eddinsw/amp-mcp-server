import { z } from "zod";

export const instanceIdField = {
  instanceId: z.string().describe("Instance UUID, as returned by amp_list_instances"),
};

// Hints for MCP clients, e.g. to decide which calls need a confirmation.
export const READ_ONLY = { readOnlyHint: true };
export const WRITE = { readOnlyHint: false, destructiveHint: false };
export const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true };

// AMP reports a refused action as an ActionResult with Status: false, not as an error.
const isFailedAction = (value: unknown): boolean =>
  typeof value === "object" && value !== null && "Status" in value && value.Status === false;

export const jsonContent = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
  ...(isFailedAction(value) && { isError: true }),
});
