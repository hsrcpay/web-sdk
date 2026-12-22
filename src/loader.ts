import { HsrcpayError } from "./errors.js";
import type { Hsrcpay, HsrcpayFactory, HsrcpayOptions } from "./types.js";

/** The only place the browser runtime is served from. */
export const HSRCPAY_JS_URL = "https://js.hsrcpay.com/v1/hsrcpay.js";

const HSRCPAY_JS_ORIGIN = "https://js.hsrcpay.com";
const LOCAL_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1"]);
const DEFAULT_TIMEOUT_MS = 15_000;

export type LoadHsrcpayOptions = HsrcpayOptions & {
  /**
   * Script URL; default `https://js.hsrcpay.com/v1/hsrcpay.js`. Only `https://js.hsrcpay.com` or a local
   * `localhost` / `127.0.0.1` build (development) is accepted.
   */
  scriptUrl?: string;
  /** How long to wait for the script; default 15000 ms. */
  timeoutMs?: number;
};

/** The parts of a `<script>` element the loader uses. */
export type ScriptElementLike = {
  src: string;
  async: boolean;
  addEventListener(type: "load" | "error", listener: () => void): void;
  removeEventListener(type: "load" | "error", listener: () => void): void;
  remove(): void;
};

/** The browser globals the loader touches, injected so tests can fix them. */
export type LoaderEnv = {
  window: { Hsrcpay?: HsrcpayFactory };
  document: {
    querySelectorAll(selector: "script"): ArrayLike<{ src: string }>;
    createElement(tag: "script"): ScriptElementLike;
    head: { appendChild(node: ScriptElementLike): unknown } | null;
    body: { appendChild(node: ScriptElementLike): unknown } | null;
  };
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
};

export type LoadHsrcpay = (publishableKey: string, options?: LoadHsrcpayOptions) => Promise<Hsrcpay | null>;

const loadError = (code: string, message: string) => new HsrcpayError({ type: "load_error", code, message });
const validationError = (code: string, message: string) =>
  new HsrcpayError({ type: "validation_error", code, message });

/** A secret key never runs in a browser; anything that is not `pk_live_` / `pk_test_` is refused here already. */
export function assertPublishableKey(key: unknown): asserts key is string {
  if (typeof key !== "string" || key === "") {
    throw validationError("invalid_publishable_key", "loadHsrcpay needs a publishable key (pk_live_... or pk_test_...).");
  }
  if (/^(sk|rk)_/.test(key)) {
    throw validationError(
      "secret_key_in_browser",
      "A secret key must never reach a browser. Pass the publishable key (pk_live_... or pk_test_...) and rotate the leaked secret key.",
    );
  }
  if (!/^pk_(live|test)_[A-Za-z0-9_]+$/.test(key)) {
    throw validationError("invalid_publishable_key", "The publishable key must start with pk_live_ or pk_test_.");
  }
}

/** Returns the absolute script URL, refusing any host other than js.hsrcpay.com or a local development build. */
export function resolveScriptUrl(scriptUrl: string | undefined): string {
  if (scriptUrl === undefined) return HSRCPAY_JS_URL;
  let url: URL;
  try {
    url = new URL(scriptUrl);
  } catch {
    throw validationError("invalid_script_url", `scriptUrl is not an absolute URL: ${scriptUrl}`);
  }
  const local = LOCAL_HOSTS.has(url.hostname) && (url.protocol === "http:" || url.protocol === "https:");
  if (url.origin !== HSRCPAY_JS_ORIGIN && !local) {
    throw validationError(
      "script_origin_refused",
      "hsrcpay.js is served only from https://js.hsrcpay.com (or a localhost build in development).",
    );
  }
  return url.href;
}

function findScript(env: LoaderEnv, src: string): ScriptElementLike | null {
  const scripts = env.document.querySelectorAll("script");
  for (let i = 0; i < scripts.length; i += 1) {
    const script = scripts[i];
    if (script && script.src === src) return script as ScriptElementLike;
  }
  return null;
}

function waitForFactory(env: LoaderEnv, src: string, timeoutMs: number): Promise<HsrcpayFactory> {
  const ready = env.window.Hsrcpay;
  if (ready) return Promise.resolve(ready);

  return new Promise<HsrcpayFactory>((resolve, reject) => {
    let script = findScript(env, src);
    if (!script) {
      const parent = env.document.head ?? env.document.body;
      if (!parent) {
        reject(loadError("no_document", "hsrcpay.js needs a document with a <head> or <body>."));
        return;
      }
      script = env.document.createElement("script");
      script.src = src;
      script.async = true;
      parent.appendChild(script);
    }
    const target = script;

    const settle = () => {
      env.clearTimeout(timer);
      target.removeEventListener("load", onLoad);
      target.removeEventListener("error", onError);
    };
    const fail = (error: HsrcpayError) => {
      settle();
      // A finished <script> never fires again: without this the next call would wait on a dead tag.
      target.remove();
      reject(error);
    };
    const onLoad = () => {
      const factory = env.window.Hsrcpay;
      if (!factory) return fail(loadError("script_invalid", "hsrcpay.js loaded but did not define window.Hsrcpay."));
      settle();
      resolve(factory);
    };
    const onError = () => fail(loadError("script_failed", `Could not load ${src}.`));
    const timer = env.setTimeout(
      () => fail(loadError("script_timeout", `${src} did not load within ${timeoutMs} ms.`)),
      timeoutMs,
    );

    target.addEventListener("load", onLoad);
    target.addEventListener("error", onError);
  });
}

/**
 * Builds a `loadHsrcpay` over the given environment. `getEnv` returns null on the server, where the loader resolves
 * null without touching any global.
 */
export function createLoader(getEnv: () => LoaderEnv | null): LoadHsrcpay {
  const pending = new Map<string, Promise<HsrcpayFactory>>();

  return async (publishableKey, options = {}) => {
    assertPublishableKey(publishableKey);
    const src = resolveScriptUrl(options.scriptUrl);
    const env = getEnv();
    if (!env) return null;

    let factoryPromise = pending.get(src);
    if (!factoryPromise) {
      factoryPromise = waitForFactory(env, src, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      pending.set(src, factoryPromise);
      // A failed load may be retried with a new call.
      factoryPromise.catch(() => pending.delete(src));
    }
    const factory = await factoryPromise;

    const runtimeOptions: HsrcpayOptions = {};
    if (options.apiBase !== undefined) runtimeOptions.apiBase = options.apiBase;
    if (options.locale !== undefined) runtimeOptions.locale = options.locale;
    if (options.appearance !== undefined) runtimeOptions.appearance = options.appearance;
    return factory(publishableKey, runtimeOptions);
  };
}

function browserEnv(): LoaderEnv | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  return {
    window: window as unknown as LoaderEnv["window"],
    document: document as unknown as LoaderEnv["document"],
    setTimeout: (handler, ms) => window.setTimeout(handler, ms),
    clearTimeout: (handle) => window.clearTimeout(handle as number),
  };
}

/**
 * Loads `https://js.hsrcpay.com/v1/hsrcpay.js` once and returns an `Hsrcpay` for the publishable key. Resolves null
 * on the server (no `window`), so it is safe to call during server rendering. Rejects with an `HsrcpayError` for a
 * bad key, a refused script URL or a script that fails to load.
 */
export const loadHsrcpay: LoadHsrcpay = createLoader(browserEnv);
