# Conversation Assistant

Real-time conversation companion. This repository currently contains the Phase 0–1 desktop capture path, the Phase 2 live transcription path, suggested replies, named session preparation, history review, and the Phase M1 mobile companion.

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

Copy the variables from [`.env.example`](.env.example). The API needs `DATABASE_URL` and a unique `DEV_AUTH_SECRET`. It refuses to start when that secret is missing or still the documented default, and it binds only to a loopback address. Development sign-in at `POST /v1/auth/dev` is accepted only from this machine. You can enter a Deepgram or OpenAI key in overlay Settings, or set `DEEPGRAM_API_KEY` / `OPENAI_API_KEY` in the environment. Saved overlay keys belong to the signed-in user. Without a paid key, the Windows API falls back to local Microsoft speech recognition.

```bash
bun run migrate
bun run dev:api
```

In a second terminal:

```bash
bun run dev:desktop
```

Close the overlay with the Close button, or stop `dev:desktop` with Ctrl+C. The window has no native title bar, so the process stays running until the overlay exits. On Windows, a leftover `conversation-assistant-desktop.exe` locks the debug binary and the next `bun run dev:desktop` fails with `Access is denied. (os error 5)`. Close the overlay, or end that process, then start again.

To inspect overlay errors in the Windows debug build, click the overlay and press F12 or Ctrl+Shift+I, or right-click and choose Inspect. Microsoft Edge DevTools opens in a separate window. Look in the Console tab for `[overlay]` messages, including websocket JSON parse failures and session event schema failures. Those logs include `sessionId` value and type, sequence, and `payload.type`. They omit tokens and raw audio.

Realtime sockets authenticate with the first websocket message. The auth token is not placed in the request URL. Overlay DevTools and API logs show tokens as `[encrypted]` by default. Set `NETWORK_DETAILS=raw` before starting the API and `bun run dev:desktop` to show raw tokens and URLs for local debugging. Restart those processes after changing the variable. Leave it unset or set `NETWORK_DETAILS=redacted` to keep the safe display.

The overlay never captures on launch. Confirm permission, choose an output device, then press Start. Start asks for the session name and session type. If the session is an interview or permitted live assistance, choose a role field and then a role. The list covers fields beyond software, and you can add your own field or role. Then it asks whether any material can assist this session. Drop a PDF, `.docx`, Markdown, or text file onto that Start prompt, use Upload file, reuse a saved source, or continue without materials. Up to 3 sources can be kept as defaults and are preselected the next time you start. Captured PCM is streamed to the API for transcription. Raw audio is retained only when **Keep a recording of this session** is enabled. Pause stops the uplink and freezes the transcript. Stop ends the session.

Use the Prepare button to open preparation. A session starts as a saved draft; preparation never starts audio capture. Set or leave blank the name, choose a mode, add a description, languages, PDF/Word/Markdown/text files, and reference URLs. Drop a PDF, `.docx`, Markdown, or text file onto the Attachments and URLs drop zone, or use Choose File. Uploaded files stay in your library after indexing, so a later session can reuse them without uploading again. Each source shows pending, processing, ready, or failed, with retry and remove. Indexing finishes as ready or failed; it does not stay on processing. Review the readiness checklist, then start capture from the live overlay. Use the History button to search saved sessions by name, transcript, or question; sort by date or duration; filter by mode and recording status; review transcripts, questions, answers, and source references; replay audio only when a recording exists; and rename, export, delete a recording, or delete the session.

After a detected question, the overlay shows a suggested reply. Tap **Reply** to ask for a suggestion from the latest transcript if auto-detect misses it. Generated replies need an OpenAI key in overlay settings or `OPENAI_API_KEY`. Without that key, the overlay shows an error instead of inventing an answer. Indexed knowledge is used as untrusted reference material. Keyword matches are preferred; if the question shares no keywords with the selected sources, the opening chunks of those sources are still provided so a CV can answer questions such as "Tell me about yourself."

See [docs/phase-2-transcription.md](docs/phase-2-transcription.md) for transcription providers and [docs/phase-3-replies.md](docs/phase-3-replies.md) for the reply path.

Billing uses a 15-minute free trial, a one-off session pass, and a Pro subscription. The overlay shows remaining allowance. Stripe secret keys and webhook secrets stay in environment variables on the API. If those keys are missing, checkout and webhook verification fail with a clear error instead of granting paid access. To test without Stripe, set `BILLING_TEST_USER_IDS=dev-user` on the API. See [docs/billing.md](docs/billing.md).

## Marketing site

The static marketing site lives in [`apps/marketing`](apps/marketing). It describes the desktop overlay, mobile companion, and billing catalog. It does not host checkout, signup, or a public download.

```bash
bun run --filter @conversation-assistant/marketing dev
```

Then open `http://127.0.0.1:4173`.

## Mobile companion

The Expo app in `apps/mobile` follows a desktop session. It does not use the phone microphone. If Firebase credentials are not configured, sign in with the development account and the same user ID as the overlay (`dev-user`). See [docs/phase-m1-mobile-companion.md](docs/phase-m1-mobile-companion.md).

```bash
bun run --filter @conversation-assistant/mobile start
```

## Compatibility spike

See [docs/compatibility.md](docs/compatibility.md), [docs/decisions.md](docs/decisions.md), and [docs/product-plan.md](docs/product-plan.md).
