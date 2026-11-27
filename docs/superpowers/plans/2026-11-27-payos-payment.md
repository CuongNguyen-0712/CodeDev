# payOS + Stripe Payment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let learners buy premium courses by VietQR bank transfer (payOS) or by card (Stripe Checkout), production-ready, so that money received always ends in access granted or an order flagged for refund.

**Architecture:** Two adapters, `services/payments/payos.js` and `services/payments/stripe.js`, plug into the existing provider contract; checkout picks one by `method`. The webhook route and `public.apply_payment_event` are reused. Both adapters expose `fetchStatus` in one normalised shape, so one `syncPayment` reconciles either provider, on the order page and hourly in the Inngest `sweeper`. Refunds: payOS recorded by hand after a bank transfer, Stripe through its Refunds API.

**Tech Stack:** Next.js App Router (Node runtime), PostgreSQL (Neon in production), Inngest, vitest, zod, next-intl, React Query. `fetch` + `node:crypto` only.

**Spec:** `docs/superpowers/specs/2026-11-27-payos-payment-design.md`

**Base branch:** `feat/admin-p8` (it already changes `ordersAdmin.jsx`, `admin.db.js`, `admin.service.js`, `lib/validation/premium.js`, `queries/premium.query.js`, `pageFindings.jsx`). Line numbers in this plan come from `feat/i18n-complete`: the code wins over them.

## Global Constraints

- No new npm dependency (no `@payos/node`, no `stripe`). No DB migration. Do not edit `db/functions/*.sql` or `db/schema.sql`.
- Outbound calls: `fetch` with `AbortSignal.timeout(10_000)`.
- payOS: base `https://api-merchant.payos.vn`, headers `x-client-id`, `x-api-key`.
- Stripe: base `https://api.stripe.com/v1`, `Authorization: Bearer <STRIPE_SECRET_KEY>`, `application/x-www-form-urlencoded` with bracketed nested keys, `Idempotency-Key` on every POST, no `Stripe-Version` header.
- Stripe key mode must match the environment: production only `sk_live_` / `rk_live_`, everything else only `sk_test_` / `rk_test_`; a mismatch disables the provider.
- `PAYMENT_METHODS` (comma list of `vietqr`, `card`; default `vietqr`) gates new checkouts only. Webhooks and reconcile follow the provider's `isEnabled()`. Production ships with `PAYMENT_METHODS=vietqr` and no `STRIPE_WEBHOOK_SECRET`.
- `ORDER_TTL_MINUTES = 30`. Stripe `expires_at` = now + 31 minutes. `STRIPE_MIN_AMOUNT_VND = 15000`.
- Access is granted only from verified webhook data or from the provider's status API. Never from return-URL query params or unsigned fields.
- Never log or store webhook payloads, card data or payer account fields. Logs carry ids and results only.
- `mock` stays off in production and stays the provider for the generic automated tests.
- Signature comparisons use `crypto.timingSafeEqual`.
- User-facing strings in `messages/en/*.json` and `messages/vi/*.json` together; API error messages in English like the existing ones.
- One test file: `npx vitest run <path>`. Integration tests need the local PostgreSQL from `.env.local` and skip without it. Prefix test users and courses with `PAY_` (the local DB is shared by worktrees). Full suite 5–10 minutes. `npm run lint` has a pre-existing baseline of problems: compare counts.
- UI tasks follow the ui-consistency skills (`finding-patterns` → `implementing` → `verifying`).
- Commits: `feat(payments): …`, `test(payments): …`, `docs(payments): …`.

## Review Focus

1. A provider answers 200 with an error body (payOS `code` ≠ `"00"`, Stripe object without `url`): checkout answers 502 `PROVIDER_UNAVAILABLE` and closes the order. Tests in Tasks 1 and 2.
2. A webhook body that is valid JSON with missing or wrongly typed fields answers 400 or 401, never 500. Exception: a Stripe charge event whose PaymentIntent lookup fails answers 5xx so Stripe retries. Tests in Tasks 1 and 2.
3. A status value outside the known set maps to `pending`: no event, no change, no throw. Tests in Tasks 1 and 2.
4. One failing payment in the hourly reconcile does not stop the rest. Test in Task 5.
5. Webhook and sync both report paid for the same payment, concurrently: exactly one active entitlement. Test in Task 4.

---

## File Structure

