import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import pino from "pino";
import { describe, expect, it, vi } from "vitest";
import type { AmpClient } from "./amp-client.js";
import { buildServer } from "./server.js";

async function connect(amp: unknown, allowWrites: boolean): Promise<Client> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await buildServer(amp as AmpClient, pino({ level: "silent" }), allowWrites).connect(a);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(b);
  return client;
}

const text = (r: unknown) => (r as { content: { text: string }[] }).content[0].text;

describe("tools", () => {
  it("registers only read-only tools unless writes are allowed", async () => {
    const ro = (await (await connect({}, false)).listTools()).tools;
    expect(ro.length).toBeGreaterThan(0);
    expect(ro.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);

    const rw = (await (await connect({}, true)).listTools()).tools;
    const writes = rw.filter((t) => !ro.some((r) => r.name === t.name));
    expect(writes.map((t) => t.name)).toContain("amp_start_application");
    expect(
      writes.every(
        (t) => t.annotations?.readOnlyHint === false && t.annotations.destructiveHint !== undefined,
      ),
    ).toBe(true);
  });

  it("starts the application inside the instance, and the instance by name", async () => {
    const Start = vi.fn().mockResolvedValue({ Status: true });
    const StartInstance = vi.fn().mockResolvedValue({ Status: true });
    const amp = {
      withInstance: (_id: string, fn: (i: unknown) => unknown) => fn({ Core: { Start } }),
      withController: (fn: (c: unknown) => unknown) => fn({ ADSModule: { StartInstance } }),
      getInstanceName: async () => "Rust01",
    };
    const client = await connect(amp, true);
    await client.callTool({ name: "amp_start_application", arguments: { instanceId: "x" } });
    expect(Start).toHaveBeenCalledOnce();
    expect(StartInstance).not.toHaveBeenCalled();
    await client.callTool({ name: "amp_start_instance", arguments: { instanceId: "x" } });
    expect(StartInstance).toHaveBeenCalledWith("Rust01");
  });

  it("flags a refused action as an error and keeps AMP stack traces out of replies", async () => {
    const withInstance = vi
      .fn()
      .mockResolvedValueOnce({ content: [], isError: true })
      .mockRejectedValueOnce(new Error("API call failed: Nope\n   at GSMyAdmin.Secret()"));
    withInstance.mockImplementationOnce((_id: string, fn: (i: unknown) => unknown) =>
      fn({ Core: { Start: async () => ({ Status: false, Reason: "busy" }) } }),
    );
    const client = await connect({ withInstance }, true);
    const call = () => client.callTool({ name: "amp_start_application", arguments: { instanceId: "x" } });
    await call();
    const failed = await call();
    expect(failed.isError).toBe(true);
    expect(text(failed)).toBe("API call failed: Nope");
    const refused = await call();
    expect(refused.isError).toBe(true);
    expect(text(refused)).toContain("busy");
  });
});
