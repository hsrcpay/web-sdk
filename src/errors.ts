import type { HsrcpayErrorData, HsrcpayErrorType } from "./types.js";

/** Thrown by the loader; the runtime resolves with `{ error }` data instead of throwing. */
export class HsrcpayError extends Error implements HsrcpayErrorData {
  readonly type: HsrcpayErrorType;
  readonly code: string;
  readonly status?: number;
  readonly paymentId?: string;
  readonly declineCode?: string;

  constructor(data: HsrcpayErrorData) {
    super(data.message);
    this.name = "HsrcpayError";
    this.type = data.type;
    this.code = data.code;
    if (data.status !== undefined) this.status = data.status;
    if (data.paymentId !== undefined) this.paymentId = data.paymentId;
    if (data.declineCode !== undefined) this.declineCode = data.declineCode;
  }
}

const ERROR_TYPES: ReadonlySet<string> = new Set<HsrcpayErrorType>([
  "card_error",
  "validation_error",
  "api_error",
  "authentication_error",
  "origin_refused",
  "network_error",
  "next_action_error",
  "load_error",
]);

/** True for an `HsrcpayError` or any `{ type, code, message }` the runtime returns. */
export function isHsrcpayError(value: unknown): value is HsrcpayErrorData {
  if (!value || typeof value !== "object") return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.type === "string" &&
    ERROR_TYPES.has(obj.type) &&
    typeof obj.code === "string" &&
    typeof obj.message === "string"
  );
}
