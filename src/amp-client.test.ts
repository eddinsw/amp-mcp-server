import { beforeEach, describe, expect, it, vi } from "vitest";

const ads = vi.hoisted(() => ({
  APILogin: vi.fn(),
  InstanceLogin: vi.fn(),
  ADSModule: { GetInstances: vi.fn() },
}));

vi.mock("@neuralnexus/ampapi", () => ({
  ADS: class {
    constructor() {
      return ads;
    }
  },
}));

import { AmpClient } from "./amp-client.js";

// Shape taken from a real AMP error: the stack trace always mentions IWebSession.
const ampError = (title: string) =>
  new Error(`API call failed: ${title}: details\n   at X.InvokeAPI(IWebSession session, JObject data)`);

const entry = (n: number) => ({
  Timestamp: `t${n}`,
  Source: "s",
  SourceId: "",
  Type: "Console",
  Contents: `line ${n}`,
});

const client = () =>
  new AmpClient({ baseUri: "http://amp", username: "u", password: "p", allowWrites: true });

beforeEach(() => {
  vi.resetAllMocks();
  ads.APILogin.mockResolvedValue({ success: true });
  ads.ADSModule.GetInstances.mockResolvedValue([
    { FriendlyName: "T", InstanceId: "t", AvailableInstances: [{ InstanceID: "id-1", InstanceName: "Rust01", Module: "Rust" }] },
  ]);
});

describe("AmpClient", () => {
  it("does not re-run a call that failed for a non-auth reason", async () => {
    const fn = vi.fn().mockRejectedValue(ampError("NullReferenceException"));
    ads.InstanceLogin.mockResolvedValue({});
    await expect(client().withController(fn)).rejects.toThrow(/NullReference/);
    await expect(client().withInstance("id-1", fn)).rejects.toThrow(/NullReference/);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("logs in again and retries once when unauthorized", async () => {
    const fn = vi.fn().mockRejectedValueOnce(ampError("Unauthorized Access")).mockResolvedValue("ok");
    await expect(client().withController(fn)).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(ads.APILogin).toHaveBeenCalledTimes(2);
  });

  it("reports a refused instance login and does not cache it", async () => {
    const amp = client();
    const handle = {};
    ads.InstanceLogin.mockResolvedValueOnce(undefined).mockResolvedValue(handle);
    await expect(amp.getInstance("id-1")).rejects.toThrow(/refused the login to instance Rust01/);
    await expect(amp.getInstance("id-1")).resolves.toBe(handle);
  });

  it("keeps console entries across reads, without replayed duplicates, capped at 500", async () => {
    const amp = client();
    const GetUpdates = vi
      .fn()
      .mockResolvedValueOnce({ ConsoleEntries: [entry(1), entry(2)] })
      .mockResolvedValueOnce({ ConsoleEntries: [] })
      .mockResolvedValueOnce({ ConsoleEntries: [entry(2), entry(3)] })
      .mockResolvedValueOnce({ ConsoleEntries: Array.from({ length: 600 }, (_, i) => entry(i + 4)) });
    ads.InstanceLogin.mockResolvedValue({ Core: { GetUpdates } });

    await amp.getConsole("id-1");
    expect(await amp.getConsole("id-1")).toHaveLength(2);
    expect((await amp.getConsole("id-1")).map((e) => e.Timestamp)).toEqual(["t1", "t2", "t3"]);
    const capped = await amp.getConsole("id-1");
    expect(capped).toHaveLength(500);
    expect(capped.at(-1)?.Timestamp).toBe("t603");
  });

  it("maps an instance ID to the name AMP's lifecycle calls expect", async () => {
    await expect(client().getInstanceName("id-1")).resolves.toBe("Rust01");
    await expect(client().getInstanceName("nope")).rejects.toThrow(/Instance not found/);
  });
});
