# Conversation Assistant

Real-time conversation companion. This repository currently contains the Phase 0–1 desktop capture path and the Phase 2 live transcription path.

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

See [docs/phase-2-transcription.md](docs/phase-2-transcription.md) for provider selection, env vars, and the realtime contract.

## Compatibility spike

See [docs/compatibility.md](docs/compatibility.md), [docs/decisions.md](docs/decisions.md), and [docs/product-plan.md](docs/product-plan.md).
