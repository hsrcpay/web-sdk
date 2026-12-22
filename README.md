# @hsrcpay/web

HSRCPay for the browser. This package is a loader with TypeScript types: `loadHsrcpay()` adds
`https://js.hsrcpay.com/v1/hsrcpay.js` to the page and returns the `Hsrcpay` object that script defines. The runtime
(Elements iframe, prepare, confirm, provider drivers such as Stripe.js, 3D Secure, continue) is served only from
`js.hsrcpay.com` and is never bundled into your site, so the page and the iframe always run the same, hsrcpay-published
version (PCI DSS 6.4.3, 11.6.1). React: [`@hsrcpay/react`](https://github.com/hsrcpay/react-sdk).

```sh
bun add @hsrcpay/web
```

## Flow

1. Your server creates the payment with its secret key (`@hsrcpay/sdk`) and hands the payment id to the page.
2. The page calls `hsrcpay.confirmPayment()`; hsrcpay runs prepare, confirm, any next action and continue.
3. Your server learns the final result by webhook. The browser result is a hint for the page only.

## Elements (card inputs in our iframe)

The card stays in an iframe on `https://js.hsrcpay.com`; your page never sees it (PCI SAQ A). Nothing to register on
the account.

```ts
import { loadHsrcpay } from "@hsrcpay/web";

const hsrcpay = await loadHsrcpay("pk_test_...");
if (!hsrcpay) throw new Error("browser only");

const elements = hsrcpay.elements({ appearance: { theme: "auto", variables: { colorText: "#111" } } });
const card = elements.create("card");
card.mount("#card");
card.on("change", (event) => {
  payButton.disabled = !event.complete;
  errorText.textContent = event.error?.message ?? "";
});

payButton.onclick = async () => {
  const { payment, error } = await hsrcpay.confirmPayment({ paymentId, element: card });
  if (error) return showError(error.code);
  showStatus(payment.status);
};
```

Card element events: `ready`, `focus`, `blur`, `change` (`empty`, `complete`, `brand`, `error`; never card digits),
`loaderror`. Methods: `mount`, `unmount`, `destroy`, `update`, `focus`, `blur`, `clear`, `on`, `off`.
Field errors show under the inputs, in Turkish for a `tr` locale and in English otherwise. A `confirmPayment()` with an
incomplete card marks the missing fields and focuses the first one.

### Appearance

Pass `appearance` to `loadHsrcpay()` or `elements()`. Layers, a later one wins key by key: the account's branding,
`loadHsrcpay()`, `elements()`, the card element's `style`.

- `theme`: `light`, `dark` or `auto` (the visitor's system setting; set `light` when your page has no dark mode).
- `variables`: `colorPrimary` (focus), `colorText`, `colorDanger`, `colorBackground`, `colorPlaceholder`, `fontFamily`,
  `fontSize`, `borderRadius`, `spacingUnit` (3D Secure frame only). Use `#rrggbb` colors: the 3D Secure frame takes no
  other form.
- `logoUrl` (https), `displayName`: shown in the 3D Secure frame.
- Card element `style`: the same variables without `spacingUnit`.

## Merchant form (your own inputs)

You render the inputs; `confirmPayment()` sends the card from the page straight to `https://api.hsrcpay.com`. Never
post the card to your own server. The page origin MUST be registered as a card entry origin of the account
(dashboard, setting `card_entry.allowed_origins`); any other origin gets `origin_refused`. Your page handles card
data, so you fall under PCI SAQ A-EP.

```ts
const { payment, error } = await hsrcpay.confirmPayment({
  paymentId,
  card: { number: form.number.value, expMonth: 12, expYear: 2030, cvc: form.cvc.value, holderName: "Ada Lovelace" },
  savePaymentMethod: false,
});
if (error?.type === "origin_refused") console.error("Register this origin in the hsrcpay dashboard.");
```

## Other calls

- `hsrcpay.handleNextAction({ paymentId })`: runs a pending next action (for example after a reload) and continues.
- `hsrcpay.retrievePayment({ paymentId })`: `{ payment }` or `{ error }`.

`confirmPayment`, `handleNextAction` and `retrievePayment` never reject for API or card errors; they resolve with
`{ error }` (`HsrcpayErrorData`: `type`, `code`, `message`, optional `status`, `paymentId`, `declineCode`). Error
types: `card_error`, `validation_error`, `api_error`, `authentication_error`, `origin_refused`, `network_error`,
`next_action_error`, `load_error`. `isHsrcpayError(value)` tells them apart. `payment` is the API payment object
(snake_case), typed as `Payment` from `@hsrcpay/sdk`.

## Loader

```ts
loadHsrcpay(publishableKey, { appearance?, locale?, apiBase?, scriptUrl?, timeoutMs? }): Promise<Hsrcpay | null>
```

- Resolves `null` on the server (no `window`); importing the package touches no browser global, so it is safe in
  server rendering.
- Adds the script once (reuses a `<script>` tag with the same `src`) and builds a new `Hsrcpay` per call.
- Rejects with `HsrcpayError`:
  - `validation_error` / `invalid_publishable_key`: not `pk_live_...` or `pk_test_...`.
  - `validation_error` / `secret_key_in_browser`: an `sk_` or `rk_` key. Rotate it.
  - `validation_error` / `script_origin_refused`, `invalid_script_url`: `scriptUrl` is not on `https://js.hsrcpay.com`
    (a `localhost` or `127.0.0.1` build is allowed for development).
  - `load_error` / `script_failed`, `script_invalid`, `script_timeout` (default 15 s), `no_document`. A failed load
    can be retried with a new call.
- `apiBase` is used on your page only (merchant form, `retrievePayment`, `handleNextAction`); the Elements iframe
  always talks to its built-in API origin.
- `createLoader(getEnv)` builds a loader over injected globals (tests).

## Content Security Policy

```
script-src  https://js.hsrcpay.com
frame-src   https://js.hsrcpay.com
connect-src https://api.hsrcpay.com
```

Merchant form mode runs provider browser scripts (Stripe.js and alike) on your page: also allow the script, frame
and connect origins of the providers on your routes (for Stripe: `https://js.stripe.com` in `script-src` and
`frame-src`, `https://api.stripe.com` in `connect-src`). In Elements mode they run inside our iframe.

## Develop

```sh
bun install
bun test
bun run typecheck
bun run build
```

Releases: `docs/releasing.md`.

## Not built

- ES module only, no CommonJS build.
- Enter in a card field does not submit your form.
- Elements mode does not run popup drivers (Razorpay and alike) in v1; such routes need merchant form mode.
- Next actions `redirect`, `qr` and `push_transfer` resolve with `next_action_error` / `unsupported_next_action`.
- Card only: no element for wallets or other payment methods, no postal code field.

## License

Apache-2.0, see `LICENSE` and `NOTICE`.
