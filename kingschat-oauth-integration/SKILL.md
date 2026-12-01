---
name: kingschat-oauth-integration
description: Add "Sign in with KingsChat" to a web app. KingsChat uses a non-standard OAuth flow (direct token delivery via POST formData, no code exchange). Templates target Next.js + NextAuth; SvelteKit adaptation guide is bundled, and the OAuth flow itself is framework-agnostic.
---

# KingsChat OAuth Integration

KingsChat does **not** implement standard OAuth 2.0 web flow. Don't use NextAuth's OAuth provider — it will return `406 Not Acceptable`. Instead, mirror what the KingsChat web SDK does: redirect to `accounts.kingsch.at` with `post_redirect=true`, accept the tokens via a POST callback, fetch the profile, and create a session in whatever auth lib your app uses.

## Framework support

- **The OAuth flow itself is framework-agnostic** (HTTP redirects, POST formData parsing, profile fetch, user upsert). Same pattern works in Next.js, SvelteKit, Remix, Express, Hono, etc.
- **Templates in this skill target Next.js App Router + NextAuth.** They include the `KINGSCHAT_TEMP_AUTH_` Credentials-provider bridge needed to plug into NextAuth.
- **SvelteKit users:** see `reference/sveltekit-adaptation.md`. In SvelteKit (Lucia / Auth.js / hand-rolled cookies) you can write the session cookie **directly** from the bridge route — the temp-auth-token trick and HTML interstitial both go away.
- **Other frameworks:** see `reference/integration-deep-dive.md` §9. Three swaps: route handler shape, session primitive, templating engine.

## What's in this skill

```
kingschat-oauth-integration/
├── SKILL.md                                          ← you are here
├── reference/
│   ├── upstream-implementation-guide.md              ← long-form, original source
│   ├── integration-deep-dive.md                      ← the "why", state machine, fixes
│   ├── sveltekit-adaptation.md                       ← SvelteKit equivalents (Lucia/Auth.js/raw)
│   └── troubleshooting.md                            ← historical errors + resolutions
└── templates/                                        ← Next.js + NextAuth
    ├── .env.example
    ├── prisma-fragment.prisma
    ├── lib/auth-credentials-branch.ts                ← snippet to paste into your auth.ts
    ├── lib/kingschat-bridge-token.ts                 ← server-only signed handoff
    ├── types/kingschat.d.ts                          ← NextAuth module augmentation
    ├── api/auth/kingschat-signin/route.ts            ← start the flow
    ├── api/auth/kingschat-signin/callback/route.ts   ← receive tokens via POST formData
    ├── api/auth/kingschat-session-bridge/route.ts    ← bridge into NextAuth credentials
    ├── api/auth/link-kingschat/route.ts              ← link/unlink for signed-in users
    ├── api/test/kingschat-debug/route.ts             ← dev-only sanity endpoint
    └── components/auth/KingsChatButton.tsx
```

## Quick start (Next.js App Router + NextAuth)

1. Copy `templates/api/**` into `src/app/api/**` (preserves the route paths).
2. Copy `templates/components/auth/KingsChatButton.tsx` and `templates/types/kingschat.d.ts` into your project.
3. Copy `templates/lib/kingschat-bridge-token.ts` to `src/lib/`. Copy the import and `kingsChatTempAuthBranch` function from `templates/lib/auth-credentials-branch.ts` into `src/lib/auth.ts`. Call the function first inside `CredentialsProvider.authorize()`; if it returns a user, return that user, otherwise continue with normal password verification.
4. Merge `templates/prisma-fragment.prisma` into `prisma/schema.prisma` (adds `kingsChatId`, `kingsChatUsername`, makes `passwordHash` nullable). Run `npx prisma migrate dev`.
5. Merge `templates/.env.example` into `.env`. `NEXTAUTH_URL` **must** match the deployed origin exactly.
6. Drop `<KingsChatButton />` into your login page.
7. Hit `/api/test/kingschat-debug` to verify env wiring, then end-to-end test. Delete the debug route before production.

