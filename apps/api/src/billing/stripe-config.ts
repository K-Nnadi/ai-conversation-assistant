export class StripeConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StripeConfigError";
  }
}

export interface StripeEnvConfig {
  secretKey: string;
  webhookSecret: string;
  sessionPassPriceId: string;
  proPriceId: string;
  successUrl: string;
  cancelUrl: string;
}

export function readStripeConfig(
  env: NodeJS.ProcessEnv = process.env,
): Partial<StripeEnvConfig> {
  return {
    secretKey: emptyToUndefined(env.STRIPE_SECRET_KEY),
    webhookSecret: emptyToUndefined(env.STRIPE_WEBHOOK_SECRET),
    sessionPassPriceId: emptyToUndefined(env.STRIPE_PRICE_SESSION_PASS),
    proPriceId: emptyToUndefined(env.STRIPE_PRICE_PRO),
    successUrl:
      emptyToUndefined(env.STRIPE_SUCCESS_URL) ??
      "http://127.0.0.1:1420/?billing=success",
    cancelUrl:
      emptyToUndefined(env.STRIPE_CANCEL_URL) ??
      "http://127.0.0.1:1420/?billing=cancel",
  };
}

export function requireCheckoutConfig(
  env: NodeJS.ProcessEnv = process.env,
  plan: "session_pass" | "pro",
): StripeEnvConfig {
  const config = readStripeConfig(env);
  if (!config.secretKey) {
    throw new StripeConfigError(
      "Stripe checkout is unavailable because STRIPE_SECRET_KEY is not set.",
    );
  }
  const priceId =
    plan === "session_pass" ? config.sessionPassPriceId : config.proPriceId;
  if (!priceId) {
    const name =
      plan === "session_pass" ? "STRIPE_PRICE_SESSION_PASS" : "STRIPE_PRICE_PRO";
    throw new StripeConfigError(
      `Stripe checkout is unavailable because ${name} is not set.`,
    );
  }
  return {
    secretKey: config.secretKey,
    webhookSecret: config.webhookSecret ?? "",
    sessionPassPriceId: config.sessionPassPriceId ?? "",
    proPriceId: config.proPriceId ?? "",
    successUrl: config.successUrl ?? "http://127.0.0.1:1420/?billing=success",
    cancelUrl: config.cancelUrl ?? "http://127.0.0.1:1420/?billing=cancel",
  };
}

export function requireWebhookSecret(
  env: NodeJS.ProcessEnv = process.env,
): string {
  const secret = emptyToUndefined(env.STRIPE_WEBHOOK_SECRET);
  if (!secret) {
    throw new StripeConfigError(
      "Stripe webhook verification is unavailable because STRIPE_WEBHOOK_SECRET is not set.",
    );
  }
  return secret;
}

export function requireSecretKey(env: NodeJS.ProcessEnv = process.env): string {
  const secret = emptyToUndefined(env.STRIPE_SECRET_KEY);
  if (!secret) {
    throw new StripeConfigError(
      "Stripe is unavailable because STRIPE_SECRET_KEY is not set.",
    );
  }
  return secret;
}

function emptyToUndefined(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}