| File | Responsibility |
|---|---|
| `services/payments/payos.js` (new) | payOS signing, HTTP, webhook parsing, status |
| `services/payments/stripe.js` (new) | Stripe form encoding, HTTP, webhook mapping, status, refund |
| `services/payments/signature.js` | accept any matching `v1` |
| `services/payments/index.js` | registry, `getCheckoutProvider(method)`, `getAvailableMethods(amountMinor, currency)`, `getSyncProviders()`, constants |
| `services/commerce.service.js`, `db/commerce.db.js` | checkout by method, offers with methods, sync, reconcile |
| `app/api/webhooks/payments/[provider]/route.js` | `await` parse, 200 for ignorable events |
| `app/api/commerce/orders/[id]/sync/route.js` (new) | owner-triggered sync |
| `jobs/sweeper.js` | hourly `payment-reconcile` |
| `lib/validation/premium.js` | `method`, `transferReference` |
| `services/admin.service.js`, `db/admin.db.js`, `app/api/admin/orders/[id]/refund/route.js` | money refunds |
| `components/commerce/purchaseActions.jsx`, `components/commerce/orderStatusPage.jsx`, `queries/premium.query.js` | method buttons, sync on the order page |
| `components/admin/ordersAdmin.jsx`, `components/admin/ui/pageFindings.jsx` | admin refund UI |
| `lib/envCheck.mjs`, `.env.example`, `scripts/payos-confirm-webhook.mjs` (new), `docs/payments.md` (new), docs | configuration and operations |

---

### Task 1: payOS adapter

**Files:**
- Create: `services/payments/payos.js`
- Modify: `services/payments/index.js` (register only)
- Test: `__tests__/payments/payos.test.js` (new)

**Interfaces:**
- Produces from `services/payments/payos.js`:
  - `payosRequestSignature({ amount, cancelUrl, description, orderCode, returnUrl }, checksumKey): string` (hex)
  - `payosDataSignature(data: object, checksumKey): string` (hex)
  - `payosProvider = { name: "payos", isEnabled(), createCheckout({ orderId, paymentId, amountMinor, currency }) -> Promise<{ providerRef, checkoutUrl }>, parseWebhook(rawBody, headers) -> event | null, fetchStatus(providerRef) -> Promise<{ state: "paid"|"closed"|"failed"|"pending", amountPaid: number }> }`
- Produces from `services/payments/index.js`: `ORDER_TTL_MINUTES = 30` (exported), `payos` registered in `PROVIDERS`. Order URL helper `orderUrl(orderId): string` = `${NEXTAUTH_URL without trailing slash}/orders/${orderId}` (check `i18n/routing`; add the default-locale prefix only if unprefixed paths would not resolve).

- [ ] **Step 1: Write failing signature tests**

```js
const KEY = "checksum-key-for-tests";
const hmac = (s) => crypto.createHmac("sha256", KEY).update(s, "utf8").digest("hex");

it("signs a create request over five fields in alphabetical order", () => {
    const input = { orderCode: 123, amount: 2000, description: "CDabc1234", returnUrl: "https://a.test/orders/x", cancelUrl: "https://a.test/orders/x" };
    expect(payosRequestSignature(input, KEY))
        .toBe(hmac("amount=2000&cancelUrl=https://a.test/orders/x&description=CDabc1234&orderCode=123&returnUrl=https://a.test/orders/x"));
});
it("signs webhook data: sorted keys, null as empty, undefined dropped, arrays as JSON with sorted keys", () => {
    const data = { orderCode: 123, amount: 2000, reference: "TF1", note: null, gone: undefined, items: [{ b: 1, a: 2 }] };
    expect(payosDataSignature(data, KEY)).toBe(hmac('amount=2000&items=[{"a":2,"b":1}]&note=&orderCode=123&reference=TF1'));
});
```

- [ ] **Step 2: Run** `npx vitest run __tests__/payments/payos.test.js` — FAIL (module not found).
- [ ] **Step 3: Implement the two signature functions.** No URL encoding; the strings `"null"` / `"undefined"` also become empty.
- [ ] **Step 4: Run** — PASS.

- [ ] **Step 5: Write failing adapter tests** (`vi.stubGlobal("fetch", …)`; env `PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY`, `NEXTAUTH_URL=https://app.test`)

