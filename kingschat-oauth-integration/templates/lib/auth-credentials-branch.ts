// This is NOT a standalone file — it's a snippet to paste into the top of your
// CredentialsProvider's authorize() in src/lib/auth.ts. The branch detects the
// "KINGSCHAT_TEMP_AUTH_" prefixed password produced by the session bridge, verifies
// the signed token, and returns the user object.
//
// If the prefix is not present, fall through to your normal email + password handling.
//
// Copy this import to the top of src/lib/auth.ts.
import { verifyKingsChatBridgeToken } from "./kingschat-bridge-token";

/* eslint-disable @typescript-eslint/no-explicit-any */

async function kingsChatTempAuthBranch(credentials: any) {
  if (
    typeof credentials?.password !== "string" ||
    !credentials.password.startsWith("KINGSCHAT_TEMP_AUTH_")
  ) {
    return null; // fall through to normal credentials flow
  }

  const token = credentials.password.slice("KINGSCHAT_TEMP_AUTH_".length);
  const userId = verifyKingsChatBridgeToken(token, process.env.KINGSCHAT_BRIDGE_SECRET);
  if (!userId) return null;

  // Lazy import to keep this snippet copy-pasteable.
  const { db } = await import("./db");
  const user = await db.user.findUnique({
    where: { id: userId },
  });
  if (!user || !user.kingsChatId || user.email !== credentials.email) return null;

  return {
    id: user.id,
    email: user.email,
    name: `${user.firstName} ${user.lastName}`.trim(),
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    isVerified: user.isVerified,
    avatar: user.avatar,
    kingsChatId: user.kingsChatId,
  };
}

// Example usage inside CredentialsProvider.authorize():
//
//   async authorize(credentials) {
//     const kc = await kingsChatTempAuthBranch(credentials);
//     if (kc) return kc;
//
//     // ... your existing email+password logic ...
//   }
