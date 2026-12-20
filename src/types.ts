import type { Payment } from "@hsrcpay/sdk";

/**
 * The public contract of `https://js.hsrcpay.com/v1/hsrcpay.js`. The npm package only loads that script and types
 * what it puts on `window.Hsrcpay`; the runtime (Elements, `@hsrcpay/payment-runtime`, provider drivers, 3D Secure, live
 * events) lives on js.hsrcpay.com and is never bundled into a merchant site.
 */

/** The payment as the API returns it (snake_case), from the generated `@hsrcpay/sdk`. */
export type PublicPayment = Payment;

/** Card networks the card element detects. */
export type CardBrand = "visa" | "mastercard" | "amex" | "discover" | "troy" | "jcb" | "unionpay" | "diners";

/** Error kinds. `origin_refused` is the API's 403 `card_entry_origin_refused`; `load_error` comes from the loader. */
export type HsrcpayErrorType =
  | "card_error"
  | "validation_error"
  | "api_error"
  | "authentication_error"
  | "origin_refused"
  | "network_error"
  | "next_action_error"
  | "load_error";

/** An error as plain data: what `confirmPayment()` and friends resolve with, and what `HsrcpayError` carries. */
export type HsrcpayErrorData = {
  type: HsrcpayErrorType;
  /**
   * Stable machine code: the API error code for API errors, else a runtime code such as
   * `invalid_publishable_key`, `incomplete_card`, `invalid_number`, `invalid_expiry`, `invalid_cvc`,
   * `element_not_mounted`, `element_destroyed`, `three_ds_canceled`, `unsupported_next_action`, `script_failed`.
   */
  code: string;
  /** English text for logs; show your own copy to the customer. */
  message: string;
  /** HTTP status when the error came from the API. */
  status?: number;
  paymentId?: string;
  /** The provider's decline code on a `card_error`, when it gave one. */
  declineCode?: string;
};

export type HsrcpayOptions = {
  /**
   * API origin; default `https://api.hsrcpay.com`. Used on the merchant page only (merchant form mode,
   * `retrievePayment`, `handleNextAction`); the Elements iframe always uses its own built-in API origin.
   */
  apiBase?: string;
  /** BCP 47 locale for Elements copy; default the browser language. */
  locale?: string;
};

export type AppearanceTheme = "light" | "dark" | "auto";

/** Style keys Elements accepts; other keys are ignored. */
export type AppearanceVariables = Partial<
  Record<
    "colorText" | "colorDanger" | "colorBackground" | "colorPlaceholder" | "fontFamily" | "fontSize" | "borderRadius",
    string
  >
>;

export type ElementsOptions = {
  appearance?: { theme?: AppearanceTheme; variables?: AppearanceVariables };
  locale?: string;
};

export type CardElementOptions = {
  /** Same keys as `appearance.variables`, for this element only. */
  style?: AppearanceVariables;
  disabled?: boolean;
};

export type CardElementChangeEvent = {
  elementType: "card";
  empty: boolean;
  complete: boolean;
  /** Detected network, or null while unknown. Never any card digits. */
  brand: CardBrand | null;
  error: { code: string; message: string } | null;
};

export type CardElementEvents = {
  ready: { elementType: "card" };
  focus: { elementType: "card" };
  blur: { elementType: "card" };
  change: CardElementChangeEvent;
  loaderror: { elementType: "card"; error: HsrcpayErrorData };
};

export type CardElementEventName = keyof CardElementEvents;

export type CardElementHandler<E extends CardElementEventName> = (event: CardElementEvents[E]) => void;

/** The card inputs in an iframe from js.hsrcpay.com. The card never leaves the iframe. */
export interface CardElement {
  readonly elementType: "card";
  /** Mounts into an element or a CSS selector. */
  mount(target: string | HTMLElement): void;
  unmount(): void;
  destroy(): void;
  update(options: CardElementOptions): void;
  focus(): void;
  blur(): void;
  clear(): void;
  on<E extends CardElementEventName>(event: E, handler: CardElementHandler<E>): this;
  off<E extends CardElementEventName>(event: E, handler?: CardElementHandler<E>): this;
}

export interface Elements {
  /** One card element per `Elements`. */
  create(type: "card", options?: CardElementOptions): CardElement;
  getElement(type: "card"): CardElement | null;
}

/**
 * A card the merchant's own inputs collected (merchant form mode). It goes from the page to the hsrcpay API only,
 * never to the merchant server. The page origin must be a card entry origin of the account.
 */
export type CardInput = {
  number: string;
  expMonth: number;
  /** Four-digit year. */
  expYear: number;
  cvc: string;
  holderName?: string;
};

type ConfirmPaymentBase = {
  /** The payment the merchant server created with its secret key. */
  paymentId: string;
  /** Keep the card in the hsrcpay vault for later payments of the payment's customer. */
  savePaymentMethod?: boolean;
};

/** Elements mode: the card stays in the iframe. */
export type ConfirmPaymentWithElement = ConfirmPaymentBase & { element: CardElement; card?: never };

/** Merchant form mode: the merchant page holds the card. */
export type ConfirmPaymentWithCard = ConfirmPaymentBase & { card: CardInput; element?: never };

export type ConfirmPaymentParams = ConfirmPaymentWithElement | ConfirmPaymentWithCard;

/**
 * Never rejects for API or card errors. The payment state is a hint for the page; the merchant server learns the
 * final result by webhook.
 */
export type ConfirmPaymentResult =
  | { payment: PublicPayment; error?: undefined }
  | { payment?: PublicPayment; error: HsrcpayErrorData };

export type RetrievePaymentResult =
  | { payment: PublicPayment; error?: undefined }
  | { payment?: undefined; error: HsrcpayErrorData };

export interface Hsrcpay {
  elements(options?: ElementsOptions): Elements;
  /** prepare, confirm, next actions (provider scripts, 3D Secure) and continue, in one call. */
  confirmPayment(params: ConfirmPaymentParams): Promise<ConfirmPaymentResult>;
  /** Runs the payment's pending next action (for example after a page reload) and continues it. */
  handleNextAction(params: { paymentId: string }): Promise<ConfirmPaymentResult>;
  retrievePayment(params: { paymentId: string }): Promise<RetrievePaymentResult>;
}

/** What hsrcpay.js puts on `window.Hsrcpay`. */
export type HsrcpayFactory = ((publishableKey: string, options?: HsrcpayOptions) => Hsrcpay) & {
  readonly version: string;
};
