import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { signIn } from "@/lib/auth";
import { verifyKingsChatBridgeToken } from "@/lib/kingschat-bridge-token";

// /api/auth/kingschat-session-bridge
// Reads the short-lived token from the callback, then signs the user in via the Credentials
// provider using a special "KINGSCHAT_TEMP_AUTH_" prefixed password that the provider
// recognises (see templates/lib/auth-credentials-branch.ts).
export async function GET(request: NextRequest)  { return handle(request); }
export async function POST(request: NextRequest) { return handle(request); }

async function handle(request: NextRequest) {
  const baseUrl = (process.env.NEXTAUTH_URL || "http://localhost:3000").replace(/\/$/, "");
  const token = new URL(request.url).searchParams.get("token");
  if (!token) return NextResponse.redirect(`${baseUrl}/login?error=NoToken`);

  const userId = verifyKingsChatBridgeToken(token, process.env.KINGSCHAT_BRIDGE_SECRET);
  if (!userId) {
    return NextResponse.redirect(`${baseUrl}/login?error=InvalidToken`);
  }

  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user || !user.kingsChatId) {
    return NextResponse.redirect(`${baseUrl}/login?error=UserNotFound`);
  }

  await signIn("credentials", {
    email: user.email,
    password: `KINGSCHAT_TEMP_AUTH_${token}`,
    redirect: false,
  });

  const dashboard = ["ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN"].includes(user.role)
    ? "/admin/dashboard"
    : "/account/dashboard";

  // Tiny intermediary HTML page — gives the Set-Cookie a beat to be applied client-side
  // before navigating, avoiding a flash of unauthenticated state.
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>Signing you in…</title>
<style>body{font-family:system-ui;text-align:center;padding-top:30vh;color:#333}</style>
<p>Signing you in…</p>
<script>setTimeout(()=>location.href=${JSON.stringify(dashboard)},1200)</script>`,
    { headers: { "Content-Type": "text/html" } }
  );
}
