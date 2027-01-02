# Billing and entitlements

The API owns commercial access. The desktop overlay can show remaining allowance and open Stripe Checkout, but it never holds Stripe secret keys.

## Plans

| Plan | Allowance |
|---|---|
| Free trial | 15 minutes |
| Single session pass | 120 minutes |
| Pro | 300 minutes per billing period |

Premium is not part of this release.

No user type receives a paid plan without payment. Every signed-in user, including the development account `dev-user`, starts on the 15-minute free trial. Session pass and Pro are granted only after Stripe confirms payment. Missing Stripe keys fail checkout; they do not unlock paid access.

For local testing without Stripe, set `BILLING_TEST_USER_IDS` to a comma-separated list such as `dev-user`. Those users receive a 100-hour Pro allowance and the overlay shows the plan as Test. Other users stay on the normal trial and paid plans.

## Environment

Set these on the API only:

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `STRIPE_PRICE_SESSION_PASS`
- `STRIPE_PRICE_PRO`
- `BILLING_TEST_USER_IDS` (optional, local testing only)

Optional return URLs: `STRIPE_SUCCESS_URL`, `STRIPE_CANCEL_URL`.

If a required Stripe value is missing, checkout or webhook verification returns a clear error. The API does not invent keys or mark a payment as successful.

## Endpoints

- `GET /v1/billing/plans` — trial, pass, and Pro catalog
- `GET /v1/billing/entitlement` — remaining allowance for the signed-in user
- `POST /v1/billing/checkout` — `{ "plan": "session_pass" | "pro" }`
- `POST /v1/billing/portal` — Stripe customer portal when a customer ID exists
- `POST /v1/billing/webhook` — Stripe webhook receiver

Session start and resume require remaining allowance. Audio ingest meters captured milliseconds and charges entitlement milliseconds separately. When the allowance reaches zero, capture stops with `allowance_exhausted`. The desktop overlay then shows a blocking modal: it cannot be dismissed by clicking outside, and listening, replies, and starting another session stay blocked until the allowance is restored. The modal reuses the billing catalog and `POST /v1/billing/checkout` so the user can buy a session pass or subscribe to Pro.

## Webhooks

Handled events include `checkout.session.completed`, `invoice.paid`, `customer.subscription.updated`, `customer.subscription.deleted`, and `charge.refunded`. Each Stripe event ID is stored in `billing_events` and applied once.
