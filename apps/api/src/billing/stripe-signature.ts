import { createHmac, timingSafeEqual } from "node:crypto";

export class StripeSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StripeSignatureError";
  }
}

export function verifyStripeSignature(
  rawBody: string,
  header: string | undefined,
  secret: string,
  nowMs = Date.now(),
  toleranceSec = 300,
): void {
  if (!header) {
    throw new StripeSignatureError("Missing Stripe-Signature header.");
  }
  const items = Object.fromEntries(
    header.split(",").map((part) => {
      const [key, ...rest] = part.trim().split("=");
      return [key, rest.join("=")];
    }),
  );
  const timestamp = items.t;
  const expected = items.v1;
  if (!timestamp || !expected) {
    throw new StripeSignatureError("Invalid Stripe-Signature header.");
  }
  const ageSec = Math.abs(nowMs / 1000 - Number(timestamp));
  if (!Number.isFinite(ageSec) || ageSec > toleranceSec) {
    throw new StripeSignatureError("Stripe webhook timestamp is outside the tolerance window.");
  }
  const signed = `${timestamp}.${rawBody}`;
  const digest = createHmac("sha256", secret).update(signed, "utf8").digest("hex");
  const left = Buffer.from(digest, "utf8");
  const right = Buffer.from(expected, "utf8");
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    throw new StripeSignatureError("Stripe webhook signature verification failed.");
  }
}

export function signStripePayload(
  rawBody: string,
  secret: string,
  timestamp = Math.floor(Date.now() / 1000),
): string {
  const digest = createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");
  return `t=${timestamp},v1=${digest}`;
}
