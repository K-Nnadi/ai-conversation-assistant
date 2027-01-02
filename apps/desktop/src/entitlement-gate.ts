export const ALLOWANCE_EXHAUSTED_CODE = "allowance_exhausted";
export const ALLOWANCE_EXHAUSTED_MESSAGE =
  "No remaining assistance allowance. Buy a session pass or subscribe to Pro.";

export interface EntitlementAllowance {
  remainingMs: number;
}

export interface BillingPlan {
  id: "free" | "session_pass" | "pro";
  name: string;
  allowanceMs: number;
  priceGbp: number;
  billing: "none" | "one_off" | "monthly";
}

export function isEntitlementExhausted(
  snapshot: EntitlementAllowance | null | undefined,
): boolean {
  return Boolean(snapshot && snapshot.remainingMs <= 0);
}

export function isAllowanceExhaustedSignal(
  codeOrMessage: string | null | undefined,
): boolean {
  if (!codeOrMessage) {
    return false;
  }
  return (
    codeOrMessage === ALLOWANCE_EXHAUSTED_CODE ||
    codeOrMessage.includes("No remaining assistance allowance")
  );
}

export function paidPlansFromCatalog(plans: BillingPlan[]): BillingPlan[] {
  return plans.filter(
    (plan) => plan.id === "session_pass" || plan.id === "pro",
  );
}

export function formatPlanPrice(plan: BillingPlan): string {
  if (plan.billing === "monthly") {
    return `£${plan.priceGbp.toFixed(2)}/month`;
  }
  if (plan.billing === "one_off") {
    return `£${plan.priceGbp.toFixed(2)}`;
  }
  return "Free";
}

export function formatPlanAllowance(plan: BillingPlan): string {
  const minutes = Math.round(plan.allowanceMs / 60_000);
  return `${minutes} minutes`;
}
