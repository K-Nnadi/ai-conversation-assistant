export const BILLING_TEST_ALLOWANCE_MS = 100 * 60 * 60 * 1000;

export function billingTestUserIds(
  env: NodeJS.ProcessEnv = process.env,
): Set<string> {
  return new Set(
    (env.BILLING_TEST_USER_IDS ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  );
}

export function isBillingTestUser(
  userId: string,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return billingTestUserIds(env).has(userId);
}
