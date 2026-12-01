# KingsChat OAuth Implementation Guide

> **Complete Implementation Guide for KingsChat OAuth Authentication**  
> This guide provides a step-by-step implementation for integrating KingsChat OAuth in any web application.

## Table of Contents
1. [Overview](#overview)
2. [Authentication Flow](#authentication-flow)
3. [Implementation Steps](#implementation-steps)
4. [Code Examples](#code-examples)
5. [Database Schema](#database-schema)
6. [Security Considerations](#security-considerations)
7. [Testing & Debugging](#testing--debugging)
8. [Common Issues](#common-issues)

---

## Overview

KingsChat uses a **non-standard OAuth 2.0 flow** that differs from typical OAuth implementations:

- **Direct Token Delivery**: Access and refresh tokens are sent directly in POST callbacks (no authorization code exchange)
- **Standard Client ID**: Uses `com.kingschat` for all web applications
- **Specific Parameter Format**: Requires JSON array format for scopes and special parameters

### Key Endpoints
- **Authorization**: `https://accounts.kingsch.at/`
- **Profile API**: `https://connect.kingsch.at/developer/api/profile`

### Authentication Parameters
```javascript
{
  client_id: "com.kingschat",
  scopes: '["kingschat"]',           // JSON array as string
  post_redirect: "true",             // Enable direct token delivery
  redirect_uri: "your_callback_url"
}
```

---

## Authentication Flow

```mermaid
graph TD
    A[User clicks "Sign in with KingsChat"] --> B[Redirect to KingsChat Authorization]
    B --> C[User authenticates on KingsChat]
    C --> D[KingsChat sends POST with tokens to callback]
    D --> E[Extract accessToken from form data]
    E --> F[Fetch user profile from KingsChat API]
    F --> G[Create/update user in database]
    G --> H[Create application session]
    H --> I[Redirect to dashboard]
```

---

## Implementation Steps

### Step 1: Create Authorization Endpoint

Create an API route to initiate KingsChat authentication:

**File**: `/api/auth/kingschat-signin/route.ts`

```typescript
import { NextResponse } from "next/server";
import { NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  try {
    const redirectUri = `${process.env.NEXTAUTH_URL}/api/auth/kingschat-signin/callback`;
    
    // Build authorization URL with exact parameters used by working sites
    const authUrl = new URL("https://accounts.kingsch.at/");
    authUrl.searchParams.set("client_id", "com.kingschat");
    authUrl.searchParams.set("post_redirect", "true");
    authUrl.searchParams.set("scopes", '["kingschat"]');  // JSON array as string
    authUrl.searchParams.set("redirect_uri", redirectUri);
    
    console.log("KingsChat authorization URL:", authUrl.toString());
    
    return NextResponse.redirect(authUrl.toString());
  } catch (error) {
    console.error("KingsChat auth initiation error:", error);
    return NextResponse.json(
      { error: "Failed to initiate KingsChat authentication" },
      { status: 500 }
    );
  }
}
```

### Step 2: Create Callback Handler

Handle the POST callback from KingsChat with direct tokens:

**File**: `/api/auth/kingschat-signin/callback/route.ts`

```typescript
import { NextResponse } from "next/server";
import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import { signKingsChatBridgeToken } from "@/lib/kingschat-bridge-token";

const prisma = new PrismaClient();

export async function GET(request: NextRequest) {
  return NextResponse.redirect(`${process.env.NEXTAUTH_URL}/login?error=InvalidCallback`);
}

export async function POST(request: NextRequest) {
  const bridgeSecret = process.env.KINGSCHAT_BRIDGE_SECRET;
  if (!bridgeSecret) {
    return NextResponse.redirect(`${process.env.NEXTAUTH_URL}/login?error=ServerMisconfigured`);
  }

  try {
    console.log("=== KingsChat Callback (POST) ===");
    
    // Extract tokens from form data (KingsChat's non-standard approach)
    const formData = await request.formData();
    const accessToken = formData.get("accessToken")?.toString();
    const refreshToken = formData.get("refreshToken")?.toString();

    if (!accessToken) {
      console.error("No access token received from KingsChat");
      return NextResponse.redirect(`${process.env.NEXTAUTH_URL}/login?error=NoAccessToken`);
    }

    console.log("Received tokens from KingsChat:", {
      accessToken: accessToken.substring(0, 20) + "...",
      hasRefreshToken: !!refreshToken
    });

    // Fetch user profile from KingsChat API
    const profileResponse = await fetch("https://connect.kingsch.at/developer/api/profile", {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "Accept": "application/json",
        "User-Agent": "Mozilla/5.0 (compatible; YourApp/1.0)",
      },
    });

    if (!profileResponse.ok) {
      const errorText = await profileResponse.text();
      console.error("KingsChat profile fetch failed:", {
        status: profileResponse.status,
        statusText: profileResponse.statusText,
        body: errorText
      });
      return NextResponse.redirect(`${process.env.NEXTAUTH_URL}/login?error=ProfileFetchFailed`);
    }

    const profileData = await profileResponse.json();
    const profile = profileData.profile; // KingsChat wraps profile in 'profile' key

    console.log("KingsChat profile data:", {
      id: profile.id,
      email: profile.email,
      username: profile.username,
      name: profile.name,
      isEmailVerified: profile.is_email_verified
    });

    // Create or update user in database
    const user = await prisma.user.upsert({
      where: {
        email: profile.email,
      },
      update: {
        name: profile.name || profile.username,
        kingsChatId: profile.id,
        kingsChatUsername: profile.username,
        kingsChatConnected: true,
        isVerified: profile.is_email_verified || false,
      },
      create: {
        email: profile.email,
        name: profile.name || profile.username,
        firstName: profile.name?.split(' ')[0] || profile.username,
        lastName: profile.name?.split(' ').slice(1).join(' ') || '',
        role: "USER",
        isVerified: profile.is_email_verified || false,
        kingsChatId: profile.id,
        kingsChatUsername: profile.username,
        kingsChatConnected: true,
      },
    });

    console.log("User created/updated:", {
      id: user.id,
      email: user.email,
      role: user.role
    });

    const sessionToken = signKingsChatBridgeToken(user.id, bridgeSecret);
    return NextResponse.redirect(
      `${process.env.NEXTAUTH_URL}/api/auth/kingschat-session-bridge?token=${sessionToken}`
    );

  } catch (error) {
    console.error("KingsChat callback processing error:", error);
    return NextResponse.redirect(`${process.env.NEXTAUTH_URL}/login?error=CallbackProcessingError`);
  }
}
```

### Step 3: Create Session Handler

Use the [session-bridge route template](../templates/api/auth/kingschat-session-bridge/route.ts)
and its [Credentials provider branch](../templates/lib/auth-credentials-branch.ts).
Both use the [shared token helper](../templates/lib/kingschat-bridge-token.ts) to
verify the signature and expiry before establishing a NextAuth session.

---

## Code Examples

### Frontend Login Button

```typescript
// components/KingsChatButton.tsx
export function KingsChatButton() {
  return (
    <a
      href="/api/auth/kingschat-signin"
      className="flex items-center justify-center w-full px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors"
    >
      <svg className="w-5 h-5 mr-2" viewBox="0 0 24 24" fill="currentColor">
        {/* KingsChat icon */}
      </svg>
      Sign in with KingsChat
    </a>
  );
}
```

### Environment Variables

```bash
# .env.local
NEXTAUTH_URL=http://localhost:3000
# In production: NEXTAUTH_URL=https://yourdomain.com
KINGSCHAT_BRIDGE_SECRET= # Server-only key generated with openssl rand -base64 32

# Database connection
DATABASE_URL="postgresql://username:password@localhost:5432/yourdb"
```

---

## Database Schema

### Prisma Schema Extensions

```prisma
model User {
  id                   String   @id @default(cuid())
  email                String   @unique
  name                 String?
  firstName            String?
  lastName             String?
  role                 UserRole @default(USER)
  isVerified           Boolean  @default(false)
  
  // KingsChat Integration Fields
  kingsChatId          String?  @unique @map("kings_chat_id")
  kingsChatUsername    String?  @map("kings_chat_username")
  kingsChatConnected   Boolean  @default(false) @map("kings_chat_connected")
  
  createdAt            DateTime @default(now()) @map("created_at")
  updatedAt            DateTime @updatedAt @map("updated_at")

  @@map("users")
}

enum UserRole {
  USER
  AMBASSADOR
  VOLUNTEER
  ADMIN
  FINANCE_ADMIN
  SUPER_ADMIN
}
```

### Migration

```sql
-- Add KingsChat fields to existing users table
ALTER TABLE users ADD COLUMN kings_chat_id TEXT;
ALTER TABLE users ADD COLUMN kings_chat_username TEXT;
ALTER TABLE users ADD COLUMN kings_chat_connected BOOLEAN DEFAULT FALSE;

-- Add unique constraint for KingsChat ID
ALTER TABLE users ADD CONSTRAINT users_kings_chat_id_unique UNIQUE (kings_chat_id);
```

---

## Security Considerations

### 1. Token Validation
- Validate access tokens before profile requests
- Verify the signature and expiry of each session handoff token
- Sanitize all user input from KingsChat responses

### 2. Error Handling
- Never expose internal errors to users
- Log detailed errors server-side for debugging
- Implement graceful fallbacks for authentication failures

### 3. Session Management
- Keep the bridge signing key and bearer token out of logs
- Implement proper session cleanup and expiration
- Consider integrating with existing NextAuth.js sessions for consistency

### 4. Database Security
```typescript
// Always use parameterized queries
const user = await prisma.user.upsert({
  where: { email: profile.email },  // Safe with Prisma
  // ... rest of the operation
});
```

---

## Testing & Debugging

### Debug Endpoint

Create a test endpoint for debugging:

```typescript
// /api/test/kingschat-debug/route.ts
export async function GET() {
  return NextResponse.json({
    endpoints: {
      authorization: "https://accounts.kingsch.at/",
      profile: "https://connect.kingsch.at/developer/api/profile"
    },
    parameters: {
      client_id: "com.kingschat",
      scopes: '["kingschat"]',
      post_redirect: "true"
    },
    environment: {
      NEXTAUTH_URL: process.env.NEXTAUTH_URL,
      callback_url: `${process.env.NEXTAUTH_URL}/api/auth/kingschat-signin/callback`
    }
  });
}
```

### Testing Checklist

- [ ] Authorization URL construction is correct
- [ ] Callback handles POST requests properly
- [ ] Tokens are extracted from form data
- [ ] Profile API request includes proper headers
- [ ] Database operations succeed
- [ ] Session creation works
- [ ] Error handling covers all edge cases
- [ ] Redirect URLs match environment configuration

---

## Common Issues

### 1. 406 Not Acceptable Error
**Cause**: Using traditional OAuth code exchange instead of direct token handling  
**Solution**: Handle POST callback with form data extraction

### 2. Missing Profile Data
**Cause**: Incorrect Authorization header or API endpoint  
**Solution**: Use `Bearer ${accessToken}` and correct profile endpoint

### 3. Redirect URI Mismatch
**Cause**: Environment URL doesn't match configured callback  
**Solution**: Ensure NEXTAUTH_URL matches actual running domain/port

### 4. PKCE Parameter Conflicts
**Cause**: NextAuth.js adding standard OAuth parameters  
**Solution**: Use custom implementation, bypass NextAuth provider

### 5. Session Creation Issues
**Cause**: Invalid signature, expired token, or mismatched server keys

**Solution**: Check the signing key configuration and start a fresh sign-in

---

## Required NextAuth.js session bridge

The Next.js flow in this guide requires the [Credentials provider bridge](../templates/lib/auth-credentials-branch.ts) to create a NextAuth session. The signed callback token is only proof for the bridge; it does not create a session by itself.

If you do not use NextAuth, see the [SvelteKit adaptation](sveltekit-adaptation.md) or use your framework's session API directly in the callback after verifying the KingsChat identity.

---

## Production Deployment

### Environment Configuration
```bash
# Production .env
NEXTAUTH_URL=https://yourdomain.com
DATABASE_URL=your_production_database_url
```

### Vercel Configuration
```json
// vercel.json
{
  "functions": {
    "app/api/auth/kingschat-signin/callback/route.js": {
      "maxDuration": 30
    }
  }
}
```

---

## Summary

This implementation provides:

✅ **Complete KingsChat OAuth Flow**  
✅ **Database Integration**  
✅ **Security Best Practices**  
✅ **Error Handling**  
✅ **Production Ready**  
✅ **Extensible Architecture**

The key insight is that KingsChat uses a simplified OAuth flow with direct token delivery, requiring a custom implementation that bypasses standard OAuth library abstractions.

---

**Last Updated**: January 2025  
**Tested With**: KingsChat OAuth API, Next.js 15, Prisma ORM  
**Status**: Production Ready ✅