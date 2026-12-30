# Compatibility spike

Results from the Phase 0 spike on Windows Server 2022 with Bun 1.5.0.

| Check | Intent | Result |
|---|---|---|
| Bun workspaces | Install, scripts, and tests | Pass. `bun install`, `bun test` (11 tests), and `bun run typecheck` succeeded. |
| NestJS + Fastify on Bun | Boot `GET /health` | Pass. `GET http://127.0.0.1:3001/health` returned `{"status":"ok","service":"conversation-assistant-api","phase":"compatibility-spike"}`. |
| TypeORM + PostgreSQL | Connect and `select 1` | Pass. PostgreSQL 16 accepted `DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/conversation_assistant` and TypeORM returned `ok: 1`. |
| Expo stub | Typecheck the mobile companion stub | Pass. `@conversation-assistant/mobile` typecheck succeeded. |
| Tauri 2 on Windows | Compile the desktop crate | Pass. `cargo test` compiled the Tauri crate and 6 Rust unit tests passed. `tauri dev` launched the overlay. |
| Node isolation | Keep any Node-only tool out of the default Bun path | Pass for this slice. NestJS, TypeORM, Vite, and Expo typecheck ran under Bun. No Node fallback was required. |

## How to rerun

```bash
bun install
bun test
bun run typecheck
bun run spike:api
bun run spike:api:db
bun run --filter @conversation-assistant/mobile typecheck
bun run --filter @conversation-assistant/desktop build
cd apps/desktop/src-tauri && cargo test
```

PostgreSQL is expected at `DATABASE_URL`, defaulting to `postgres://postgres:postgres@127.0.0.1:5432/conversation_assistant`.
