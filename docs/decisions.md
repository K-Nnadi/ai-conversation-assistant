# Technical decisions

Working name: `conversation-assistant`. The product brand is still undecided.

## Confirmed for Phase 0–1

- **Monorepo:** Bun workspaces. Rust/Cargo stays independent of Bun.
- **Desktop:** Tauri 2, Rust native boundary, React + TypeScript + Mantine + Vite UI.
- **Capture:** First-party Windows WASAPI shared-mode loopback through `cpal`. Opening an input stream on a render device enables `AUDCLNT_STREAMFLAGS_LOOPBACK`.
- **Windows first:** macOS capture is deferred until the Windows pipeline is reliable.
- **Audio stays local in this slice:** The overlay meters capture only. There is no backend stream and raw PCM is not written to disk.

## Confirmed for Phase 2

- **Development auth:** Local HMAC tokens from `POST /v1/auth/dev`. The API stays local-only: loopback bind, loopback sign-in, and a required unique `DEV_AUTH_SECRET`. Firebase remains deferred.
- **Realtime:** Authenticated WebSocket at `/v1/realtime` for PCM uplink and ordered session events, with resume from the last acknowledged sequence. The auth token is sent as the first websocket message, not as a query parameter.
- **Transcription providers:** Deepgram when a Deepgram key is available, otherwise OpenAI when an OpenAI key is available, otherwise Windows speech recognition on Windows. Keys may come from overlay settings or environment variables and stay on the API.
- **History:** Durable transcript events and segments are stored only when the session history preference is `save`. Raw audio is never retained.
- **Usage:** Audio milliseconds and transcription units are metered per session.
- **Explicit session start:** Capture never begins on launch. The user must confirm permission and press Start.
- **No Redis:** Distributed coordination is deferred until a single realtime instance is insufficient.
- **Secrets:** Provider keys and entitlements stay off the desktop client. Overlay settings send a key to the local API; the client never stores the raw key.

## Confirmed for billing

- **Plans:** Free 15-minute trial, £7.99 session pass (120 minutes), and £19.99/month Pro (300 minutes). Premium stays deferred.
- **Entitlements:** Remaining allowance is enforced on the API at session start, resume, and audio ingest.
- **Metering:** Audio milliseconds are stored separately from entitlement milliseconds charged against the allowance.
- **Stripe:** Checkout sessions and subscription lifecycle run on the API. Secret keys and price IDs come from environment variables. Missing keys fail closed.
- **Webhooks:** Payment, refund, and cancellation events are processed idempotently by Stripe event ID.

## Confirmed for Phase M1

- **Mobile companion first:** The Expo app follows a desktop session over the authenticated WebSocket. It does not capture microphone audio.
- **Development auth until Firebase exists:** If Firebase credentials are missing, mobile sign-in uses `POST /v1/auth/dev` and the UI says so.
- **Active-session discovery:** `GET /v1/sessions?lifecycle=live` returns only the signed-in user's capturing or paused sessions.
- **No provider keys on the phone:** Transcription, answers, and translation stay on the API.

## Confirmed for persistence

- **BaseDbEntity:** Every persisted table uses the iWatchFootball base shape: numeric incremental `id`, `createdAt`, `updatedAt`, `deletedAt`, and `metadata`.
- **External identifiers:** Login subjects and Stripe event IDs stay unique lookup columns. They are also stored under `metadata.providers`.
- **Soft delete:** Deletes set `deletedAt` rather than removing the row.

## Deferred

Transcription models, translation providers, retrieval strategy, session retention defaults, device pairing, Premium, RevenueCat, standalone mobile microphone capture, and brand/domain choices remain open.
