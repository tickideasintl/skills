import assert from "node:assert/strict";
import { test } from "node:test";
import {
  signKingsChatBridgeToken,
  verifyKingsChatBridgeToken,
} from "../kingschat-oauth-integration/templates/lib/kingschat-bridge-token.ts";

const secret = "test-only signing key";

test("accepts an issued token until it expires", (t) => {
  let now = 1_000;
  t.mock.method(Date, "now", () => now);
  const token = signKingsChatBridgeToken("user-id", secret);

  now += 5 * 60 * 1000 - 1;
  assert.equal(verifyKingsChatBridgeToken(token, secret), "user-id");
  now += 1;
  assert.equal(verifyKingsChatBridgeToken(token, secret), null);
});

test("rejects unsigned, altered, or misconfigured tokens", () => {
  const token = signKingsChatBridgeToken("user-id", secret);
  const [payload, signature] = token.split(".");
  assert.equal(verifyKingsChatBridgeToken(payload, secret), null);
  assert.equal(verifyKingsChatBridgeToken(`${payload}x.${signature}`, secret), null);
  assert.equal(verifyKingsChatBridgeToken(`${token}.`, secret), null);
  assert.equal(verifyKingsChatBridgeToken(token, "wrong key"), null);
  assert.equal(verifyKingsChatBridgeToken(token, undefined), null);
  assert.throws(() => signKingsChatBridgeToken("user-id", undefined), /KINGSCHAT_BRIDGE_SECRET/);
});
