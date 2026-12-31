import {
  ALLOWANCE_EXHAUSTED_MESSAGE,
  PLANS,
  entitlementMsFromAudioMs,
  remainingMinutes,
  remainingMs,
  type PaidPlanId,
  type PlanId,
} from "./plans";
import type { EntitlementStore } from "./entitlement-store";
import {
  BILLING_TEST_ALLOWANCE_MS,
  isBillingTestUser,
} from "./test-users";
import type {
  ConsumeResult,
  EntitlementRecord,
  EntitlementSnapshot,
} from "./types";

export class EntitlementError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "EntitlementError";
  }
}

export class EntitlementService {
  constructor(private readonly store: EntitlementStore) {}

  async snapshot(
    userId: string,
    displayName?: string,
  ): Promise<EntitlementSnapshot> {
    const record = await this.ensureTrial(userId, displayName);
    return toSnapshot(await this.ensureTestGrant(record));
  }

  async assertCanStart(userId: string, displayName?: string): Promise<void> {
    const record = await this.refreshExpiry(
      await this.ensureTestGrant(await this.ensureTrial(userId, displayName)),
    );
    if (remainingMs(record.allowanceMs, record.consumedMs) <= 0) {
      throw new EntitlementError(ALLOWANCE_EXHAUSTED_MESSAGE, 402);
    }
  }

  async consume(
    userId: string,
    audioMs: number,
    displayName?: string,
  ): Promise<ConsumeResult> {
    const record = await this.refreshExpiry(
      await this.ensureTestGrant(await this.ensureTrial(userId, displayName)),
    );
    const meteredAudioMs = Math.max(0, Math.round(audioMs));
    const requested = entitlementMsFromAudioMs(meteredAudioMs);
    const available = remainingMs(record.allowanceMs, record.consumedMs);
    const chargedEntitlementMs = Math.min(available, requested);

    record.audioMs += meteredAudioMs;
    record.consumedMs += chargedEntitlementMs;
    if (remainingMs(record.allowanceMs, record.consumedMs) <= 0) {
      record.status = record.status === "refunded" ? "refunded" : "exhausted";
    }
    await this.store.saveEntitlement(record);

    return {
      snapshot: toSnapshot(record),
      chargedEntitlementMs,
      meteredAudioMs,
      exhausted: remainingMs(record.allowanceMs, record.consumedMs) <= 0,
    };
  }

  async grantPaidPlan(input: {
    userId: string;
    plan: PaidPlanId;
    stripeCustomerId?: string | null;
    stripeSubscriptionId?: string | null;
    stripeCheckoutSessionId?: string | null;
    stripePaymentIntentId?: string | null;
    periodStart?: string | null;
    periodEnd?: string | null;
  }): Promise<EntitlementSnapshot> {
    await this.store.ensureUser(input.userId);
    const current = await this.ensureTrial(input.userId);
    const plan = PLANS[input.plan];
    const next: EntitlementRecord = {
      ...current,
      plan: input.plan,
      status: "active",
      allowanceMs:
        input.plan === "session_pass"
          ? current.plan === "session_pass"
            ? current.allowanceMs + plan.allowanceMs
            : plan.allowanceMs
          : plan.allowanceMs,
      consumedMs:
        input.plan === "session_pass" && current.plan === "session_pass"
          ? current.consumedMs
          : 0,
      periodStart: input.periodStart ?? new Date().toISOString(),
      periodEnd: input.periodEnd ?? defaultPeriodEnd(input.plan),
      stripeCustomerId: input.stripeCustomerId ?? current.stripeCustomerId,
      stripeSubscriptionId:
        input.stripeSubscriptionId ?? current.stripeSubscriptionId,
      stripeCheckoutSessionId:
        input.stripeCheckoutSessionId ?? current.stripeCheckoutSessionId,
      stripePaymentIntentId:
        input.stripePaymentIntentId ?? current.stripePaymentIntentId,
      cancelAtPeriodEnd: false,
    };
    await this.store.saveEntitlement(next);
    return toSnapshot(next);
  }

