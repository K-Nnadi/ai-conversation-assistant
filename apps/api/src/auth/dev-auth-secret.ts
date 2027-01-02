export const DEFAULT_DEV_AUTH_SECRET = "dev-only-conversation-assistant";

export function isUnsafeDevAuthSecret(secret: string | undefined): boolean {
  const value = secret?.trim() ?? "";
  return value.length === 0 || value === DEFAULT_DEV_AUTH_SECRET;
}

export function assertSafeDevAuthSecret(secret: string | undefined): string {
  const value = secret?.trim() ?? "";
  if (isUnsafeDevAuthSecret(value)) {
    throw new Error(
      "DEV_AUTH_SECRET is missing or still the documented default. Set a unique local secret before starting the API.",
    );
  }
  return value;
}