```js
it("is enabled only with all three keys", …);
it("creates a link", async () => {
    // fetch -> 200 { code: "00", data: { paymentLinkId: "pl_1", checkoutUrl: "https://pay.payos.vn/web/pl_1" } }
    const out = await payosProvider.createCheckout({ orderId: "ord_" + "a".repeat(32), paymentId: "pay_0123456789abcdef0123456789abcdef", amountMinor: 50000, currency: "VND" });
    expect(out).toEqual({ providerRef: "pl_1", checkoutUrl: "https://pay.payos.vn/web/pl_1" });
    const [url, init] = fetch.mock.calls[0];
    const body = JSON.parse(init.body);
    expect(url).toBe("https://api-merchant.payos.vn/v2/payment-requests");
    expect(body).toMatchObject({ description: "CD0123456", amount: 50000, returnUrl: `https://app.test/orders/ord_${"a".repeat(32)}` });
    expect(body.cancelUrl).toBe(body.returnUrl);
    expect(Number.isSafeInteger(body.orderCode)).toBe(true);
    expect(body.expiredAt).toBeGreaterThan(Date.now() / 1000 + 29 * 60);
    expect(body.signature).toBe(payosRequestSignature(body, process.env.PAYOS_CHECKSUM_KEY));
});
it("rejects a non-VND currency without calling payOS", …);
it("throws when payOS answers 200 with code other than 00", …);             // Review Focus 1
it("throws on 429, 500 and timeout", …);
it("parses a paid webhook", …);  // -> { eventId: "pl_1:TF1", type: "payment.succeeded", providerRef: "pl_1", paymentId: null, amountMinor: 50000, currency: "VND" }
it("returns null when data.code is not 00", …);
it("throws 401 INVALID_SIGNATURE on a wrong, missing or non-string signature", …);
it("answers 400 or 401, never anything else, when data is missing or not an object", …); // Review Focus 2
it("throws 400 when paymentLinkId or reference is empty or amount is not a safe integer", …);
it("hashes a reference outside [A-Za-z0-9_.-] into the event id", …);     // "pl_1:" + sha256Hex(reference)
it("maps link statuses", …);  // PAID->paid, CANCELLED->closed, EXPIRED->closed, FAILED->failed, PENDING/PROCESSING/UNDERPAID/"WEIRD"->pending; amountPaid passed through (Review Focus 3)
```

- [ ] **Step 6: Run** — FAIL.
- [ ] **Step 7: Implement `payosProvider`** per spec 6.2 (`orderCode = Date.now() * 1000 + crypto.randomInt(1000)`, `description = "CD" + paymentId.slice(4, 11)`, `expiredAt` from `ORDER_TTL_MINUTES`). Register in `PROVIDERS`.
- [ ] **Step 8: Run** — PASS. Commit `feat(payments): payOS adapter`.

---

### Task 2: Stripe adapter

**Files:**
- Create: `services/payments/stripe.js`
- Modify: `services/payments/signature.js`, `services/payments/index.js` (register only)
- Test: `__tests__/payments/stripe.test.js` (new), existing mock-signature tests must stay green

**Interfaces:**
- Consumes: `verifySignatureHeader`, `signatureHeader`, `orderUrl`, `ORDER_TTL_MINUTES`.
- Produces:
  - `verifySignatureHeader(secret, rawBody, header, opts)` now returns true when **any** `v1` entry matches (other keys like `v0` ignored). Signature unchanged.
  - `STRIPE_MIN_AMOUNT_VND = 15000` (exported from `stripe.js`).
  - `toStripeForm(obj): string` (exported for tests): nested objects and arrays as `a[b][0][c]=v`, `encodeURIComponent` on keys' parts and values, `undefined`/`null` skipped.
  - `stripeProvider = { name: "stripe", isEnabled(), createCheckout({ orderId, paymentId, amountMinor, currency, courseTitle }), parseWebhook(rawBody, headers) -> Promise<event | null>, fetchStatus(sessionId) -> Promise<{ state, amountPaid }>, refund({ providerRef, orderId }) -> Promise<{ id, status, amount }> }`

- [ ] **Step 1: Write failing tests**

```js
it("accepts a header with two v1 entries when one matches, rejects when none matches", …);
it("still rejects a timestamp older than 300 s", …);
it("encodes nested form fields", () => {
    expect(toStripeForm({ a: 1, line_items: [{ price_data: { currency: "vnd" } }], m: { k: "x y" }, skip: undefined }))
        .toBe("a=1&line_items[0][price_data][currency]=vnd&m[k]=x%20y");
});
it("is enabled with sk_test_/rk_test_ outside production and sk_live_/rk_live_ only in production, and needs STRIPE_WEBHOOK_SECRET", …);
it("creates a session", async () => {
    // fetch -> 200 { id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" }
    const out = await stripeProvider.createCheckout({ orderId, paymentId, amountMinor: 50000, currency: "VND", courseTitle: "Redis" });
    expect(out).toEqual({ providerRef: "cs_test_1", checkoutUrl: "https://checkout.stripe.com/c/pay/cs_test_1" });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
    expect(init.headers["Idempotency-Key"]).toBe(`checkout:${paymentId}`);
    const form = new URLSearchParams(init.body);
    expect(form.get("mode")).toBe("payment");
    expect(form.get("line_items[0][price_data][currency]")).toBe("vnd");
    expect(form.get("line_items[0][price_data][unit_amount]")).toBe("50000");
    expect(form.get("client_reference_id")).toBe(paymentId);
    expect(form.get("payment_intent_data[metadata][paymentId]")).toBe(paymentId);
    expect(Number(form.get("expires_at"))).toBeGreaterThan(Date.now() / 1000 + 30 * 60);
});
it("throws on a 4xx/5xx/timeout and on a 200 without url", …);            // Review Focus 1
it("maps checkout.session.completed paid to payment.succeeded", …);     // eventId = evt id, providerRef = cs id, paymentId = client_reference_id, amountMinor = amount_total, currency "VND"
it("returns null for checkout.session.completed with payment_status unpaid", …);
it("maps async_payment_succeeded, async_payment_failed and expired", …);
it("maps a full charge.refunded to payment.refunded with providerRef null and paymentId from the PaymentIntent", …); // GET /v1/payment_intents/pi_1 -> metadata.paymentId
it("returns null for a partial refund", …);
it("maps charge.dispute.created to payment.disputed", …);
it("throws a 503 ApiError when the PaymentIntent lookup fails", …);      // Review Focus 2 exception
it("returns null for any other event type", …);
it("answers 400 or 401 for a body without data.object or with a wrong signature", …);
it("maps session status", …); // complete+paid -> paid/amount_total; expired -> closed/0; open, complete+unpaid, unknown -> pending (Review Focus 3)
it("refunds through the session's payment_intent with Idempotency-Key refund:<orderId>", …);
```

- [ ] **Step 2: Run** `npx vitest run __tests__/payments/stripe.test.js` — FAIL.
- [ ] **Step 3: Change `verifySignatureHeader`** to collect every `v1` value and compare each in constant time. Run the existing mock webhook tests (`npx vitest run __tests__/premium`) — still green.
- [ ] **Step 4: Implement `stripe.js`** per spec 6.3. `payment_method_types[0]=card`; `success_url` = `cancel_url` = `orderUrl(orderId)`; product name = `courseTitle`, falling back to `"CodeDev course"`. A failed PaymentIntent lookup throws `ApiError(…, 503)`. Register in `PROVIDERS`.
- [ ] **Step 5: Run** both files — PASS. Commit `feat(payments): Stripe adapter`.

---

### Task 3: Checkout by method, webhook route, configuration

**Files:**
- Modify: `services/payments/index.js`, `services/commerce.service.js`, `db/commerce.db.js`, `lib/validation/premium.js`, `app/api/webhooks/payments/[provider]/route.js`, `app/api/commerce/checkout/route.js` (only if it filters input), `lib/envCheck.mjs`, `.env.example`
- Test: `__tests__/payments/payments.integration.test.js` (new), `__tests__/premium/units.test.js`, `__tests__/auth/inngestEnv.test.js`

**Interfaces:**
- Consumes: `payosProvider`, `stripeProvider`, `STRIPE_MIN_AMOUNT_VND`.
- Produces:
  - `enabledMethods(): ("vietqr" | "card")[]` parsed from `PAYMENT_METHODS` (trim, lower-case, unknown values dropped, default `["vietqr"]`).
  - `getCheckoutProvider(method = "vietqr")`: `null` when `method` is not in `enabledMethods()`; `vietqr` → the enabled provider named by `PAYMENT_PROVIDER`; `card` → `stripe` if enabled; else `null`.
  - `getAvailableMethods({ amountMinor, currency }): ("vietqr" | "card")[]`: methods in `enabledMethods()` with an enabled provider; `card` also needs `currency !== "VND"` or `amountMinor >= STRIPE_MIN_AMOUNT_VND`.
  - `getWebhookProvider(name)` unchanged: follows `isEnabled()`, not `PAYMENT_METHODS`.
  - `getSyncProviders(): provider[]` (enabled providers with `fetchStatus`).
  - `purchaseSchema` gains `method: z.enum(["vietqr", "card"]).optional()`.
  - `commerceService.checkout({ userId, courseId, idempotencyKey, method })`; passes `ttlMinutes: ORDER_TTL_MINUTES` to `createMoneyOrder` (sent as `_ttl_minutes`) and `courseTitle` to `createCheckout` (read with the existing `commerceDb.getOrder` after the order is created).
  - `commerceService.getOffers` → `money: { amountMinor, currency, methods }`.
  - Test helpers in the integration file, reused by Tasks 4–7: `makeUser`, `makeCourse` (shape from `__tests__/premium/premium.integration.test.js`, `PAY_` prefix), `stubFetch(routes)`, `payosWebhook(data)`, `stripeWebhook(event)` (signs with `signatureHeader(STRIPE_WEBHOOK_SECRET, raw)` under the `stripe-signature` header), `checkoutAs(user, course, method)`, `activeEntitlementCount(orderId)`.

- [ ] **Step 1: Write failing tests**

```js
// units.test.js
it("purchaseSchema accepts method vietqr|card, rejects others", …);
// payments.integration.test.js
it("vietqr checkout uses PAYMENT_PROVIDER and card checkout uses stripe", …);
it("card checkout answers 503 PAYMENTS_DISABLED when stripe is off or card is not in PAYMENT_METHODS", …);
it("with PAYMENT_METHODS=vietqr and stripe keys set, offers list only vietqr but a Stripe webhook is still processed", …);
it("offers list vietqr and card at 50000 VND and only vietqr at 10000 VND", …);
it("a signed payOS paid webhook grants once; a repeat is duplicate", …);
it("a signed Stripe checkout.session.completed grants once; a repeat is duplicate", …);
it("a full charge.refunded revokes access; charge.dispute.created revokes access", …);
it("an ignorable event answers 200 ignored and writes no payment_event", …);   // payOS code != 00, Stripe unknown type
it("the payOS confirm-webhook sample answers 200 unknown_payment", …);
it("bad signatures answer 401 for both providers", …);
it("a payOS paid amount below the order amount grants nothing", …);
it("paying the same course by both methods leaves the second order already_owned_refund_required", …);
// inngestEnv.test.js
it("deployed: unknown PAYMENT_METHODS value, vietqr+payos without keys, card without a working stripe, production with a _test_ key, payments without Inngest are errors; a stripe key without webhook secret while card is off is only a warning; a _live_ key outside production is fatal", …);
```

- [ ] **Step 2: Run** the three files — FAIL.
- [ ] **Step 3: Implement** the registry functions, schema, `checkout` and `getOffers` changes.
- [ ] **Step 4: Route:** `const event = await provider.parseWebhook(rawBody, req.headers)`; `null` → `200 { received: true, result: "ignored" }` with `Cache-Control: no-store`, no DB call.
- [ ] **Step 5: envCheck** per spec 6.8, in the file's existing style (names, never values).
- [ ] **Step 6: `.env.example`:** section `# --- Payments` with `PAYMENT_METHODS=vietqr`, `PAYMENT_PROVIDER=`, `PAYMENT_MOCK_WEBHOOK_SECRET=`, `PAYOS_CLIENT_ID=`, `PAYOS_API_KEY=`, `PAYOS_CHECKSUM_KEY=`, `STRIPE_SECRET_KEY=`, `STRIPE_WEBHOOK_SECRET=`, one comment line each (production values only in Vercel; test keys in `.env.local`; `stripe listen` prints the local `whsec_`).
- [ ] **Step 7: Run** — PASS. Commit `feat(payments): checkout by method and provider webhooks`.