  async renewPro(input: {
    userId?: string | null;
    stripeCustomerId?: string | null;
    stripeSubscriptionId?: string | null;
    periodStart?: string | null;
    periodEnd?: string | null;
  }): Promise<EntitlementSnapshot | null> {
    const current = await this.lookup(input);
    if (!current) {
      return null;
    }
    const next: EntitlementRecord = {
      ...current,
      plan: "pro",
      status: "active",
      allowanceMs: PLANS.pro.allowanceMs,
      consumedMs: 0,
      periodStart: input.periodStart ?? new Date().toISOString(),
      periodEnd: input.periodEnd ?? defaultPeriodEnd("pro"),
      stripeCustomerId: input.stripeCustomerId ?? current.stripeCustomerId,
      stripeSubscriptionId:
        input.stripeSubscriptionId ?? current.stripeSubscriptionId,
      cancelAtPeriodEnd: false,
    };
    await this.store.saveEntitlement(next);
    return toSnapshot(next);
  }

  async markCancelAtPeriodEnd(input: {
    userId?: string | null;
    stripeCustomerId?: string | null;
    stripeSubscriptionId?: string | null;
    cancelAtPeriodEnd: boolean;
    periodEnd?: string | null;
  }): Promise<EntitlementSnapshot | null> {
    const current = await this.lookup(input);
    if (!current) {
      return null;
    }
    const next: EntitlementRecord = {
      ...current,
      cancelAtPeriodEnd: input.cancelAtPeriodEnd,
      periodEnd: input.periodEnd ?? current.periodEnd,
    };
    await this.store.saveEntitlement(next);
    return toSnapshot(next);
  }

  async cancelSubscription(input: {
    userId?: string | null;
    stripeCustomerId?: string | null;
    stripeSubscriptionId?: string | null;
  }): Promise<EntitlementSnapshot | null> {
    const current = await this.lookup(input);
    if (!current) {
      return null;
    }
    const next: EntitlementRecord = {
      ...current,
      plan: current.plan === "pro" ? "free" : current.plan,
      status: "canceled",
      allowanceMs: current.plan === "pro" ? current.consumedMs : current.allowanceMs,
      stripeSubscriptionId: null,
      cancelAtPeriodEnd: false,
      periodEnd: new Date().toISOString(),
    };
    if (remainingMs(next.allowanceMs, next.consumedMs) <= 0) {
      next.status = "exhausted";
    }
    await this.store.saveEntitlement(next);
    return toSnapshot(next);
  }

  async refund(input: {
    userId?: string | null;
    stripeCustomerId?: string | null;
    stripePaymentIntentId?: string | null;
    stripeCheckoutSessionId?: string | null;
  }): Promise<EntitlementSnapshot | null> {
    const current = await this.lookup(input);
    if (!current) {
      return null;
    }
    const next: EntitlementRecord = {
      ...current,
      status: "refunded",
      allowanceMs: current.consumedMs,
      stripeSubscriptionId:
        current.plan === "pro" ? null : current.stripeSubscriptionId,
      cancelAtPeriodEnd: false,
    };
    await this.store.saveEntitlement(next);
    return toSnapshot(next);
  }

  async rememberCheckout(input: {
    userId: string;
    checkoutSessionId: string;
    customerId?: string | null;
  }): Promise<void> {
    const current = await this.ensureTrial(input.userId);
    await this.store.saveEntitlement({
      ...current,
      stripeCheckoutSessionId: input.checkoutSessionId,
      stripeCustomerId: input.customerId ?? current.stripeCustomerId,
    });
  }

  private async ensureTrial(
    userId: string,
    displayName?: string,
  ): Promise<EntitlementRecord> {
    await this.store.ensureUser(userId, displayName);
    const existing = await this.store.getEntitlement(userId);
    if (existing) {
      return existing;
    }
    const created: EntitlementRecord = {
      userId,
      plan: "free",
      status: "active",
      allowanceMs: PLANS.free.allowanceMs,
      consumedMs: 0,
      audioMs: 0,
      periodStart: new Date().toISOString(),
      periodEnd: null,
      stripeCustomerId: null,
      stripeSubscriptionId: null,
      stripeCheckoutSessionId: null,
      stripePaymentIntentId: null,
      cancelAtPeriodEnd: false,
    };
    await this.store.saveEntitlement(created);
    return created;
  }

