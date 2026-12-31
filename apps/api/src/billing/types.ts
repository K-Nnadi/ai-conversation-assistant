import type { EntitlementStatus, PlanId } from "./plans";

export interface EntitlementRecord {
  userId: string;
  plan: PlanId;
  status: EntitlementStatus;
  allowanceMs: number;
  consumedMs: number;
  audioMs: number;
  periodStart: string | null;
  periodEnd: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  stripeCheckoutSessionId: string | null;
  stripePaymentIntentId: string | null;
  cancelAtPeriodEnd: boolean;
}

export interface EntitlementSnapshot {
  plan: PlanId;
  planName: string;
  status: EntitlementStatus;
  allowanceMs: number;
  consumedMs: number;
  remainingMs: number;
  remainingMinutes: number;
  audioMs: number;
  entitlementMs: number;
  periodStart: string | null;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
}

export interface ConsumeResult {
  snapshot: EntitlementSnapshot;
  chargedEntitlementMs: number;
  meteredAudioMs: number;
  exhausted: boolean;
}

export type BillingEventStatus = "received" | "processed" | "ignored" | "failed";

export interface BillingEventRecord {
  id: string;
  type: string;
  status: BillingEventStatus;
  payload: Record<string, unknown>;
}

export interface StripeCheckoutInput {
  userId: string;
  plan: "session_pass" | "pro";
  successUrl: string;
  cancelUrl: string;
}

export interface StripeCheckoutResult {
  id: string;
  url: string;
}

export interface StripePortalResult {
  url: string;
}

export interface StripeGateway {
  createCheckoutSession(input: StripeCheckoutInput): Promise<StripeCheckoutResult>;
  createPortalSession(customerId: string, returnUrl: string): Promise<StripePortalResult>;
  constructEvent(rawBody: string, signature: string | undefined): unknown;
}

export interface StripeEventLike {
  id: string;
  type: string;
  data: {
    object: Record<string, unknown>;
  };
}