---

### Task 4: Sync (owner-triggered reconciliation)

**Files:**
- Modify: `services/commerce.service.js`, `db/commerce.db.js`
- Create: `app/api/commerce/orders/[id]/sync/route.js`
- Test: `__tests__/payments/payments.integration.test.js`

**Interfaces:**
- Consumes: `getWebhookProvider`, `provider.fetchStatus`, `commerceService.applyPaymentEvent`, Task 3 helpers.
- Produces:
  - `commerceDb.getPaymentForSync({ userId, orderId })` → `{ payment_id, provider, provider_ref, payment_status, order_id, order_status }` of the latest payment of the user's `gateway` order, or none.
  - `commerceDb.flagUnderpaid({ paymentId })` → payment `failed`, `failure_code = 'underpaid'` where `pending`; its order `failed`, `failed_at = now()`, `failure_reason = 'underpaid_refund_required'` where `pending` or `expired`. One statement.
  - `commerceService.syncPayment(row) -> Promise<{ result }>` (row: `payment_id`, `provider`, `provider_ref`) per spec 6.5. Synthetic events: `providerRef = row.provider_ref`, `paymentId = row.payment_id`, `currency` = the payment's currency, `rawBody = JSON.stringify({ source: "sync", state, providerRef })`. No `fetchStatus` or no `provider_ref` → `"unchanged"`. Provider errors propagate.
  - `commerceService.syncOrder({ userId, orderId })` → the mapped order; syncs only `pending`, `expired`, `failed`; catches provider errors (log `[payments] sync failed <payment_id>`).
  - `POST /api/commerce/orders/[id]/sync` → mapped order.

