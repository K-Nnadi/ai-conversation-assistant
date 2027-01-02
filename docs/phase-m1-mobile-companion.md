# Phase M1 — Mobile companion

The Expo app in `apps/mobile` is a desktop companion. The phone signs in, finds the signed-in user's active sessions, and follows the authenticated WebSocket. It does not use the microphone, does not send audio, and does not hold provider API keys.

## Sign-in

Firebase Auth is used only when Firebase credentials exist. This repository currently has no Firebase secrets. The mobile app therefore uses the existing development sign-in at `POST /v1/auth/dev` and says so on the sign-in screen.

Use the same development user ID as the desktop overlay (`dev-user`) so both clients see the same sessions.

## Companion flow

1. Start or prepare a session on the desktop.
2. Sign in on the phone.
3. Open the active session from the companion home screen.
4. The phone subscribes to `/v1/realtime` with the session ID and last acknowledged sequence, then sends the auth token as the first websocket message.
5. Live question, answer, transcript, and translation appear when those events exist.
6. If the socket drops, the app reconnects and catches up from the cursor without duplicating answers.

`GET /v1/sessions?lifecycle=live` returns only the signed-in user's capturing or paused sessions.

## Out of scope for this pass

Standalone microphone capture, background recording, and store submission are not included. Desktop capture, preparation, history, and billing stay on their existing paths.

## Run

```bash
bun run dev:api
bun run --filter @conversation-assistant/mobile start
```

The API is local-only: it binds to loopback and accepts development sign-in only from this machine. Keep `EXPO_PUBLIC_API_URL` on `http://127.0.0.1:3001` for an emulator or simulator on the same machine. A physical phone on the LAN is outside this local-only setup.
