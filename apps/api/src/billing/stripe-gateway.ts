import {
  requireCheckoutConfig,
  requireSecretKey,
  requireWebhookSecret,
  type StripeEnvConfig,
} from "./stripe-config";
import { verifyStripeSignature } from "./stripe-signature";
import type {
  StripeCheckoutInput,
  StripeCheckoutResult,
  StripeGateway,
  StripePortalResult,
} from "./types";

export class LiveStripeGateway implements StripeGateway {
  constructor(
    private readonly env: NodeJS.ProcessEnv = process.env,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async createCheckoutSession(
    input: StripeCheckoutInput,
  ): Promise<StripeCheckoutResult> {
    const config = requireCheckoutConfig(this.env, input.plan);
    const priceId =
      input.plan === "session_pass"
        ? config.sessionPassPriceId
        : config.proPriceId;
    const body = new URLSearchParams();
    body.set("mode", input.plan === "pro" ? "subscription" : "payment");
    body.set("success_url", input.successUrl || config.successUrl);
    body.set("cancel_url", input.cancelUrl || config.cancelUrl);
    body.set("client_reference_id", input.userId);
    body.set("metadata[userId]", input.userId);
    body.set("metadata[plan]", input.plan);
    body.set("line_items[0][price]", priceId);
    body.set("line_items[0][quantity]", "1");
    if (input.plan === "pro") {
      body.set("subscription_data[metadata][userId]", input.userId);
      body.set("subscription_data[metadata][plan]", "pro");
    } else {
      body.set("payment_intent_data[metadata][userId]", input.userId);
      body.set("payment_intent_data[metadata][plan]", input.plan);
    }

    const payload = await this.stripeRequest(config, "/v1/checkout/sessions", body);
    const id = stringField(payload, "id");
    const url = stringField(payload, "url");
    if (!id || !url) {
      throw new Error("Stripe checkout did not return a payment URL.");
    }
    return { id, url };
  }

  async createPortalSession(
    customerId: string,
    returnUrl: string,
  ): Promise<StripePortalResult> {
    const secretKey = requireSecretKey(this.env);
    const body = new URLSearchParams();
    body.set("customer", customerId);
    body.set("return_url", returnUrl);
    const payload = await this.stripeRequest(
      { secretKey } as StripeEnvConfig,
      "/v1/billing_portal/sessions",
      body,
    );
    const url = stringField(payload, "url");
    if (!url) {
      throw new Error("Stripe billing portal did not return a URL.");
    }
    return { url };
  }

  constructEvent(rawBody: string, signature: string | undefined): unknown {
    const secret = requireWebhookSecret(this.env);
    verifyStripeSignature(rawBody, signature, secret);
    return JSON.parse(rawBody) as unknown;
  }

  private async stripeRequest(
    config: Pick<StripeEnvConfig, "secretKey">,
    path: string,
    body: URLSearchParams,
  ): Promise<Record<string, unknown>> {
    const response = await this.fetchImpl(`https://api.stripe.com${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.secretKey}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body,
    });
    const payload = (await response.json()) as Record<string, unknown>;
    if (!response.ok) {
      const error = payload.error as { message?: string } | undefined;
      throw new Error(
        error?.message || `Stripe request failed with status ${response.status}.`,
      );
    }
    return payload;
  }
}

function stringField(
  payload: Record<string, unknown>,
  key: string,
): string | null {
  const value = payload[key];
  return typeof value === "string" && value ? value : null;
}