- [ ] **Step 1: Write failing tests** (each for payOS; the marked ones also for Stripe)

```js
it("paid without a webhook grants through sync [both]", …);
it("webhook then sync: already_applied, one entitlement [both]", …);
it("concurrent webhook and sync grant exactly one entitlement [both]", async () => {   // Review Focus 5
    await Promise.all([webhookPaid(), commerceService.syncOrder({ userId, orderId })]);
    expect(await activeEntitlementCount(orderId)).toBe(1);
});
it("closed with amountPaid 0 cancels the order [both]", …);
it("closed with amountPaid > 0 flags underpaid_refund_required and grants nothing", …);
it("failed closes the order as failed", …);
it("pending (and unknown statuses) changes nothing [both]", …);
it("two partial transfers: each webhook amount_mismatch, sync on paid grants", …);
it("paid after the order row expired still grants", …);
it("a provider error leaves the order unchanged and still returns it", …);
it("another user's order is a 404", …);
it("retry after a failed createCheckout attaches a new link that sync completes", …);
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** DB functions, `syncPayment`, `syncOrder`.
- [ ] **Step 4: Route:** options as `app/api/commerce/checkout/route.js` (`csrf: true`, `limiter: rateLimiters.commerce`, context `api/commerce/orders/sync`); `params.id` must match `/^ord_[0-9a-f]{32}$/`, else 404.
- [ ] **Step 5: Run** — PASS. Commit `feat(payments): reconcile order status with the provider`.

---

### Task 5: Hourly reconcile in the sweeper

**Files:**
- Modify: `db/commerce.db.js`, `services/commerce.service.js`, `jobs/sweeper.js`
- Test: `__tests__/payments/payments.integration.test.js`

**Interfaces:**
- Consumes: `syncPayment`, `getSyncProviders()`.
- Produces:
  - `commerceDb.listReconcilablePayments({ providers, limit })` → `{ payment_id, provider, provider_ref }` where `provider = ANY(providers)`, `provider_ref IS NOT NULL`, `created_at > now() - interval '7 days'`, and (`status = 'pending'` or (`status = 'failed'` and `failure_code = 'checkout_failed'` and `updated_at > now() - interval '3 hours'`)), oldest first.
  - `commerceService.reconcilePayments({ limit = 200 } = {}) -> { checked, changed, failed }`; zeros without a query when no sync provider; per-payment try/catch; one warning when `checked === limit`.

- [ ] **Step 1: Write failing tests**

```js
it("grants paid orders nobody opened, for both providers", …);
it("one failing payment does not stop the others", …);   // Review Focus 4: { failed: 1, changed: 1 }
it("skips settled payments, payments without provider_ref and payments older than 7 days", …);
it("does nothing when no sync provider is enabled", …);  // fetch not called
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** query and `reconcilePayments`.
- [ ] **Step 4: Sweeper:** add `step.run("payment-reconcile", () => commerceService.reconcilePayments())` to the existing `Promise.all`; return its result as `payments`; add one bullet to the header comment.
- [ ] **Step 5: Run** — PASS. Commit `feat(payments): hourly payment reconcile`.

