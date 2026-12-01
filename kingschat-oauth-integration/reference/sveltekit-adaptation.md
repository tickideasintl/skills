# KingsChat — SvelteKit Adaptation

KingsChat's flow is plain HTTP, so it ports cleanly to SvelteKit. The Next.js-specific glue is the NextAuth credentials bridge; in SvelteKit you'll use Lucia, Auth.js (SvelteKit adapter), or a hand-rolled session cookie instead.

## What you can copy verbatim

| File | Where it goes in SvelteKit |
|---|---|
| `templates/types/kingschat.d.ts` (the `KingschatProfile` interface) | `src/lib/types/kingschat.ts` (drop the NextAuth module augmentation block) |
| `templates/lib/kingschat-bridge-token.ts` | `src/lib/server/kingschat-bridge-token.ts` (Node runtime) |
| `templates/.env.example` | `.env` (rename `NEXTAUTH_URL` → `PUBLIC_APP_URL`) |
| `templates/prisma-fragment.prisma` | `prisma/schema.prisma` |

Set `KINGSCHAT_BRIDGE_SECRET` to a server-only key generated with `openssl rand -base64 32`.

## What needs translation

### Start route — `src/routes/auth/kingschat-signin/+server.ts`

```ts
import { redirect } from '@sveltejs/kit';
import { PUBLIC_APP_URL } from '$env/static/public';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
  const baseUrl = PUBLIC_APP_URL.replace(/\/$/, '');
  const redirectUri = `${baseUrl}/auth/kingschat-signin/callback`;

  const authUrl = new URL('https://accounts.kingsch.at/');
  authUrl.searchParams.set('client_id', 'com.kingschat');
  authUrl.searchParams.set('post_redirect', 'true');
  authUrl.searchParams.set('scopes', '["kingschat"]');
  authUrl.searchParams.set('redirect_uri', redirectUri);

  throw redirect(302, authUrl.toString());
};
```

### Callback — `src/routes/auth/kingschat-signin/callback/+server.ts`

The body is **identical** to the Next.js version (parse formData, fetch profile, upsert user). Only the request/response shape changes:

```ts
import { redirect } from '@sveltejs/kit';
import { db } from '$lib/server/db';
import { signKingsChatBridgeToken } from '$lib/server/kingschat-bridge-token';
import { env } from '$env/dynamic/private';
import { PUBLIC_APP_URL } from '$env/static/public';
import type { RequestHandler } from './$types';

const fail = (reason: string) => redirect(302, `${PUBLIC_APP_URL}/login?error=${reason}`);

async function handle({ request }: Parameters<RequestHandler>[0]): Promise<never> {
  const bridgeSecret = env.KINGSCHAT_BRIDGE_SECRET;
  if (!bridgeSecret) return fail('ServerMisconfigured');

  let accessToken: string | undefined, error: string | undefined;

  if (request.method === 'POST') {
    const form = await request.formData();
    accessToken = form.get('accessToken')?.toString();
    error = form.get('error')?.toString();
  } else {
    const sp = new URL(request.url).searchParams;
    accessToken = sp.get('accessToken') ?? undefined;
    error = sp.get('error') ?? undefined;
  }
  if (error) throw fail(error);
  if (!accessToken) throw fail('NoToken');

  const profileRes = await fetch('https://connect.kingsch.at/developer/api/profile', {
    headers: {
      authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0 (compatible; YourApp/1.0)',
    },
  });
  if (!profileRes.ok) throw fail('ProfileFetchFailed');
  const { profile } = await profileRes.json();
  if (!profile?.id || !profile?.email) throw fail('InvalidProfile');

  // Upsert: identical logic to the Next.js callback. Trimmed here for brevity.
  let user = await db.user.findFirst({ where: { kingsChatId: profile.id } });
  // ... (rest of the upsert: link by email or create new)

  const sessionToken = signKingsChatBridgeToken(user!.id, bridgeSecret);
  throw redirect(302, `${PUBLIC_APP_URL}/auth/kingschat-session-bridge?token=${sessionToken}`);
}

export const GET: RequestHandler = handle;
export const POST: RequestHandler = handle;
```

### Session bridge — `src/routes/auth/kingschat-session-bridge/+server.ts`

