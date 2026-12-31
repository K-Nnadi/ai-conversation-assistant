# Conversation Assistant

Real-time conversation companion. This repository currently contains the Phase 0–1 desktop capture path, the Phase 2 live transcription path, and suggested replies.

## Prerequisites

- [Bun](https://bun.sh) 1.2+
- PostgreSQL 16
- Windows: Rust MSVC toolchain, Microsoft C++ Build Tools, and WebView2

## Setup

```bash
bun install
bun test
bun run typecheck
```

## API and overlay

Copy the variables from [`.env.example`](.env.example). The API needs `DATABASE_URL`. You can enter a Deepgram or OpenAI key in the overlay settings gear, or set `DEEPGRAM_API_KEY` / `OPENAI_API_KEY` in the environment. Without a paid key, the Windows API falls back to local Microsoft speech recognition.

```bash
bun run migrate
bun run dev:api
```

In a second terminal:

```bash
bun run dev:desktop
```

The overlay never captures on launch. Confirm permission, choose an output device, then press Start. Captured PCM is streamed to the API for transcription and is not written to disk. Pause stops the uplink and freezes the transcript. Stop ends the session.

After a detected question, the overlay shows a suggested reply. Tap **Reply** to ask for a suggestion from the latest transcript if auto-detect misses it. Generated replies need an OpenAI key in overlay settings or `OPENAI_API_KEY`. Without that key, the overlay shows an error instead of inventing an answer. Answers stay general talking points unless you later add a knowledge base.

See [docs/phase-2-transcription.md](docs/phase-2-transcription.md) for transcription providers and [docs/phase-3-replies.md](docs/phase-3-replies.md) for the reply path.

Billing uses a 15-minute free trial, a one-off session pass, and a Pro subscription. The overlay shows remaining allowance. Stripe secret keys and webhook secrets stay in environment variables on the API. If those keys are missing, checkout and webhook verification fail with a clear error instead of granting paid access. See [docs/billing.md](docs/billing.md).

## Compatibility spike

See [docs/compatibility.md](docs/compatibility.md), [docs/decisions.md](docs/decisions.md), and [docs/product-plan.md](docs/product-plan.md).
