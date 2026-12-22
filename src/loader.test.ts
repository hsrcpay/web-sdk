import { describe, expect, test } from "bun:test";
import { HsrcpayError, isHsrcpayError } from "./errors";
import { createLoader, HSRCPAY_JS_URL, loadHsrcpay, resolveScriptUrl, type LoaderEnv, type ScriptElementLike } from "./loader";
import type { Hsrcpay, HsrcpayFactory, HsrcpayOptions } from "./types";

class FakeScript implements ScriptElementLike {
  src = "";
  async = false;
  private listeners = new Map<string, Set<() => void>>();
  addEventListener(type: "load" | "error", listener: () => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: "load" | "error", listener: () => void) {
    this.listeners.get(type)?.delete(listener);
  }
  removed = false;
  remove() {
    this.removed = true;
  }
  fire(type: "load" | "error") {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener();
  }
  listenerCount() {
    return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0);
  }
}

const fakeInstance = (key: string, options?: HsrcpayOptions): Hsrcpay & { key: string; options?: HsrcpayOptions } => ({
  key,
  options,
  elements: () => {
    throw new Error("not used");
  },
  confirmPayment: async () => ({ error: { type: "api_error", code: "x", message: "x" } }),
  handleNextAction: async () => ({ error: { type: "api_error", code: "x", message: "x" } }),
  retrievePayment: async () => ({ error: { type: "api_error", code: "x", message: "x" } }),
});

function makeFactory(): HsrcpayFactory {
  return Object.assign((key: string, options?: HsrcpayOptions) => fakeInstance(key, options), { version: "1.0.0" });
}

