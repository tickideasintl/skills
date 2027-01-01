# ESPEES — SvelteKit Adaptation

These examples target SvelteKit 2.12+ and Svelte 5: call `redirect()` and `error()` without `throw`, use `onclick`, and read page data from `$app/state`; SvelteKit 1 and Svelte 4 use `throw` and `on:click`, respectively.

The ESPEES integration is mostly framework-agnostic. The HTTP client (`templates/lib/espees-api.ts`) drops into SvelteKit unchanged. Only the route handlers, pages, and components need translation.

## What you can copy verbatim

| File | Where it goes in SvelteKit |
|---|---|
| `templates/lib/espees-api.ts` | `src/lib/server/espees-api.ts` (mark as server-only) |
| `templates/.env.example` | `.env` (works with `$env/static/private`) |
| `templates/prisma-fragment.prisma` | `prisma/schema.prisma` |

## What needs translation

### Initiate route — `src/routes/api/payments/espees/initiate/+server.ts`

```ts
import { json, error } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { createEspeesProduct, getEspeesPaymentPageUrl } from '$lib/server/espees-api';
import { PUBLIC_APP_URL } from '$env/static/public';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
  const session = await locals.auth();           // adapt to your app's session API
  if (!session?.user?.id) error(401, 'Unauthorized');

  const { orderId } = await request.json();
  const order = await db.order.findFirst({
    where: { id: orderId, userId: session.user.id },
    include: { product: true, payment: true },
  });
  if (!order) error(404, 'Order not found');

  if (order.payment?.espeesPaymentRef) {
    return json({
      success: true,
      data: { paymentUrl: getEspeesPaymentPageUrl(order.payment.espeesPaymentRef) },
    });
  }

  const payment = order.payment ?? (await db.payment.create({ data: { orderId: order.id } }));
  const productSku = order.orderReference || order.id;
  const { payment_ref } = await createEspeesProduct({
    productSku,
    narration: `${order.product.name} - Order ${productSku}`,
    price: order.totalAmount,
    userData: { orderId: order.id, userId: order.userId },
    successUrl: `${PUBLIC_APP_URL}/payments/espees/success?oid=${order.id}`,
    failUrl: `${PUBLIC_APP_URL}/payments/espees/fail?oid=${order.id}`,
  });

  await db.payment.update({
    where: { id: payment.id },
    data: { espeesPaymentRef: payment_ref, paymentStatus: 'PENDING' },
  });

  return json({
    success: true,
    data: { paymentUrl: getEspeesPaymentPageUrl(payment_ref) },
  });
};
```

The body is **identical** to the Next.js version — only the imports, the function signature, and `NextResponse.json` → `json` change.

### Confirm route — `src/routes/api/payments/espees/confirm/+server.ts`

Same pattern: keep the body, swap the imports/signature. The DB transaction block is unchanged.

### Pay button — `src/lib/components/EspeesPayButton.svelte`

```svelte
<script lang="ts">
  export let orderId: string;
  let loading = false;

  async function startPayment() {
    loading = true;
    try {
      const res = await fetch('/api/payments/espees/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId }),
      });
      const data = await res.json();
      if (!res.ok || !data?.data?.paymentUrl) throw new Error(data?.error || 'Failed');
      window.location.href = data.data.paymentUrl;
    } catch (e) {
      loading = false;
      alert(e instanceof Error ? e.message : 'Payment initiation failed');
    }
  }
</script>

<button type="button" onclick={startPayment} disabled={loading}>
  {loading ? 'Redirecting…' : 'Pay with ESPEES'}
</button>
```

### Success page — `src/routes/payments/espees/success/+page.svelte`

```svelte
<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';

  onMount(async () => {
    const oid = page.url.searchParams.get('oid');
    if (!oid) return;
    await fetch('/api/payments/espees/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderId: oid }),
    }).catch(console.error);
    goto(`/account/orders/${oid}`);
  });
</script>

<div class="p-8 text-center">
  <h1 class="text-2xl">Confirming your payment…</h1>
</div>
```

## Differences worth knowing

1. **Env vars:** SvelteKit splits server vars (`$env/static/private`) from public ones (`$env/static/public`, requires `PUBLIC_` prefix). `ESPEES_API_KEY` must stay server-side. `PUBLIC_APP_URL` is the SvelteKit way to expose the app URL to client code.
2. **`$lib/server/`** — any file under here is guaranteed to never reach the client. Put `espees-api.ts` there.
3. **Auth:** The example uses Auth.js's `locals.auth()`. Adapt it to your app's session API. If you manage session cookies directly, see [Lucia's session guidance](https://lucia-auth.com/).
4. **No `'use client'`** — Svelte components are always client+server unless explicitly server-only.
5. **Form actions vs `+server.ts`:** you could also implement initiate/confirm as SvelteKit form actions if the rest of your app uses progressive enhancement. Either works.

## Other frameworks — the pattern

Translating to **any** framework boils down to three swaps:

1. **Where does the route handler live?** (Next.js `route.ts` → SvelteKit `+server.ts` → Express `router.post(...)` → Hono `app.post(...)`)
2. **How does your auth lib expose the current user?** (`auth()` → `locals.auth()` → `req.user` → `c.get('user')`)
3. **How does the framework render the success page?** (RSC page → Svelte component → EJS → Vue SFC)

The ESPEES API client itself never changes — that's the value of keeping it free of framework imports.