## Endpoints baked into the templates

| Purpose | URL | Method |
|--------|-----|--------|
| Authorization UI | `https://accounts.kingsch.at/` | GET (redirect user) |
| Profile API | `https://connect.kingsch.at/developer/api/profile` | GET (Bearer) |

Authorization query params:

```
client_id=com.kingschat            // shared public id for all web apps
post_redirect=true                 // enables direct-token delivery
scopes=["kingschat"]               // JSON-array string, not space-separated
redirect_uri=<NEXTAUTH_URL>/api/auth/kingschat-signin/callback
```

Profile response shape: `{ profile: { id, email, username, name, avatar, ... } }` — note the outer `profile` wrapper.

## Env vars

```bash
NEXTAUTH_URL=https://yourapp.com      # exact deployed origin; no trailing slash
NEXTAUTH_SECRET=...                    # openssl rand -base64 32
KINGSCHAT_BRIDGE_SECRET=...            # separate server-only key; openssl rand -base64 32
DATABASE_URL=...
# No client secret — there isn't one.
```

## How the integration is wired

```
KingsChatButton ──► /api/auth/kingschat-signin
                       │ redirect to accounts.kingsch.at
                       ▼
                    user signs in
                       │ POST formData{accessToken,refreshToken} to redirect_uri
                       ▼
            /api/auth/kingschat-signin/callback
                       │ fetch profile, upsert user
                       │ redirect with a signed, five-minute user ID token
                       ▼
          /api/auth/kingschat-session-bridge
                       │ signIn("credentials", { password: "KINGSCHAT_TEMP_AUTH_..." })
                       │ HTML interstitial (1.2s) lets the cookie commit
                       ▼
                  dashboard
```

The bridge and `CredentialsProvider.authorize()` both verify the signature and expiry before using the user ID. The Credentials branch recognises the `KINGSCHAT_TEMP_AUTH_` prefix and fetches the current linked account.

## Top 10 gotchas (full list in `reference/integration-deep-dive.md`)

1. **Don't use NextAuth's OAuth provider** for KingsChat. It tries the code-exchange flow and gets 406.
2. **`scopes` is a JSON-array string** (`'["kingschat"]'`), not space-separated.
3. **The callback is POST formData**, not a GET with `?code=...`. Both methods are wired in the template just in case of error redirects.
4. **Profile response is wrapped** — unwrap `body.profile`.
5. **`client_id` is always `com.kingschat`.** No per-app IDs, no secret.
6. **`passwordHash` must be nullable** (or `""`) so OAuth-only users can be created.
7. **`NEXTAUTH_URL` must match the deployed origin exactly.** A mismatch silently breaks the flow.
8. **The HTML interstitial in the session bridge is not cosmetic.** Without the ~1.2s delay, the dashboard renders before the session cookie commits.
9. **The bridge token is sensitive.** Don't log it or extend the five-minute expiry. Signing prevents tampering, not replay within that window.
10. **Set a browser-like `User-Agent` on the profile fetch.** KingsChat's edge sometimes blocks default Node UAs.

## Debug

`templates/api/test/kingschat-debug/route.ts` returns the computed callback URL and a pre-built auth URL. Use it to verify config without going through the whole flow. **Delete it before production.**

## Adoption checklist

- [ ] Three API routes in place: signin, callback, session-bridge.
- [ ] `link-kingschat` route in place (if you need linking after sign-up).
- [ ] `KINGSCHAT_TEMP_AUTH_` branch added to your CredentialsProvider.authorize().
- [ ] `User` schema has `kingsChatId` (unique), `kingsChatUsername`, and nullable `passwordHash`.
- [ ] `NEXTAUTH_URL` set and verified at `/api/test/kingschat-debug`.
- [ ] Button rendered on `/login`.
- [ ] Debug route removed for production.
- [ ] End-to-end sign-in verified on the deployed URL.
