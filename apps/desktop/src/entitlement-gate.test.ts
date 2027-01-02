import { describe, expect, test } from "bun:test";
import {
  formatPlanAllowance,
  formatPlanPrice,
  isAllowanceExhaustedSignal,
  isEntitlementExhausted,
  paidPlansFromCatalog,
  type BillingPlan,
} from "./entitlement-gate";

const catalog: BillingPlan[] = [
  {
    id: "free",
    name: "Free trial",
    allowanceMs: 15 * 60 * 1000,
    priceGbp: 0,
    billing: "none",
  },
  {
    id: "session_pass",
    name: "Single session pass",
    allowanceMs: 120 * 60 * 1000,
    priceGbp: 7.99,
    billing: "one_off",
  },
  {
    id: "pro",
    name: "Pro",
    allowanceMs: 300 * 60 * 1000,
    priceGbp: 19.99,
    billing: "monthly",
  },
];

describe("entitlement gate", () => {
  test("treats a zero remaining allowance as exhausted", () => {
    expect(isEntitlementExhausted(null)).toBe(false);
    expect(isEntitlementExhausted({ remainingMs: 1 })).toBe(false);
    expect(isEntitlementExhausted({ remainingMs: 0 })).toBe(true);
  });

  test("recognizes the API allowance exhausted code and message", () => {
    expect(isAllowanceExhaustedSignal("allowance_exhausted")).toBe(true);
    expect(
      isAllowanceExhaustedSignal(
        "No remaining assistance allowance. Buy a session pass or subscribe to Pro.",
      ),
    ).toBe(true);
    expect(isAllowanceExhaustedSignal("transcription_unavailable")).toBe(false);
  });

  test("reuses the paid catalog for buying more time", () => {
    const paid = paidPlansFromCatalog(catalog);
    expect(paid.map((plan) => plan.id)).toEqual(["session_pass", "pro"]);
    expect(formatPlanPrice(paid[0]!)).toBe("£7.99");
    expect(formatPlanPrice(paid[1]!)).toBe("£19.99/month");
    expect(formatPlanAllowance(paid[0]!)).toBe("120 minutes");
  });
});
