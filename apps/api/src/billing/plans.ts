export const PLAN_IDS = ["free", "session_pass", "pro"] as const;
export type PlanId = (typeof PLAN_IDS)[number];

export const PAID_PLAN_IDS = ["session_pass", "pro"] as const;
export type PaidPlanId = (typeof PAID_PLAN_IDS)[number];

export type EntitlementStatus =
  | "active"
  | "canceled"
  | "refunded"
  | "exhausted";

export interface PlanDefinition {
  id: PlanId;
  name: string;
  allowanceMs: number;
  priceGbp: number;
  billing: "none" | "one_off" | "monthly";
}

export const PLANS: Record<PlanId, PlanDefinition> = {
  free: {
    id: "free",
    name: "Free trial",
    allowanceMs: 15 * 60 * 1000,
    priceGbp: 0,
    billing: "none",
  },
  session_pass: {
    id: "session_pass",
    name: "Single session pass",
    allowanceMs: 120 * 60 * 1000,
    priceGbp: 7.99,
    billing: "one_off",
  },
  pro: {
    id: "pro",
    name: "Pro",
    allowanceMs: 300 * 60 * 1000,
    priceGbp: 19.99,
    billing: "monthly",
  },
};

export const ALLOWANCE_EXHAUSTED_MESSAGE =
  "No remaining assistance allowance. Buy a session pass or subscribe to Pro.";

export function isPaidPlanId(value: string): value is PaidPlanId {
  return (PAID_PLAN_IDS as readonly string[]).includes(value);
}

export function entitlementMsFromAudioMs(audioMs: number): number {
  return Math.max(0, Math.round(audioMs));
}

export function remainingMs(allowanceMs: number, consumedMs: number): number {
  return Math.max(0, allowanceMs - consumedMs);
}

export function remainingMinutes(ms: number): number {
  return Math.round((ms / 60000) * 10) / 10;
}