Before creating a session with any of the options below, verify the callback token with `verifyKingsChatBridgeToken(token, env.KINGSCHAT_BRIDGE_SECRET)`. Reject missing or invalid tokens, and use only the returned user ID to load the current linked account. The signed token can be replayed until it expires; do not log it.

#### Option A — Lucia v3

```ts
import { redirect } from '@sveltejs/kit';
import { lucia } from '$lib/server/auth';   // your Lucia instance
import { db } from '$lib/server/db';
import { verifyKingsChatBridgeToken } from '$lib/server/kingschat-bridge-token';
import { env } from '$env/dynamic/private';
import { PUBLIC_APP_URL } from '$env/static/public';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies }) => {
  const token = url.searchParams.get('token');
  if (!token) throw redirect(302, `${PUBLIC_APP_URL}/login?error=NoToken`);

  const userId = verifyKingsChatBridgeToken(token, env.KINGSCHAT_BRIDGE_SECRET);
  if (!userId) throw redirect(302, `${PUBLIC_APP_URL}/login?error=InvalidToken`);

  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user || !user.kingsChatId) throw redirect(302, `${PUBLIC_APP_URL}/login?error=UserNotFound`);

  const session = await lucia.createSession(user.id, {});
  const sessionCookie = lucia.createSessionCookie(session.id);
  cookies.set(sessionCookie.name, sessionCookie.value, { path: '/', ...sessionCookie.attributes });

  // No HTML interstitial needed — cookies are set in the same response.
  const dashboard = ['ADMIN', 'FINANCE_ADMIN', 'SUPER_ADMIN'].includes(user.role)
    ? '/admin/dashboard'
    : '/account/dashboard';
  throw redirect(302, dashboard);
};
```

#### Option B — Auth.js SvelteKit adapter

Auth.js for SvelteKit also supports a Credentials provider. The bridging pattern from the Next.js skill applies directly — just use `@auth/sveltekit`'s `signIn` instead of NextAuth's.

#### Option C — hand-rolled session

```ts
cookies.set('session_id', signedSessionId, {
  path: '/',
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  maxAge: 60 * 60 * 24 * 30,
});
throw redirect(302, dashboard);
```

In all three options, **you no longer need the `KINGSCHAT_TEMP_AUTH_` prefix trick** — that exists only because NextAuth requires a Credentials provider for non-OAuth sign-ins. SvelteKit lets you set the session cookie directly, so the bridge becomes a few lines.

### Link/unlink endpoint — `src/routes/auth/link-kingschat/+server.ts`

Translate the Next.js handler 1:1; the auth check becomes `const session = await locals.auth()`.

### Button — `src/lib/components/KingsChatButton.svelte`

```svelte
<button on:click={() => (window.location.href = '/auth/kingschat-signin')}
        class="w-full bg-[#5B21B6] hover:bg-[#4c1d95] text-white px-4 py-2 rounded">
  Sign in with KingsChat
</button>
```

Or even simpler:

```svelte
<a href="/auth/kingschat-signin" class="...">Sign in with KingsChat</a>
```

## Differences worth knowing

1. **Cookies:** SvelteKit lets you set the session cookie in the same response that redirects, so the "Signing you in…" HTML interstitial used in the Next.js bridge is **unnecessary**. Just `cookies.set(...)` then `throw redirect(...)`.
2. **`NEXTAUTH_URL` → `PUBLIC_APP_URL`:** SvelteKit has no NextAuth-specific env var. Use the public app URL.
3. **No `KINGSCHAT_TEMP_AUTH_` prefix:** with direct cookie writes you don't need to bridge through a credentials provider.
4. **Route paths:** the Next.js skill uses `/api/auth/...`. SvelteKit conventions usually drop the `/api` prefix for auth (`/auth/...`). Either works — just keep the `redirect_uri` consistent with whatever you choose.
5. **Runtime:** The token helper uses Node's crypto APIs. For an edge adapter without Node compatibility, use a server-side session in the callback instead of a browser-visible bridge token.

## Other frameworks — the same three swaps

1. **Route handler shape:** Next.js `route.ts` → SvelteKit `+server.ts` → Remix `loader/action` → Express `router.get/post`.
2. **Session primitive:** NextAuth `signIn` → Lucia `createSession` → Auth.js → your cookie store.
3. **Templating:** RSC → Svelte → JSX/EJS/Liquid.

The KingsChat-facing logic (auth URL building, formData parsing, profile fetch, user upsert) is identical everywhere.
