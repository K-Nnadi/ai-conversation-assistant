import { describe, expect, test } from "bun:test";
import { EntitlementError, EntitlementService } from "./entitlement-service";
import { MemoryEntitlementStore } from "./entitlement-store";
import { ALLOWANCE_EXHAUSTED_MESSAGE, PLANS } from "./plans";

describe("entitlement checks", () => {
  test("grants a 15-minute free trial and reports remaining allowance", async () => {
    const service = new EntitlementService(new MemoryEntitlementStore());
    const snapshot = await service.snapshot("user_1", "Dev");
    expect(snapshot.plan).toBe("free");
    expect(snapshot.allowanceMs).toBe(PLANS.free.allowanceMs);
    expect(snapshot.remainingMs).toBe(PLANS.free.allowanceMs);
    expect(snapshot.remainingMinutes).toBe(15);
    expect(snapshot.audioMs).toBe(0);
    expect(snapshot.entitlementMs).toBe(0);
  });

  test("meters audio milliseconds separately from entitlement minutes", async () => {
    const service = new EntitlementService(new MemoryEntitlementStore());
    const first = await service.consume("user_1", 90_000);
    expect(first.meteredAudioMs).toBe(90_000);
    expect(first.chargedEntitlementMs).toBe(90_000);
    expect(first.snapshot.audioMs).toBe(90_000);
    expect(first.snapshot.entitlementMs).toBe(90_000);
    expect(first.snapshot.remainingMs).toBe(PLANS.free.allowanceMs - 90_000);
    expect(first.exhausted).toBe(false);
  });

  test("blocks session start when the allowance is exhausted", async () => {
    const service = new EntitlementService(new MemoryEntitlementStore());
    await service.consume("user_1", PLANS.free.allowanceMs);
    await expect(service.assertCanStart("user_1")).rejects.toBeInstanceOf(
      EntitlementError,
    );
    await expect(service.assertCanStart("user_1")).rejects.toThrow(
      ALLOWANCE_EXHAUSTED_MESSAGE,
    );
  });

  test("charges only the remaining entitlement when a chunk exceeds it", async () => {
    const service = new EntitlementService(new MemoryEntitlementStore());
    await service.consume("user_1", PLANS.free.allowanceMs - 40);
    const last = await service.consume("user_1", 100);
    expect(last.meteredAudioMs).toBe(100);
    expect(last.chargedEntitlementMs).toBe(40);
    expect(last.snapshot.audioMs).toBe(PLANS.free.allowanceMs + 60);
    expect(last.snapshot.entitlementMs).toBe(PLANS.free.allowanceMs);
    expect(last.exhausted).toBe(true);
  });

  test("grants a session pass and a Pro allowance", async () => {
    const service = new EntitlementService(new MemoryEntitlementStore());
    await service.consume("user_1", 60_000);
    const pass = await service.grantPaidPlan({
      userId: "user_1",
      plan: "session_pass",
    });
    expect(pass.plan).toBe("session_pass");
    expect(pass.remainingMs).toBe(PLANS.session_pass.allowanceMs);

    const pro = await service.grantPaidPlan({
      userId: "user_1",
      plan: "pro",
      stripeSubscriptionId: "sub_123",
    });
    expect(pro.plan).toBe("pro");
    expect(pro.remainingMs).toBe(PLANS.pro.allowanceMs);
  });
});