---

### Task 6: Checkout UI — method buttons and order-page sync

**Files:**
- Modify: `components/commerce/purchaseActions.jsx`, `components/commerce/orderStatusPage.jsx`, `queries/premium.query.js`, `messages/en/commerce.json`, `messages/vi/commerce.json`
- Test: `__tests__/i18n/commerce.test.jsx` and one jsdom test for the buttons, next to existing commerce component tests if any (else `__tests__/payments/purchaseActions.test.jsx`)

**Interfaces:**
- Consumes: `money.methods` from offers (Task 3), `method` on checkout (Task 3), `POST /api/commerce/orders/[id]/sync` (Task 4).

- [ ] **Step 1:** Run `ui-consistency:finding-patterns` on `purchaseActions.jsx` and `orderStatusPage.jsx` before editing.
- [ ] **Step 2: Failing test:** with `methods: ["vietqr"]` one buy button and no `method` in the request body is required; with `["vietqr", "card"]` two buttons, each sends its `method` and its own idempotency key; while one is pending both are disabled.
- [ ] **Step 3: Implement** the buttons per spec 6.1, keeping the existing error handling (`PAYMENTS_DISABLED`, `IDEMPOTENCY_CONFLICT`). Copy: en "Pay by VietQR transfer" / "Pay by card", vi "Chuyển khoản VietQR" / "Thanh toán bằng thẻ"; price stays visible once.
- [ ] **Step 4: Order page sync:** add the sync call to `queries/premium.query.js`; in `OrderStatusPage`, while the order is `pending`, `expired` or `failed`, call sync after the first load and after each later poll, at most 6 calls per mount, writing the response into the order query cache; errors ignored. Add `'underpaid_refund_required'` to `FAILURE_REASONS` with `commerce.order.failure.underpaid_refund_required` — en "The transfer was less than the price. We will refund the amount received." vi "Số tiền chuyển ít hơn giá khoá học. Chúng tôi sẽ hoàn lại số tiền đã nhận."
- [ ] **Step 5: Run** `npx vitest run __tests__/i18n` and the new test — PASS.
- [ ] **Step 6: Browser check** (`ui-consistency:verifying`): local with `PAYMENT_PROVIDER=mock` and Stripe test keys plus `stripe listen`. Buy one course by mock and one by card `4242 4242 4242 4242`; both orders reach completed; `/sync` called at most 6 times per page open; light and dark, phone width. Commit `feat(payments): payment method choice and order sync`.

