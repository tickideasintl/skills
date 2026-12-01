import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { signKingsChatBridgeToken } from "@/lib/kingschat-bridge-token";

// /api/auth/kingschat-signin/callback
// KingsChat redirects here with the tokens directly in the request body (POST formData) — not
// a standard OAuth `code`. We accept both POST (the happy path) and GET (error redirects).
export async function GET(request: NextRequest)  { return handle(request); }
export async function POST(request: NextRequest) { return handle(request); }

async function handle(request: NextRequest) {
  const baseUrl = (process.env.NEXTAUTH_URL || "http://localhost:3000").replace(/\/$/, "");
  const bridgeSecret = process.env.KINGSCHAT_BRIDGE_SECRET;
  if (!bridgeSecret) return NextResponse.redirect(`${baseUrl}/login?error=ServerMisconfigured`);

  let accessToken: string | undefined;
  let error: string | undefined;

  if (request.method === "POST") {
    const form = await request.formData();
    accessToken = form.get("accessToken")?.toString();
    error = form.get("error")?.toString();
  } else {
    const sp = new URL(request.url).searchParams;
    accessToken = sp.get("accessToken") ?? undefined;
    error = sp.get("error") ?? undefined;
  }

  if (error) return NextResponse.redirect(`${baseUrl}/login?error=${error}`);
  if (!accessToken) return NextResponse.redirect(`${baseUrl}/login?error=NoToken`);

  // Fetch the profile. The response body wraps the user data under `profile`.
  const profileRes = await fetch("https://connect.kingsch.at/developer/api/profile", {
    headers: {
      authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
      // KingsChat's edge sometimes blocks default Node fetch UAs — set a browser-like UA.
      "User-Agent": "Mozilla/5.0 (compatible; YourApp/1.0)",
    },
  });
  if (!profileRes.ok) {
    return NextResponse.redirect(`${baseUrl}/login?error=ProfileFetchFailed`);
  }
  const { profile } = await profileRes.json();
  if (!profile?.id || !profile?.email) {
    return NextResponse.redirect(`${baseUrl}/login?error=InvalidProfile`);
  }

  // Upsert: by kingsChatId, then by email, else create.
  let user = await db.user.findFirst({ where: { kingsChatId: profile.id } });

  if (user) {
    user = await db.user.update({
      where: { id: user.id },
      data: {
        email: profile.email,
        firstName: profile.name?.split(" ")[0] || user.firstName,
        lastName:  profile.name?.split(" ").slice(1).join(" ") || user.lastName,
        kingsChatUsername: profile.username,
        avatar: profile.avatar || user.avatar,
      },
    });
  } else {
    const existingByEmail = await db.user.findFirst({ where: { email: profile.email } });
    if (existingByEmail) {
      // Link KingsChat to the existing email-based account.
      user = await db.user.update({
        where: { id: existingByEmail.id },
        data: {
          kingsChatId: profile.id,
          kingsChatUsername: profile.username,
          avatar: profile.avatar || existingByEmail.avatar,
        },
      });
    } else {
      // Brand-new user — no password, isVerified=true because KingsChat already verified email.
      user = await db.user.create({
        data: {
          email: profile.email,
          firstName: profile.name?.split(" ")[0] || "User",
          lastName:  profile.name?.split(" ").slice(1).join(" ") || "",
          kingsChatId: profile.id,
          kingsChatUsername: profile.username,
          avatar: profile.avatar,
          isVerified: true,
          passwordHash: "",
          role: "USER",
        },
      });
    }
  }

  const sessionToken = signKingsChatBridgeToken(user.id, bridgeSecret);

  return NextResponse.redirect(
    `${baseUrl}/api/auth/kingschat-session-bridge?token=${sessionToken}`
  );
}
