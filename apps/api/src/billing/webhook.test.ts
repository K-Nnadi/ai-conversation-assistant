import { describe, expect, test } from "bun:test";
import { EntitlementService } from "./entitlement-service";
import { MemoryEntitlementStore } from "./entitlement-store";
import { PLANS } from "./plans";
import { requireCheckoutConfig, requireWebhookSecret } from "./stripe-config";
import { signStripePayload, verifyStripeSignature } from "./stripe-signature";
import { processStripeWebhook } from "./webhook";

function checkoutEvent(id: string, userId = "user_1") {
  return {
    id,
    type: "checkout.session.completed",
    data: {
      object: {
        id: "cs_test_1",
        client_reference_id: userId,
        payment_status: "paid",
        customer: "cus_123",
        payment_intent: "pi_123",
        metadata: { userId, plan: "session_pass" },
      },
    },
  };
}

describe("stripe webhook idempotency", () => {
  test("grants a paid plan once when the same event is delivered twice", async () => {
    const store = new MemoryEntitlementStore();
    const entitlements = new EntitlementService(store);
    await entitlements.snapshot("user_1");

    const first = await processStripeWebhook(
      checkoutEvent("evt_1"),
      store,
      entitlements,
    );
    const second = await processStripeWebhook(
      checkoutEvent("evt_1"),
      store,
      entitlements,
    );

    expect(first.duplicate).toBe(false);
    expect(first.status).toBe("processed");
    expect(second.duplicate).toBe(true);
    const snapshot = await entitlements.snapshot("user_1");
    expect(snapshot.plan).toBe("session_pass");
    expect(snapshot.remainingMs).toBe(PLANS.session_pass.allowanceMs);
  });

  test("refunds revoke remaining paid allowance", async () => {
    const store = new MemoryEntitlementStore();
    const entitlements = new EntitlementService(store);
    await processStripeWebhook(checkoutEvent("evt_pay"), store, entitlements);
    await entitlements.consume("user_1", 30_000);

    const refund = await processStripeWebhook(
      {
        id: "evt_refund",
        type: "charge.refunded",
        data: {
          object: {
            customer: "cus_123",
            payment_intent: "pi_123",
            metadata: { userId: "user_1" },
          },
        },
      },
      store,
      entitlements,
    );
    expect(refund.status).toBe("processed");
    const snapshot = await entitlements.snapshot("user_1");
    expect(snapshot.status).toBe("refunded");
    expect(snapshot.remainingMs).toBe(0);
    expect(snapshot.audioMs).toBe(30_000);
  });

  test("subscription cancellation ends Pro access", async () => {
    const store = new MemoryEntitlementStore();
    const entitlements = new EntitlementService(store);
    await entitlements.grantPaidPlan({
      userId: "user_1",
      plan: "pro",
      stripeCustomerId: "cus_123",
      stripeSubscriptionId: "sub_123",
    });

    const canceled = await processStripeWebhook(
      {
        id: "evt_cancel",
        type: "customer.subscription.deleted",
        data: {
          object: {
            id: "sub_123",
            customer: "cus_123",
            metadata: { userId: "user_1" },
          },
        },
      },
      store,
      entitlements,
    );
    expect(canceled.status).toBe("processed");
    const snapshot = await entitlements.snapshot("user_1");
    expect(snapshot.plan).toBe("free");
    expect(snapshot.remainingMs).toBe(0);
  });

  test("duplicate cancellation does not change entitlement a second time", async () => {
    const store = new MemoryEntitlementStore();
    const entitlements = new EntitlementService(store);
    await entitlements.grantPaidPlan({
      userId: "user_1",
      plan: "pro",
      stripeSubscriptionId: "sub_123",
    });
    const event = {
      id: "evt_cancel_dup",
      type: "customer.subscription.deleted",
      data: {
        object: {
          id: "sub_123",
          customer: "cus_123",
          metadata: { userId: "user_1" },
        },
      },
    };
    await processStripeWebhook(event, store, entitlements);
    await entitlements.grantPaidPlan({
      userId: "user_1",
      plan: "session_pass",
    });
    const duplicate = await processStripeWebhook(event, store, entitlements);
    expect(duplicate.duplicate).toBe(true);
    const snapshot = await entitlements.snapshot("user_1");
    expect(snapshot.plan).toBe("session_pass");
    expect(snapshot.remainingMs).toBe(PLANS.session_pass.allowanceMs);
  });
});

describe("stripe configuration", () => {
  test("fails clearly when checkout keys are missing", () => {
    expect(() => requireCheckoutConfig({}, "session_pass")).toThrow(
      "STRIPE_SECRET_KEY is not set",
    );
    expect(() =>
      requireCheckoutConfig({ STRIPE_SECRET_KEY: "sk_test_placeholder" }, "pro"),
    ).toThrow("STRIPE_PRICE_PRO is not set");
  });

  test("fails clearly when the webhook secret is missing", () => {
    expect(() => requireWebhookSecret({})).toThrow(
      "STRIPE_WEBHOOK_SECRET is not set",
    );
  });

  test("verifies a Stripe webhook signature", () => {
    const body = '{"id":"evt_1"}';
    const secret = "whsec_test";
    const header = signStripePayload(body, secret, 1_700_000_000);
    expect(() =>
      verifyStripeSignature(body, header, secret, 1_700_000_000_000),
    ).not.toThrow();
    expect(() =>
      verifyStripeSignature(body, header, "wrong", 1_700_000_000_000),
    ).toThrow("signature verification failed");
  });
});
