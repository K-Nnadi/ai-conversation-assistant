# Technical decisions

Working name: `conversation-assistant`. The product brand is still undecided.

## Confirmed for Phase 0–1

- **Monorepo:** Bun workspaces. Rust/Cargo stays independent of Bun.
- **Desktop:** Tauri 2, Rust native boundary, React + TypeScript + Mantine + Vite UI.
- **Capture:** First-party Windows WASAPI shared-mode loopback through `cpal`. Opening an input stream on a render device enables `AUDCLNT_STREAMFLAGS_LOOPBACK`.
- **Windows first:** macOS capture is deferred until the Windows pipeline is reliable.
- **Audio stays local in this slice:** The overlay meters capture only. There is no backend stream and raw PCM is not written to disk.
- **Explicit session start:** Capture never begins on launch. The user must confirm permission and press Start.
- **No Redis:** Distributed coordination is deferred until a single realtime instance is insufficient.
- **Secrets:** Provider keys and entitlements stay off the desktop client.

## Deferred

Transcription models, translation providers, retrieval strategy, session retention defaults, device pairing, billing, and brand/domain choices remain open.
