import type { EntitlementService } from "./entitlement-service";
import type { EntitlementStore } from "./entitlement-store";
import { isPaidPlanId } from "./plans";
import type { StripeEventLike } from "./types";

export interface WebhookProcessResult {
  duplicate: boolean;
  status: "processed" | "ignored";
  type: string;
}

export async function processStripeWebhook(
  event: unknown,
  store: EntitlementStore,
  entitlements: EntitlementService,
): Promise<WebhookProcessResult> {
  const parsed = parseStripeEvent(event);
  const inserted = await store.insertBillingEvent({
    id: parsed.id,
    type: parsed.type,
    status: "received",
    payload: parsed as unknown as Record<string, unknown>,
  });
  if (inserted === "exists") {
    const existing = await store.getBillingEvent(parsed.id);
    if (existing?.status === "failed") {
      // Allow Stripe retries to reprocess a previously failed event.
    } else {
      return {
        duplicate: true,
        status: existing?.status === "ignored" ? "ignored" : "processed",
        type: parsed.type,
      };
    }
  }

  try {
    const status = await applyStripeEvent(parsed, entitlements);
    await store.updateBillingEvent(parsed.id, status);
    return { duplicate: false, status, type: parsed.type };
  } catch (error) {
    await store.updateBillingEvent(parsed.id, "failed");
    throw error;
  }
}

async function applyStripeEvent(
  event: StripeEventLike,
  entitlements: EntitlementService,
): Promise<"processed" | "ignored"> {
  const object = event.data.object;
  switch (event.type) {
    case "checkout.session.completed": {
      const paymentStatus = stringField(object, "payment_status");
      if (paymentStatus && paymentStatus !== "paid" && paymentStatus !== "no_payment_required") {
        return "ignored";
      }
      const userId =
        stringField(object, "client_reference_id") ||
        metadataField(object, "userId");
      const plan = metadataField(object, "plan");
      if (!userId || !plan || !isPaidPlanId(plan)) {
        return "ignored";
      }
      await entitlements.grantPaidPlan({
        userId,
        plan,
        stripeCustomerId: stringField(object, "customer"),
        stripeSubscriptionId: stringField(object, "subscription"),
        stripeCheckoutSessionId: stringField(object, "id"),
        stripePaymentIntentId: stringField(object, "payment_intent"),
      });
      return "processed";
    }
    case "invoice.paid": {
      const subscriptionId = stringField(object, "subscription");
      if (!subscriptionId) {
        return "ignored";
      }
      const period = object.lines as
        | { data?: Array<{ period?: { start?: number; end?: number } }> }
        | undefined;
      const first = period?.data?.[0]?.period;
      await entitlements.renewPro({
        userId: metadataField(object, "userId"),
        stripeCustomerId: stringField(object, "customer"),
        stripeSubscriptionId: subscriptionId,
        periodStart: unixToIso(first?.start),
        periodEnd: unixToIso(first?.end),
      });
      return "processed";
    }
    case "customer.subscription.updated": {
      const status = stringField(object, "status");
      if (status === "canceled" || status === "unpaid" || status === "incomplete_expired") {
        await entitlements.cancelSubscription({
          userId: metadataField(object, "userId"),
          stripeCustomerId: stringField(object, "customer"),
          stripeSubscriptionId: stringField(object, "id"),
        });
        return "processed";
      }
      await entitlements.markCancelAtPeriodEnd({
        userId: metadataField(object, "userId"),
        stripeCustomerId: stringField(object, "customer"),
        stripeSubscriptionId: stringField(object, "id"),
        cancelAtPeriodEnd: Boolean(object.cancel_at_period_end),
        periodEnd: unixToIso(numberField(object, "current_period_end")),
      });
      return "processed";
    }
    case "customer.subscription.deleted": {
      await entitlements.cancelSubscription({
        userId: metadataField(object, "userId"),
        stripeCustomerId: stringField(object, "customer"),
        stripeSubscriptionId: stringField(object, "id"),
      });
      return "processed";
    }
    case "charge.refunded": {
      await entitlements.refund({
        userId: metadataField(object, "userId"),
        stripeCustomerId: stringField(object, "customer"),
        stripePaymentIntentId: stringField(object, "payment_intent"),
      });
      return "processed";
    }
    default:
      return "ignored";
  }
}

export function parseStripeEvent(event: unknown): StripeEventLike {
  if (!event || typeof event !== "object") {
    throw new Error("Stripe webhook payload is invalid.");
  }
  const value = event as Record<string, unknown>;
  const data = value.data as { object?: Record<string, unknown> } | undefined;
  if (
    typeof value.id !== "string" ||
    typeof value.type !== "string" ||
    !data?.object
  ) {
    throw new Error("Stripe webhook payload is invalid.");
  }
  return {
    id: value.id,
    type: value.type,
    data: { object: data.object },
  };
}

function metadataField(
  object: Record<string, unknown>,
  key: string,
): string | null {
  const metadata = object.metadata;
  if (!metadata || typeof metadata !== "object") {
    return null;
  }
  const value = (metadata as Record<string, unknown>)[key];
  return typeof value === "string" && value ? value : null;
}

function stringField(
  object: Record<string, unknown>,
  key: string,
): string | null {
  const value = object[key];
  return typeof value === "string" && value ? value : null;
}

function numberField(
  object: Record<string, unknown>,
  key: string,
): number | null {
  const value = object[key];
  return typeof value === "number" ? value : null;
}

function unixToIso(value: number | null | undefined): string | null {
  if (!value) {
    return null;
  }
  return new Date(value * 1000).toISOString();
}