---

### Task 7: Money refunds

**Files:**
- Modify: `lib/validation/premium.js`, `db/admin.db.js`, `services/admin.service.js`, `app/api/admin/orders/[id]/refund/route.js`, `components/admin/ordersAdmin.jsx`, `components/admin/ui/pageFindings.jsx`, the admin refund mutation hook
- Test: `__tests__/payments/payments.integration.test.js`, `__tests__/premium/units.test.js`

**Interfaces:**
- Consumes: `getWebhookProvider`, `fetchStatus`, `stripeProvider.refund`.
- Produces:
  - `adminRefundSchema` gains `transferReference: z.string().trim().min(3).max(100).optional()` (keep the branch's `adminReason`).
  - `adminDb.lockOrder` also selects `failure_reason`, `amount_minor`, `currency`.
  - `adminDb.getOrderPayment(orderPublicId)` → latest payment `{ id, public_id, provider, provider_ref, status }`.
  - `adminDb.markPaymentRefunded(client, paymentDbId)`.
  - `adminService.refundOrder({ actor, orderId, reason, transferReference, ip })` → points path (unchanged `refundPointsOrder`) or `refundMoneyOrder`.
  - `adminService.refundMoneyOrder(...)` → `{ orderId, status: "refunded" | "pending", amountRefunded }` per spec 6.7. Error codes: 422 `TRANSFER_REFERENCE_REQUIRED` (payOS and mock only), 409 `NOTHING_RECEIVED`, 409 `ORDER_NOT_REFUNDABLE`, 502 `PROVIDER_UNAVAILABLE`, 502 `REFUND_FAILED`. Audit action `order.refund` (`order.refund_requested` for Stripe `pending`), `after` includes `amountRefunded`, `currency`, `transferReference` or the Stripe refund id, `revoked`.

- [ ] **Step 1: Write failing tests**

```js
it("payOS: refunds a completed order, revokes access, audit has the transfer reference", …);
it("payOS: a second refund is 409; amountPaid 0 is 409 NOTHING_RECEIVED; payOS down is 502 with no change", …);
it("payOS: refunds an underpaid order with amountRefunded = amountPaid and revokes nothing", …);
it("Stripe: refund succeeded marks refunded at once; the later charge.refunded webhook is ignored_out_of_order", …);
it("Stripe: refund pending returns pending, keeps access, and charge.refunded later revokes it", …);
it("Stripe: refund failed is 502 REFUND_FAILED with no change; transferReference is not required", …);
it("already_owned_refund_required refunds without touching the entitlement from the other source", …);
it("a pending order with nothing flagged is 409", …);
// units.test.js
it("adminRefundSchema accepts a 3-100 character transferReference and rejects 2, 101 and unknown keys", …);
```

- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement**; route calls `refundOrder` with `transferReference`; update the route comment and the comment above `refundPointsOrder`.
- [ ] **Step 4: Run** — PASS.
- [ ] **Step 5: Admin UI** (`ui-consistency:finding-patterns` first): Refund row action for `gateway` orders that are `completed` or carry either refund-required reason and are not `refunded`. Dialog: payOS/mock — reason + required "Bank transfer reference", description `Transfer the money back to <username> first, then record it here. Their access to "<course>" is revoked.`; Stripe — reason only, description `Stripe refunds <amount> to <username>'s card and their access to "<course>" is revoked.` Toast states the amount, or "Refund requested, waiting for Stripe" for `pending`. "refund needed" label and `pageFindings` count both reasons. Reuse the existing confirm dialog; add one optional extra field to it only if it has none.
- [ ] **Step 6: Browser check:** refund a mock order and a Stripe test order from `/admin/orders`; the learner loses access; the Stripe Dashboard (test) shows the refund. Commit `feat(payments): admin money refunds`.

---

### Task 8: Operations and docs

**Files:**
- Create: `scripts/payos-confirm-webhook.mjs`, `docs/payments.md`
- Modify: `package.json` (`payos:webhook`), `docs/premium-onboarding-design.md`, `docs/admin-panel-plan.md` (section 07), `docs/environments.md` (production checklist)

- [ ] **Step 1: Script:** `node scripts/payos-confirm-webhook.mjs --env <file> --origin https://<domain>` posts `{ webhookUrl: "<origin>/api/webhooks/payments/payos" }` to `/confirm-webhook`, prints HTTP status and payOS `code` / `desc`, exits non-zero unless `code === "00"`; refuses a non-https origin; loads env like the other scripts.
- [ ] **Step 2: `docs/payments.md`** sections: methods and providers per environment (production payOS only for now, `PAYMENT_METHODS=vietqr`; how to turn card on later: live endpoint, `STRIPE_WEBHOOK_SECRET`, add `card`, redeploy, first real-card smoke test; restricted key permissions: Checkout Sessions write, PaymentIntents read, Refunds write; staging mock only and why; local payOS via tunnel, Stripe via `stripe listen`); first-time setup for payOS (channel, keys, `npm run payos:webhook`) and Stripe (live keys only in Vercel Production, endpoint URL, the 6 event types from spec 6.3, `whsec_`, move test keys from `.env` to `.env.local`); Stripe availability and minimum amount (spec section 7); smoke tests after a payments deploy; "refund needed" and how to refund per provider; monthly reconciliation (bank statement vs payOS orders, Stripe Dashboard vs Stripe orders); provider outage or payOS quota (checkout 502; unset the variable to hide a method); key rotation (Stripe keeps old and new `v1` for up to 7 days); disputes (access revoked on open; re-grant by hand if won).
- [ ] **Step 3: Update the three docs:** provider choice and env table in `premium-onboarding-design.md`; section 07 of `admin-panel-plan.md` (drop "Không có kế hoạch thu tiền thật", link the spec); `PAYMENT_PROVIDER`, `PAYOS_*`, `STRIPE_*` in the production checklist of `environments.md`, linking `docs/payments.md`.
- [ ] **Step 4: Full verification:** `npx vitest run __tests__/payments __tests__/premium __tests__/auth/inngestEnv.test.js __tests__/i18n` — PASS; `npm run lint` — no problems beyond the baseline; `npm run build` — succeeds.
- [ ] **Step 5:** Commit `docs(payments): runbook and configuration`.

---

## After the code: go-live checklist (owner, manual)

1. Vercel plan allows commercial use; Neon plan does not suspend the database.
2. `PAYMENT_METHODS=vietqr` and `PAYMENT_PROVIDER=payos` in Vercel Production; no `STRIPE_WEBHOOK_SECRET` there yet (card stays off).
3. payOS channel verified; production keys in Vercel; `npm run payos:webhook -- --env .env.production --origin https://<domain>` answers `00`.
4. Inngest keys present; `/api/health` clean.
5. payOS smoke test from `docs/payments.md` passes, including one refund.
6. Later, to turn card on: a live Stripe account for an entity in a Stripe-supported country; live endpoint with the 6 events; `STRIPE_WEBHOOK_SECRET` in Vercel; `PAYMENT_METHODS=vietqr,card`; redeploy; real-card smoke test and refund.
