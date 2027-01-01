# KingsChat OAuth — Integration Deep Dive

Companion to `SKILL.md`. Read when something isn't working or you want to understand the design.

---

## 1. Why this isn't standard OAuth

KingsChat's documentation has historically said "Web application — coming soon" for the standard OAuth 2.0 code-exchange flow. Attempting it returns `406 Not Acceptable`:

```json
{ "error": "not acceptable" }
```

In practice, the KingsChat **web SDK** (used by the official apps) bypasses the code exchange entirely. It opens `https://accounts.kingsch.at/` with `post_redirect=true`, and after the user authenticates, KingsChat **POSTs the access/refresh tokens directly to your `redirect_uri`** as `multipart/form-data`. There is no `code → token` step.

So the working pattern is: imitate the web SDK. Use `client_id=com.kingschat`, ask for `scopes=["kingschat"]`, set `post_redirect=true`, and write your callback to accept POST formData.

NextAuth's built-in OAuth provider assumes a code exchange and will fail with 406. That's why this integration uses three custom routes + a Credentials-provider bridge.

---

## 2. End-to-end flow

```
┌──────────────────────┐
│ user clicks button   │
└──────────┬───────────┘
           ▼
GET  /api/auth/kingschat-signin
           │ 302 → https://accounts.kingsch.at/?client_id=com.kingschat&post_redirect=true&scopes=["kingschat"]&redirect_uri=...
           ▼
┌──────────────────────┐
│ KingsChat sign-in UI │
└──────────┬───────────┘
           │ user authenticates
           │ POST formData { accessToken, refreshToken } → your redirect_uri
           ▼
POST /api/auth/kingschat-signin/callback
           │ fetch https://connect.kingsch.at/developer/api/profile (Bearer accessToken)
           │ upsert User (by kingsChatId, then email, else create)
           │ sign a five-minute token containing the user ID
           │ 302 → /api/auth/kingschat-session-bridge?token=…
           ▼
GET  /api/auth/kingschat-session-bridge
           │ verify signature and expiry, fetch linked user
           │ prefix the original signed token with "KINGSCHAT_TEMP_AUTH_"
           │ signIn("credentials", { email, password: <wrapped> })
           │ → CredentialsProvider.authorize() verifies the token again and returns the user
           │ NextAuth sets session cookie
           ▼
HTML page "Signing you in…" → setTimeout 1.2s → location.href = /dashboard
```

---

## 3. Why the session bridge needs an HTML interstitial

If the bridge route does `return NextResponse.redirect(dashboard)`, the browser follows the 302 before NextAuth's `Set-Cookie` has been processed. On the dashboard page, server components see no session → 401 → bounce back to login → user loops.

A 1–2 second client-side `setTimeout` after rendering an HTML page lets the cookie commit. It looks like a "loading…" screen, which is acceptable UX.

If you really want to avoid the HTML page: use a server-side cookie-set + `next/headers` + redirect — but you have to replicate NextAuth's JWT signing yourself, which defeats the point of bridging.

---

## 4. Why the `KINGSCHAT_TEMP_AUTH_` prefix

Bridging into NextAuth means calling `signIn("credentials", …)`. Instead of a password, send the short-lived proof issued by the callback after it validates the KingsChat identity:

```
KINGSCHAT_TEMP_AUTH_<signed token>
```

The Credentials provider's `authorize()` sniffs the prefix and validates:

- HMAC-SHA256 signature matches the server-only `KINGSCHAT_BRIDGE_SECRET`, and the token has not expired
- The signed user ID identifies a current account with a `kingsChatId` and the submitted email

If either check fails, return null and refuse the sign-in.

**Security note:** the bridge token is a bearer credential and can be replayed before it expires. The query string may appear in browser history or access logs. Redact it from logs and do not extend its five-minute expiry. Use a server-stored, single-use nonce if replay protection is required.

---

## 5. Linking vs first-time login

The callback route does an upsert by `kingsChatId` first, then by `email`, then creates. This means:

- A user who signed up with email and later signs in with KingsChat (same email) gets their KingsChat ID attached automatically.
- A new user who only ever uses KingsChat gets a fresh row with `passwordHash=""`.

If you want explicit "link account" UX instead of silent linking by email, change the upsert to only match by `kingsChatId` and otherwise always create. Then expose `/api/auth/link-kingschat` (included as a template) for already-signed-in users to add KingsChat to their existing account.

---

## 6. The "no client secret" thing

KingsChat does not issue per-app credentials. Every web app integrating with KingsChat uses `client_id=com.kingschat`. There is no secret. This means:

- You cannot do anything that requires server-to-server auth with the KingsChat API.
- All you can do is verify a user holds an access token issued to your `redirect_uri`.
- The `redirect_uri` value is the only thing tying the sign-in to your app, so guard `NEXTAUTH_URL` carefully in production — a misconfigured CDN that lets someone forge a different origin could redirect tokens elsewhere.

---

## 7. Common errors and fixes

| Symptom | Likely cause | Fix |
|---|---|---|
| `406 Not Acceptable` from `connect.kingsch.at/.../token` | Using NextAuth's OAuth provider | Use the custom routes in this skill |
| User loops back to `/login?error=NoToken` | Callback never received tokens | `NEXTAUTH_URL` mismatch; check `redirect_uri` matches deployed origin exactly |
| `InvalidProfile` | Forgot the `body.profile` unwrap | The profile response is `{ profile: { ... } }`, not flat |
| Dashboard shows logged-out state immediately after redirect | Cookie hasn't committed yet | Keep the HTML interstitial with `setTimeout` |
| Profile fetch returns 403 | Default Node `User-Agent` blocked | Set `User-Agent: Mozilla/5.0 (compatible; YourApp/1.0)` |
| New user creation fails on missing `passwordHash` | DB column is non-null | Make it nullable, or write empty string (the callback already does this) |
| Linking silently overwrites another account | Two different KingsChat IDs share an email | Adjust upsert to prefer `kingsChatId` match and 409 on email collision (or call `/api/auth/link-kingschat` instead of relying on silent linking) |

---

## 8. Production hardening checklist

- [ ] `NEXTAUTH_URL` set to the production origin and verified at the `/api/test/kingschat-debug` endpoint.
- [ ] `kingschat-debug` endpoint deleted (or behind an admin guard).
- [ ] Bridge token TTL kept at 5 minutes or reduced.
- [ ] No logging of `accessToken`, `refreshToken`, or the temp auth token.
- [ ] `passwordHash` nullable in the production schema.
- [ ] At least one end-to-end sign-in tested against the deployed URL.
- [ ] Plan for refresh: KingsChat issues a refresh token but the included flow doesn't use it. If you need long-lived API calls, store it on the user row (encrypted) and add a refresh endpoint.

---

## 9. Adapting to non-Next.js stacks

The KingsChat-facing parts are framework-agnostic:

- Start route: a 302 with the right querystring.
- Callback: any handler that reads POST formData and can `fetch` the profile API.
- User upsert: any DB.

The Next.js-specific glue is the NextAuth credentials bridge. In other stacks, replace it with your app's server-side session API, such as `express-session` or a session cookie managed by your framework. Just keep the same idea: produce a short-lived, server-validated proof that a KingsChat-verified user is allowed to start a session.