  private async ensureTestGrant(
    record: EntitlementRecord,
  ): Promise<EntitlementRecord> {
    if (!isBillingTestUser(record.userId)) {
      return record;
    }
    if (
      record.plan === "pro" &&
      record.status === "active" &&
      record.allowanceMs >= BILLING_TEST_ALLOWANCE_MS
    ) {
      return record;
    }
    const next: EntitlementRecord = {
      ...record,
      plan: "pro",
      status: "active",
      allowanceMs: BILLING_TEST_ALLOWANCE_MS,
      consumedMs: 0,
      periodStart: new Date().toISOString(),
      periodEnd: null,
      cancelAtPeriodEnd: false,
    };
    await this.store.saveEntitlement(next);
    return next;
  }

  private async refreshExpiry(
    record: EntitlementRecord,
  ): Promise<EntitlementRecord> {
    if (
      record.plan === "pro" &&
      record.periodEnd &&
      Date.parse(record.periodEnd) <= Date.now() &&
      record.cancelAtPeriodEnd
    ) {
      const expired = await this.cancelSubscription({ userId: record.userId });
      return (
        (await this.store.getEntitlement(record.userId)) ??
        recordFromSnapshot(record.userId, expired)
      );
    }
    return record;
  }

  private async lookup(input: {
    userId?: string | null;
    stripeCustomerId?: string | null;
    stripeSubscriptionId?: string | null;
    stripePaymentIntentId?: string | null;
    stripeCheckoutSessionId?: string | null;
  }): Promise<EntitlementRecord | null> {
    if (input.userId) {
      const byUser = await this.store.getEntitlement(input.userId);
      if (byUser) {
        return byUser;
      }
    }
    if (input.stripeSubscriptionId) {
      const bySub = await this.store.findBySubscriptionId(
        input.stripeSubscriptionId,
      );
      if (bySub) {
        return bySub;
      }
    }
    if (input.stripePaymentIntentId) {
      const byIntent = await this.store.findByPaymentIntentId(
        input.stripePaymentIntentId,
      );
      if (byIntent) {
        return byIntent;
      }
    }
    if (input.stripeCheckoutSessionId) {
      const byCheckout = await this.store.findByCheckoutSessionId(
        input.stripeCheckoutSessionId,
      );
      if (byCheckout) {
        return byCheckout;
      }
    }
    if (input.stripeCustomerId) {
      return this.store.findByCustomerId(input.stripeCustomerId);
    }
    return null;
  }
}

export function toSnapshot(record: EntitlementRecord): EntitlementSnapshot {
  const remaining = remainingMs(record.allowanceMs, record.consumedMs);
  return {
    plan: record.plan,
    planName: isBillingTestUser(record.userId) ? "Test" : PLANS[record.plan].name,
    status: remaining <= 0 && record.status === "active" ? "exhausted" : record.status,
    allowanceMs: record.allowanceMs,
    consumedMs: record.consumedMs,
    remainingMs: remaining,
    remainingMinutes: remainingMinutes(remaining),
    audioMs: record.audioMs,
    entitlementMs: record.consumedMs,
    periodStart: record.periodStart,
    periodEnd: record.periodEnd,
    cancelAtPeriodEnd: record.cancelAtPeriodEnd,
  };
}

function defaultPeriodEnd(plan: PlanId): string | null {
  if (plan !== "pro") {
    return null;
  }
  const end = new Date();
  end.setUTCMonth(end.getUTCMonth() + 1);
  return end.toISOString();
}

function recordFromSnapshot(
  userId: string,
  snapshot: EntitlementSnapshot | null,
): EntitlementRecord {
  return {
    userId,
    plan: snapshot?.plan ?? "free",
    status: snapshot?.status ?? "exhausted",
    allowanceMs: snapshot?.allowanceMs ?? 0,
    consumedMs: snapshot?.consumedMs ?? 0,
    audioMs: snapshot?.audioMs ?? 0,
    periodStart: snapshot?.periodStart ?? null,
    periodEnd: snapshot?.periodEnd ?? null,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
    stripeCheckoutSessionId: null,
    stripePaymentIntentId: null,
    cancelAtPeriodEnd: snapshot?.cancelAtPeriodEnd ?? false,
  };
}