function makeEnv(existing: FakeScript[] = []) {
  const appended: FakeScript[] = [];
  const timers: { handler: () => void; ms: number; cleared: boolean }[] = [];
  const env: LoaderEnv = {
    window: {},
    document: {
      querySelectorAll: () => [...existing, ...appended].filter((script) => !script.removed),
      createElement: () => new FakeScript(),
      head: { appendChild: (node) => appended.push(node as FakeScript) },
      body: null,
    },
    setTimeout: (handler, ms) => {
      const timer = { handler, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimeout: (handle) => {
      (handle as { cleared: boolean }).cleared = true;
    },
  };
  return { env, appended, timers };
}

const PK = "pk_test_abc123";

describe("loadHsrcpay", () => {
  test("resolves null on the server without touching globals", async () => {
    expect(typeof window).toBe("undefined");
    expect(await loadHsrcpay(PK)).toBeNull();
  });

  test("injects hsrcpay.js once and builds an instance with the options", async () => {
    const { env, appended, timers } = makeEnv();
    const load = createLoader(() => env);

    const appearance = { theme: "dark" as const, variables: { colorPrimary: "#ff6600" }, displayName: "Shop" };
    const first = load(PK, { apiBase: "https://api.example.test", locale: "tr", appearance });
    const second = load("pk_live_other");
    expect(appended).toHaveLength(1);
    expect(appended[0]!.src).toBe(HSRCPAY_JS_URL);
    expect(appended[0]!.async).toBe(true);

    env.window.Hsrcpay = makeFactory();
    appended[0]!.fire("load");

    const a = (await first) as ReturnType<typeof fakeInstance>;
    const b = (await second) as ReturnType<typeof fakeInstance>;
    expect(a.key).toBe(PK);
    expect(a.options).toEqual({ apiBase: "https://api.example.test", locale: "tr", appearance });
    expect(b.key).toBe("pk_live_other");
    expect(b.options).toEqual({});
    expect(timers[0]!.cleared).toBe(true);
    expect(appended[0]!.listenerCount()).toBe(0);
  });

  test("uses window.Hsrcpay when it is already there", async () => {
    const { env, appended } = makeEnv();
    env.window.Hsrcpay = makeFactory();
    const instance = (await createLoader(() => env)(PK)) as ReturnType<typeof fakeInstance>;
    expect(instance.key).toBe(PK);
    expect(appended).toHaveLength(0);
  });

  test("reuses a script tag the page already has", async () => {
    const existing = new FakeScript();
    existing.src = HSRCPAY_JS_URL;
    const { env, appended } = makeEnv([existing]);
    const pending = createLoader(() => env)(PK);
    env.window.Hsrcpay = makeFactory();
    existing.fire("load");
    expect(await pending).not.toBeNull();
    expect(appended).toHaveLength(0);
  });

  test("rejects with load_error on a script error and retries on the next call", async () => {
    const { env, appended } = makeEnv();
    const load = createLoader(() => env);
    const failed = load(PK);
    appended[0]!.fire("error");
    const error = await failed.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HsrcpayError);
    expect(error).toMatchObject({ type: "load_error", code: "script_failed" });

    const retry = load(PK);
    // A browser never fires a failed tag again, so the retry needs a new one.
    expect(appended).toHaveLength(2);
    expect(appended[0]!.removed).toBe(true);
    env.window.Hsrcpay = makeFactory();
    appended[1]!.fire("load");
    expect(await retry).not.toBeNull();
    expect(appended[1]!.removed).toBe(false);
  });

  test("retries after a tag of the page that failed before the call", async () => {
    const dead = new FakeScript();
    dead.src = HSRCPAY_JS_URL;
    const { env, appended, timers } = makeEnv([dead]);
    const load = createLoader(() => env);
    const failed = load(PK);
    timers[0]!.handler();
    await expect(failed).rejects.toMatchObject({ code: "script_timeout" });
    const retry = load(PK);
    expect(appended).toHaveLength(1);
    env.window.Hsrcpay = makeFactory();
    appended[0]!.fire("load");
    expect(await retry).not.toBeNull();
  });

  test("rejects when the script loads without defining window.Hsrcpay", async () => {
    const { env, appended } = makeEnv();
    const pending = createLoader(() => env)(PK);
    appended[0]!.fire("load");
    await expect(pending).rejects.toMatchObject({ type: "load_error", code: "script_invalid" });
  });

  test("rejects after the timeout", async () => {
    const { env, timers } = makeEnv();
    const pending = createLoader(() => env)(PK, { timeoutMs: 500 });
    expect(timers[0]!.ms).toBe(500);
    timers[0]!.handler();
    await expect(pending).rejects.toMatchObject({ type: "load_error", code: "script_timeout" });
  });

  test("refuses secret and malformed keys before loading anything", async () => {
    const { env, appended } = makeEnv();
    const load = createLoader(() => env);
    await expect(load("sk_live_123")).rejects.toMatchObject({ code: "secret_key_in_browser" });
    await expect(load("rk_test_123")).rejects.toMatchObject({ code: "secret_key_in_browser" });
    await expect(load("pk_prod_123")).rejects.toMatchObject({ code: "invalid_publishable_key" });
    await expect(load("")).rejects.toMatchObject({ type: "validation_error", code: "invalid_publishable_key" });
    expect(appended).toHaveLength(0);
  });

  test("refuses a script from any other host", async () => {
    const { env } = makeEnv();
    await expect(
      createLoader(() => env)(PK, { scriptUrl: "https://cdn.example.com/hsrcpay.js" }),
    ).rejects.toMatchObject({ code: "script_origin_refused" });
  });
});

describe("resolveScriptUrl", () => {
  test("accepts js.hsrcpay.com and local builds only", () => {
    expect(resolveScriptUrl(undefined)).toBe(HSRCPAY_JS_URL);
    expect(resolveScriptUrl("https://js.hsrcpay.com/v1/hsrcpay.js")).toBe(HSRCPAY_JS_URL);
    expect(resolveScriptUrl("http://localhost:5180/v1/hsrcpay.js")).toBe("http://localhost:5180/v1/hsrcpay.js");
    expect(resolveScriptUrl("http://127.0.0.1:5180/v1/hsrcpay.js")).toBe("http://127.0.0.1:5180/v1/hsrcpay.js");
    expect(() => resolveScriptUrl("http://js.hsrcpay.com/v1/hsrcpay.js")).toThrow(HsrcpayError);
    expect(() => resolveScriptUrl("https://js.hsrcpay.com.evil.test/v1/hsrcpay.js")).toThrow(HsrcpayError);
    expect(() => resolveScriptUrl("/v1/hsrcpay.js")).toThrow(HsrcpayError);
  });
});

describe("isHsrcpayError", () => {
  test("knows error data and instances", () => {
    expect(isHsrcpayError({ type: "card_error", code: "invalid_number", message: "m" })).toBe(true);
    expect(isHsrcpayError(new HsrcpayError({ type: "load_error", code: "c", message: "m", status: 0 }))).toBe(true);
    expect(isHsrcpayError({ type: "other", code: "c", message: "m" })).toBe(false);
    expect(isHsrcpayError(new Error("x"))).toBe(false);
    expect(isHsrcpayError(null)).toBe(false);
  });
});
