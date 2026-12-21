import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

const trustProxy = async (value?: string) =>
  (
    await loadConfig({
      AMP_URL: "http://amp",
      AMP_USERNAME: "u",
      AMP_PASSWORD: "p",
      MCP_TRUST_PROXY: value,
    })
  ).http.trustProxy;

describe("MCP_TRUST_PROXY", () => {
  it("turns a hop count into a number and leaves other values alone", async () => {
    expect(await trustProxy("1")).toBe(1);
    expect(await trustProxy("loopback")).toBe("loopback");
    expect(await trustProxy("10.0.0.5/32")).toBe("10.0.0.5/32");
    expect(await trustProxy(undefined)).toBeUndefined();
    expect(await trustProxy("")).toBeFalsy();
  });

  it("rejects 'true'", async () => {
    await expect(trustProxy("true")).rejects.toThrow(/hop count/);
  });
});
