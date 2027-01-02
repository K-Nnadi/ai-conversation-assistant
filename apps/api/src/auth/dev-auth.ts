import { createHmac, timingSafeEqual } from "node:crypto";
import { assertSafeDevAuthSecret } from "./dev-auth-secret";

export interface DevAuthUser {
  id: string;
  displayName: string;
}

interface TokenPayload {
  sub: string;
  name: string;
  exp: number;
}

export function issueDevToken(
  user: DevAuthUser,
  secret: string,
  ttlMs = 12 * 60 * 60 * 1000,
): string {
  const safeSecret = assertSafeDevAuthSecret(secret);
  const payload: TokenPayload = {
    sub: user.id,
    name: user.displayName,
    exp: Date.now() + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = sign(encoded, safeSecret);
  return `${encoded}.${signature}`;
}

export function verifyDevToken(
  token: string | undefined,
  secret: string,
): DevAuthUser {
  const safeSecret = assertSafeDevAuthSecret(secret);
  if (!token) {
    throw new Error("Missing development auth token");
  }
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) {
    throw new Error("Invalid development auth token");
  }
  const expected = sign(encoded, safeSecret);
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    throw new Error("Invalid development auth token");
  }
  const payload = JSON.parse(
    Buffer.from(encoded, "base64url").toString("utf8"),
  ) as TokenPayload;
  if (!payload.sub || payload.exp < Date.now()) {
    throw new Error("Expired development auth token");
  }
  return { id: payload.sub, displayName: payload.name || payload.sub };
}

export function readBearerToken(
  header: string | string[] | undefined,
): string | undefined {
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) {
    return undefined;
  }
  const match = /^Bearer\s+(.+)$/i.exec(value);
  return match?.[1];
}

function sign(encoded: string, secret: string): string {
  return createHmac("sha256", secret).update(encoded).digest("base64url");
}
