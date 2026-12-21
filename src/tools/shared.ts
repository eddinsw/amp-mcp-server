import { z } from "zod";

export const instanceIdField = {
  instanceId: z.string().describe("Instance UUID, as returned by amp_list_instances"),
};

// AMP reports a refused action as an ActionResult with Status: false, not as an error.
const isFailedAction = (value: unknown): boolean =>
  typeof value === "object" && value !== null && "Status" in value && value.Status === false;

export const jsonContent = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
  ...(isFailedAction(value) && { isError: true }),
});
