# Phase 2 live transcription

A desktop session now streams captured system audio to the local API and renders partial and final transcript lines in the overlay.

## Provider choice

Provider credentials stay on the API. The desktop client never receives the full `DEEPGRAM_API_KEY` or `OPENAI_API_KEY`.

You can enter a key from the overlay settings gear. The overlay sends the key to the local API, which stores it for the signed-in user on this machine and later returns only whether a key is set plus a masked hint. One user cannot read, overwrite, or delete another user's saved key. You can also set the environment variables below. Saved overlay keys take precedence over environment keys.

Selection order when the provider is `auto`:

1. **Deepgram** streaming (`DEEPGRAM_API_KEY`) — low-latency live STT with interim results.
2. **OpenAI** realtime transcription (`OPENAI_API_KEY`) — used when Deepgram is not configured.
3. **Windows speech recognition** — local development path on this Windows machine. It uses the installed Microsoft Speech Recognizer and transcribes the actual captured PCM. It is not a cloud service and does not invent placeholder sentences.

If none of those providers can start, the overlay shows a transcription error instead of fake text.

Raw audio is not stored. Application logs must not include transcript text or PCM.

## Run locally

1. Start PostgreSQL 16 and create `conversation_assistant` if needed.
2. Copy `.env.example` values into the shell or a local `.env` file.
3. Install and start the API:

```bash
bun install
bun run migrate
bun run dev:api
```

4. In a second terminal, start the overlay:

```bash
bun run dev:desktop
```

5. Optional: open the settings gear, choose Deepgram or OpenAI, paste the API key, and save. Clear key removes the saved secret.
6. Confirm permission, choose the output device, and press Start. The overlay meters audio and shows live transcript lines.

Development auth is `POST /v1/auth/dev`. The API accepts that sign-in only from a loopback caller, and it refuses to start without a unique `DEV_AUTH_SECRET`. Production Firebase Auth is still deferred.

## Realtime contract

- `POST /v1/sessions` creates a session.
- `POST /v1/sessions/:id/start|pause|resume|end` changes session state.
- `GET /v1/realtime?sessionId&lastAcknowledgedSequence` upgrades to a WebSocket. The client then sends `{ "type": "auth", "token": "..." }` as the first message. The token is not placed in the URL.
- The desktop sends `audio` frames and `ack` messages.
- The API emits ordered session events, including `transcript.partial` and `transcript.final`.
- After reconnect, the client resumes from the last acknowledged sequence. Interim events are not persisted.

History is saved only when the overlay switch is enabled. Discarded sessions keep no transcript rows.

Suggested replies are documented in [phase-3-replies.md](phase-3-replies.md).
