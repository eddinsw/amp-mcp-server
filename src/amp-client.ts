import { ADS } from "@neuralnexus/ampapi";
import type { CommonAPI, ConsoleEntry, IADSInstance, Instance, LoginResult, UUID } from "@neuralnexus/ampapi";
import type { AmpConfig } from "./config.js";

export interface FlatInstance extends Instance {
  TargetFriendlyName: string;
  TargetId: UUID;
}

const MAX_CONSOLE_ENTRIES = 500;

// AMPAPI's apiCall throws Error("API call failed: <Title>: <Message>\n<StackTrace>").
// Match the first line only: AMP's stack traces mention IWebSession, so searching
// the whole message would treat every AMP error as an expired session and re-run
// the call, including writes. AMP rejects unauthorized calls before executing
// them, so retrying those is safe.
function isAuthError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return err.message.split("\n", 1)[0].toLowerCase().includes("unauthorized");
}

const consoleKey = (e: ConsoleEntry): string =>
  JSON.stringify([e.Timestamp, e.Source, e.Type, e.Contents]);

export class AmpClient {
  private readonly cfg: AmpConfig;
  private controllerPromise: Promise<ADS> | null = null;
  private readonly instanceCache = new Map<string, Promise<CommonAPI>>();
  private readonly consoleBuffers = new Map<string, ConsoleEntry[]>();

  constructor(cfg: AmpConfig) {
    this.cfg = cfg;
  }

  async getController(): Promise<ADS> {
    if (!this.controllerPromise) {
      this.controllerPromise = this.loginController().catch((err) => {
        this.controllerPromise = null;
        throw err;
      });
    }
    return this.controllerPromise;
  }

  /**
   * Run `fn` with a logged-in controller. On an auth-shaped error, evict the
   * cached session and retry once. Other errors propagate immediately.
   */
  async withController<T>(fn: (c: ADS) => Promise<T>): Promise<T> {
    try {
      return await fn(await this.getController());
    } catch (err) {
      if (!isAuthError(err)) throw err;
      this.controllerPromise = null;
      return fn(await this.getController());
    }
  }

  private async loginController(): Promise<ADS> {
    const ads = new ADS(this.cfg.baseUri, this.cfg.username, this.cfg.password);
    const result = (await ads.APILogin()) as LoginResult | undefined;
    if (!result || result.success === false) {
      const reason = result?.resultReason?.trim();
      const code = result?.result;
      const detail =
        reason ||
        (code === 0
          ? "invalid credentials or account not authorized for API access"
          : `result code ${code ?? "unknown"}`);
      throw new Error(`AMP login failed (${detail}). Verify AMP_USERNAME, AMP_PASSWORD, and that the account has the necessary AMP role.`);
    }
    return ads;
  }

  async listInstances(): Promise<FlatInstance[]> {
    return this.withController(async (controller) => {
      const targets = await controller.ADSModule.GetInstances();
      return targets.flatMap((t: IADSInstance) =>
        t.AvailableInstances.map(
          (inst): FlatInstance => ({
            ...inst,
            TargetFriendlyName: t.FriendlyName,
            TargetId: t.InstanceId,
          }),
        ),
      );
    });
  }

  async getInstance(instanceId: string): Promise<CommonAPI> {
    const cached = this.instanceCache.get(instanceId);
    if (cached) return cached;

    const promise = this.loginInstance(instanceId).catch((err) => {
      this.instanceCache.delete(instanceId);
      throw err;
    });
    this.instanceCache.set(instanceId, promise);
    return promise;
  }

  /**
   * Run `fn` with a logged-in instance handle. On an auth-shaped error,
   * evict that instance's cached session and retry once.
   */
  async withInstance<T>(instanceId: string, fn: (i: CommonAPI) => Promise<T>): Promise<T> {
    try {
      return await fn(await this.getInstance(instanceId));
    } catch (err) {
      if (!isAuthError(err)) throw err;
      this.instanceCache.delete(instanceId);
      return fn(await this.getInstance(instanceId));
    }
  }

  /**
   * Recent console entries, oldest first. AMP's GetUpdates only returns what is
   * new since this session's previous call, and all MCP clients share one
   * session, so entries are kept here for later reads.
   */
  async getConsole(instanceId: string): Promise<ConsoleEntry[]> {
    const { ConsoleEntries } = await this.withInstance(instanceId, (i) => i.Core.GetUpdates());
    // Read the buffer after the await so concurrent calls don't drop entries.
    const buffer = this.consoleBuffers.get(instanceId) ?? [];
    // A fresh session can replay history we already hold.
    const seen = new Set(buffer.map(consoleKey));
    const merged = [...buffer, ...ConsoleEntries.filter((e) => !seen.has(consoleKey(e)))].slice(
      -MAX_CONSOLE_ENTRIES,
    );
    this.consoleBuffers.set(instanceId, merged);
    return merged;
  }

  /** ADSModule lifecycle calls take the InstanceName, not the UUID. */
  async getInstanceName(instanceId: string): Promise<string> {
    return (await this.findInstance(instanceId)).InstanceName;
  }

  private async findInstance(instanceId: string): Promise<FlatInstance> {
    const inst = (await this.listInstances()).find((i) => i.InstanceID === instanceId);
    if (!inst) throw new Error(`Instance not found: ${instanceId}`);
    return inst;
  }

  private async loginInstance(instanceId: string): Promise<CommonAPI> {
    const inst = await this.findInstance(instanceId);
    const controller = await this.getController();
    // Typed as always returning a handle, but resolves undefined on a refused login.
    const api = (await controller.InstanceLogin<CommonAPI>(instanceId, inst.Module)) as
      | CommonAPI
      | undefined;
    if (!api) {
      throw new Error(
        `AMP refused the login to instance ${inst.InstanceName}. Check that the AMP account has access to it.`,
      );
    }
    return api;
  }
}
