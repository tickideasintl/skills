---
name: espees-payment-integration
description: Integrate the ESPEES merchant payment gateway (api.espees.org) into a web app — create payment, redirect to hosted payment page, confirm transaction, and reconcile with order/payment records. Templates are Next.js App Router, but the core client is framework-agnostic; SvelteKit adaptation guide is bundled.
---

# ESPEES Payment Integration

Use this skill when adding ESPEES payments to a new application. ESPEES is a hosted-checkout gateway: create a "product" via API, redirect the user to a payment page, then poll a confirm endpoint to update your order. There is **no webhook** — confirm is the only authoritative signal.

## Framework support

- **`templates/lib/espees-api.ts` is framework-agnostic.** Pure `fetch` + env vars. Drop it into any Node-based stack (Next.js, SvelteKit, Express, Hono, Bun, Remix, NestJS…).
- **The rest of the templates are Next.js App Router.** They demonstrate the full pattern; for other frameworks you translate route handlers and components but keep `espees-api.ts` unchanged.
- **SvelteKit users:** see `reference/sveltekit-adaptation.md` for line-by-line equivalents (`+server.ts` routes, `.svelte` components, `$env` imports).
- **Other frameworks:** see `reference/integration-deep-dive.md` §7 for the porting recipe (three swaps: route handler shape, auth check, success-page renderer).

## What's in this skill

```
espees-payment-integration/
├── SKILL.md                              ← you are here (quick reference)
├── reference/
│   ├── espees-merchant-apis.md           ← raw upstream API spec (verbatim)
│   ├── integration-deep-dive.md          ← state machine, edge cases, going-live checklist
│   └── sveltekit-adaptation.md           ← SvelteKit equivalents for the Next.js templates
└── templates/                            ← Next.js App Router (lib/espees-api.ts is portable)
    ├── .env.example
    ├── prisma-fragment.prisma
    ├── lib/espees-api.ts                 ← the only ESPEES client — works anywhere
    ├── api/payments/espees/initiate/route.ts
    ├── api/payments/espees/confirm/route.ts
    ├── components/payments/EspeesPayButton.tsx
    ├── components/payments/EspeesConfirmOnMount.tsx
    └── app/payments/espees/{success,fail}/page.tsx
```

## Quick start (Next.js App Router)

1. Copy `templates/lib/espees-api.ts` → `src/lib/espees-api.ts`.
2. Copy `templates/api/**` → `src/app/api/**` (preserves the route path).
3. Copy `templates/components/**` → `src/components/**`.
4. Copy `templates/app/payments/espees/{success,fail}/page.tsx` → `src/app/payments/espees/{success,fail}/page.tsx`.
5. Merge `templates/.env.example` into your `.env`.
6. Merge `templates/prisma-fragment.prisma` into your `prisma/schema.prisma`, then `npx prisma migrate dev`.
7. Add `<EspeesPayButton orderId={order.id} />` to your order/checkout page.
8. (Production) wire up a 5–15 min cron job that re-polls confirm for any `PENDING` payments older than ~5 min. See `reference/integration-deep-dive.md` §3.

## Endpoints (constants — already baked into the templates)

| Step | Method | URL | Purpose |
|------|--------|-----|---------|
| Create | `POST` | `https://api.espees.org/v2/payment/product` | Returns a `payment_ref` |
| Pay | `GET`  | `https://payment.espees.org/pay/<payment_ref>` | Hosted checkout (redirect user here) |
| Confirm | `POST` | `https://api.espees.org/v2/payment/confirm/` | Poll status with `payment_ref` |

Auth header: `x-api-key: <ESPEES_API_KEY>` (not `Authorization`).

Transaction states: `APPROVED`, `DECLINE`, `PENDING`, `NOT  FOUND` (double space, by design).

## Env vars

```bash
ESPEES_API_KEY=                  # from merchant.espees.org
ESPEES_MERCHANT_WALLET=0x...     # must belong to the same merchant as ESPEES_API_KEY
NEXT_PUBLIC_APP_URL=https://yourapp.com
# optional:
# ESPEES_SUCCESS_URL=...
# ESPEES_FAIL_URL=...
```

## Assumptions the templates make

- Next.js App Router (Next 15+).
- A NextAuth-style `auth()` helper at `@/lib/auth`.
- A Prisma client at `@/lib/db`.
- A Prisma `Order` model with `id`, `userId`, `totalAmount`, `orderReference?`, and a one-to-one `payment` relation.
- A Prisma `Payment` model with the fields in `templates/prisma-fragment.prisma`.
- Order status enum includes `PAYMENT_PENDING`, `CONFIRMED`.

If your app uses different names, adapt the route files only — `lib/espees-api.ts` is framework-agnostic.

## Top 10 gotchas (full list in `reference/integration-deep-dive.md`)

1. **`product_sku` must be unique per payment attempt.** Use `orderReference` or `orderId`.
2. **No webhook.** You poll `/confirm` from the success page AND from a background job.
3. **`"NOT  FOUND"` has a literal double space.** Don't use strict equality unless you preserve it.
4. **`price` is in ESPEES, not fiat.** Convert before sending.
5. **Idempotency:** always check for an existing `espeesPaymentRef` before calling create.
6. **`x-api-key` header, not `Authorization`.** Common mistake.
7. **Success/fail URLs are absolute.** They must be reachable from ESPEES servers — no localhost in prod.
8. **`transaction_date` is `DD-MM-YYYY H:mm:ss`.** Day-first format.
9. **Refunds happen out-of-band** via the merchant dashboard — there's no API for them.
10. **`merchant_wallet` and `ESPEES_API_KEY` must belong to the same merchant.** Mismatches return opaque 4xx.

## Smoke test (curl)

```bash
curl -X POST https://api.espees.org/v2/payment/product \
  -H "Content-Type: application/json" \
  -H "x-api-key: $ESPEES_API_KEY" \
  -d '{
    "product_sku":"TEST-001",
    "narration":"Test product",
    "price":0.1,
    "merchant_wallet":"'"$ESPEES_MERCHANT_WALLET"'",
    "success_url":"https://example.com/ok",
    "fail_url":"https://example.com/fail"
  }'
```

Open `https://payment.espees.org/pay/<payment_ref>` from the response, complete the sandbox payment, then:

```bash
curl -X POST https://api.espees.org/v2/payment/confirm/ \
  -H "Content-Type: application/json" -H "x-api-key: $ESPEES_API_KEY" \
  -d '{"payment_ref":"<ref>"}'
```

Test accounts are listed in `reference/espees-merchant-apis.md`.

## Adoption checklist

- [ ] Env vars set (`ESPEES_API_KEY`, `ESPEES_MERCHANT_WALLET`, `NEXT_PUBLIC_APP_URL`).
- [ ] Prisma fields added and migrated.
- [ ] Templates copied (lib, api, components, pages).
- [ ] `EspeesPayButton` rendered somewhere a user can reach.
- [ ] Background reconciler scheduled.
- [ ] End-to-end test against the live gateway with a small real amount.
