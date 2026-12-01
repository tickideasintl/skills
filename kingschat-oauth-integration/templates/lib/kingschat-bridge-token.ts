import { createHmac, timingSafeEqual } from "node:crypto";

const TTL_MS = 5 * 60 * 1000;

function signature(payload: string, secret: string): Buffer {
  return Buffer.from(createHmac("sha256", secret).update(payload).digest("base64url"));
}

export function signKingsChatBridgeToken(userId: string, secret: string | undefined): string {
  if (!secret) throw new Error("KINGSCHAT_BRIDGE_SECRET is required");

  const payload = Buffer.from(
    JSON.stringify({ userId, expiresAt: Date.now() + TTL_MS })
  ).toString("base64url");
  return `${payload}.${signature(payload, secret).toString()}`;
}

export function verifyKingsChatBridgeToken(token: string, secret: string | undefined): string | null {
  if (!secret) return null;

  const [payload, encodedSignature, extra] = token.split(".");
  if (!payload || !encodedSignature || extra !== undefined) return null;

  const provided = Buffer.from(encodedSignature);
  const expected = signature(payload, secret);
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;

  try {
    const { userId, expiresAt } = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (typeof userId !== "string" || !userId || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) {
      return null;
    }
    return userId;
  } catch {
    return null;
  }
}
