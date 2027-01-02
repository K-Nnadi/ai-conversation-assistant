const API_URL = import.meta.env.VITE_API_URL ?? "http://127.0.0.1:3001";

export interface EntitlementSnapshot {
  plan: "free" | "session_pass" | "pro";
  planName: string;
  status: string;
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

async function login(): Promise<string> {
  const response = await fetch(`${API_URL}/v1/auth/dev`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ displayName: "Desktop overlay" }),
  });
  if (!response.ok) {
    throw new Error("Unable to sign in to the local API");
  }
  const body = (await response.json()) as { token: string };
  return body.token;
}

async function authorized<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await login();
  const response = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) {
    throw new Error(await readError(response));
  }
  return (await response.json()) as T;
}

async function readError(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const parsed = JSON.parse(text) as { message?: string | string[] };
    if (typeof parsed.message === "string") {
      return parsed.message;
    }
    if (Array.isArray(parsed.message)) {
      return parsed.message.join(" ");
    }
  } catch {
    // Fall through to the raw body.
  }
  return text || `API request failed: ${response.status}`;
}

export interface BillingPlan {
  id: "free" | "session_pass" | "pro";
  name: string;
  allowanceMs: number;
  priceGbp: number;
  billing: "none" | "one_off" | "monthly";
}

export async function getEntitlement(): Promise<EntitlementSnapshot> {
  return authorized<EntitlementSnapshot>("/v1/billing/entitlement");
}

export async function getPlans(): Promise<BillingPlan[]> {
  const body = await authorized<{ plans: BillingPlan[] }>("/v1/billing/plans");
  return body.plans;
}

export async function startCheckout(
  plan: "session_pass" | "pro",
): Promise<{ url: string }> {
  return authorized<{ url: string }>("/v1/billing/checkout", {
    method: "POST",
    body: JSON.stringify({ plan }),
  });
}
