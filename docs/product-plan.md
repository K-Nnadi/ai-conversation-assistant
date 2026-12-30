# AI Conversation Assistant — Product & Technical Plan

**Status:** Initial product specification and engineering roadmap  
**Last updated:** 30 December 2026  
**Working name:** Undecided (repository placeholder: `conversation-assistant`)

> Build a real-time AI conversation companion that listens to an authorised conversation, understands questions, retrieves relevant knowledge, and presents concise answers, talking points, or translations on desktop and mobile.

---

## 1. Product vision

The initial idea was a transparent browser overlay that could listen to audio from an online interview and suggest answers. The concept has expanded into a cross-platform product for real-time conversational support, without being tied to any browser or meeting provider.

### Use cases

- Job interview preparation, mock interviews, and live assistance where permitted.
- Technical project discussions and Q&A sessions.
- Product demonstrations and technical presentations.
- Meetings that benefit from quick retrieval of relevant documentation.
- Multilingual conversations, translation, and language assistance.
- Reviewing completed conversations, identifying unanswered questions, and improving future responses.

### Product principles

1. **Platform agnostic:** Work with Teams, Google Meet, Zoom, browsers, and other applications when the operating system permits audio capture.
2. **Low latency:** Show useful talking points quickly enough to support a conversation.
3. **Personalised:** Ground answers in the user's CV, project knowledge, documents, notes, and conversation history when provided.
4. **Transparent and consent-based:** Capture only when the user explicitly starts a session, with visible capture status and appropriate participant permission.
5. **Cross-device:** The desktop client captures audio; the phone can act as a live companion.
6. **Privacy by design:** Collect only what is required; raw audio is not retained by default.
7. **Extensible:** Support multiple AI providers and use cases without rewriting the native clients.

### Not goals for the MVP

- Replacing video conferencing platforms or joining calls as a bot.
- Supporting every desktop and mobile OS at launch.
- Circumventing screen-sharing, recording, or assessment restrictions.
- Fabricating personal experience or providing undisclosed assistance in assessments that prohibit it.
- Always listening when a session is not explicitly active.
- Building a dedicated translation app or providing certified interpretation.

---

## 2. Product experience

### Desktop application

The desktop client is the primary capture application.

- Transparent, always-on-top, draggable, resizable overlay.
- Adjustable opacity; light and dark themes.
- Explicit start, pause, resume, and end-session controls.
- Select the audio source or output endpoint when supported.
- Capture system output audio, including audio sent to headphones.
- Optional microphone capture with separate consent and controls, for mock interviews or bilateral transcripts.
- Live transcript with interim and final segments.
- Automatically detect questions; allow manual selection or typed questions.
- Generate streaming suggested answers, short talking points, or follow-up questions.
- Select relevant user knowledge for a session.
- Browse original transcript, translated transcript, and suggested answers.
- Connect a mobile companion via an authenticated session.

The overlay is a normal user-facing window, not a mechanism for evading screen sharing or meeting rules.

### Mobile companion (iOS and Android)

The mobile application is a second display and preparation tool, not the primary audio-capture service.

- Sign in and pair with an active desktop session.
- Receive live questions, translations, and suggested answers.
- View the original transcript and current session status.
- Start mock interviews and practise with the phone microphone where permitted.
- Manage knowledge, settings, devices, and session history.
- Receive an approved session notification when supported.

The companion may be backgrounded like any other mobile application. Continuous WebSocket delivery while suspended is **not guaranteed**; on foregrounding, reconnect and fetch missed session events. Use OS-compliant notifications for appropriate updates, without placing sensitive conversation text on lock screens by default.

**Do not rely on capturing audio from Teams, Meet, or other mobile calling apps.** Android playback capture excludes voice communication usage and depends on the source app's capture policy. iOS capture and background execution are also permission- and OS-dependent. Desktop capture followed by authenticated delivery to the companion is the reliable initial architecture.

### Example live session

1. The user chooses a session mode: interview practice, technical Q&A, meeting, or translation.
2. The user chooses knowledge sources, audio endpoint, languages, and whether history should be saved.
3. The desktop begins an explicitly authorised capture session.
4. Speech is transcribed; the latest question is identified.
5. Relevant knowledge is retrieved and an answer streams into the overlay.
6. Any connected companion receives the same event stream.
7. The user ends the session and chooses whether to keep or delete its transcript and generated materials.

---

## 3. Multilingual transcription & translation

Translation should be a first-class capability, with its own provider boundary rather than an afterthought.

### User settings

| Setting | Behaviour |
|---|---|
| Source language | Automatic detection or explicit selection |
| Transcript language | Preserve the spoken/original language |
| Reading language | Preferred translated transcript language |
| Answer language | Generate answers in the preferred language, or the language of the question |
| Translation mode | Off, questions only, or full transcript |
| Display mode | Original, translated, or bilingual |

### Example

An English-speaking colleague asks a project question in Spanish.

- **Original:** "¿Cómo evitamos que dos trabajadores procesen el mismo trabajo?"
- **Translation:** "How do we prevent two workers from processing the same job?"
- **Suggested response:** Discuss idempotency keys, unique constraints, transactional claims, and retries.
- If selected, generate the suggested talking points in Spanish instead of English.

### Technical considerations

- Preserve the original transcription and language metadata separately from its translation.
- Produce low-latency translations for stable transcript segments; avoid translating each unstable partial word.
- Detect language changes, but allow a user override when automatic identification is inaccurate.
- Translate the question and relevant conversational context before answering when needed.
- Prefer grounding against the user's original knowledge documents; do not repeatedly translate and retranslate them.
- Keep product names, identifiers, code, commands, acronyms, and specialist vocabulary intact where appropriate.
- Distinguish translations from generated responses. Do not silently present an uncertain translation as an exact quote.
- Stream answers independently of the translation pipeline where possible.
- Track transcription, translation, and answer-generation usage separately for cost control.
- Start with English and a small set of additional tested languages; expand once accuracy and latency are measured.

### Translation use cases beyond interview assistance

- Reading a question in a preferred language before responding.
- Preparing a response in the questioner's language.
- Following a multilingual project discussion.
- Reviewing a bilingual transcript after a meeting.

Provider options include a speech-to-text model plus text translation, or a dedicated streaming translation model. A dedicated live model can be evaluated against the cheaper text pipeline for latency, language coverage, terminology, and cost. No additional provider is committed yet.

---

## 4. Confirmed technical stack

| Layer | Technology | Purpose |
|---|---|---|
| Monorepo | Bun workspaces | Dependency management and shared packages |
| Backend runtime | Bun | Runtime for the TypeScript API, subject to compatibility tests |
| Desktop | Tauri 2 + Rust | Native window management, system integration, audio capture |
| Desktop UI | React + TypeScript + Mantine + Vite | Overlay, dashboard, settings |
| Mobile | Expo + React Native | Native companion and preparation experience |
| API | NestJS + Fastify | Authentication, sessions, AI orchestration, billing, knowledge |
| Database | PostgreSQL + TypeORM | Cloud persistence and multi-device data |
| Local database | SQLite | Offline settings/cache, queued local changes where appropriate |
| Realtime | WebSockets | Audio ingress and session event distribution |
| Authentication | Firebase Auth (initial preference) | Shared user identity |
| AI | OpenAI API (initial provider) | Transcription, translation, question detection, answer generation |
| API contracts | Swagger/OpenAPI + Orval | Typed HTTP clients |
| Billing | Stripe; RevenueCat evaluation | Web/desktop subscriptions and mobile purchase lifecycle |
| Infrastructure | GCP Cloud Run + Cloud SQL | Managed deployment and database |
| Infrastructure as code | Terraform | Repeatable environments |
| Redis | Deferred | Add only when distributed coordination requires it |

### Why Rust + Tauri?

Rust provides a path to native audio capture, window management, and OS-specific integration while keeping React and TypeScript for UI and application logic. Windows-first development also gives the project a practical systems-programming learning component.

Tauri supports mobile targets, but **Expo + React Native is the selected approach for the separate mobile companion**. Sharing types, HTTP clients, and business logic is more valuable here than forcing identical desktop/mobile interfaces.

### Bun considerations

Use Bun for workspace installation, scripts, development, tests where compatible, and the API runtime. Verify NestJS/Fastify, TypeORM, PostgreSQL driver, WebSocket, OpenAPI tooling, and Expo workflows in a small compatibility spike. Isolate any tooling that genuinely requires Node.js rather than forcing incompatibilities. Keep Rust/Cargo tooling independent.

---

## 5. Proposed monorepo

```text
conversation-assistant/
├── apps/
│   ├── desktop/
│   │   ├── src/                     # React + Mantine
│   │   └── src-tauri/               # Rust: native capture and desktop APIs
│   ├── mobile/                      # Expo + React Native companion
│   └── api/                         # NestJS + Fastify
├── packages/
│   ├── shared/                      # Types, schemas, validation, business rules
│   ├── api-client/                  # Generated typed HTTP client
│   ├── realtime-protocol/           # Shared event schemas/client helpers
│   ├── ai/                          # AI interfaces, prompts, provider adapters
│   └── config/                      # Shared TypeScript/configuration conventions
├── infrastructure/
│   └── terraform/
├── docs/
├── package.json
└── bun.lock
```

Keep the desktop Rust boundary narrow: audio capture, device selection, native window controls, local OS permissions, and other operating-system integration. Keep provider credentials and commercial entitlement logic server-side.

---

## 6. System architecture

```mermaid
flowchart LR
    Meeting["Teams / Meet / Zoom / other audio"] --> Capture["Desktop: native Rust audio capture"]
    Capture --> WS["Authenticated audio WebSocket"]
    WS --> API["NestJS session orchestration"]
    API --> STT["Speech-to-text"]
    STT --> Detect["Question detection"]
    STT --> Translate["Translation"]
    Detect --> Retrieve["Knowledge retrieval"]
    Retrieve --> Answer["AI answer generation"]
    Translate --> Events["Session event stream"]
    Answer --> Events
    STT --> Events
    Events --> Desktop["Desktop overlay"]
    Events --> Mobile["Mobile companion"]
    API --> DB[("PostgreSQL")]
```

### Realtime flow

1. Desktop creates a session via HTTPS and obtains an authorised realtime connection.
2. Native capture produces small timestamped audio frames from the selected Windows output stream.
3. Audio is streamed securely to the backend and forwarded to the selected transcription provider.
4. Interim transcript events update the UI; stable transcript segments feed question detection and translation.
5. The AI engine retrieves relevant knowledge and generates short, grounded answers.
6. The backend publishes ordered, session-scoped events to authenticated clients.
7. Clients resume from the last acknowledged sequence after reconnecting; missed persistent events can be fetched by cursor.
8. Usage is metered per session, with server-side entitlements and limits.

### Native audio capture

- Start with Windows WASAPI loopback in shared mode.
- Investigate per-application audio capture or explicit source selection; avoid accidentally collecting unrelated audio.
- Handle output-device changes, headphone connection changes, silence, resampling, and disconnects.
- Use bounded queues and monitor capture-to-transcription latency.
- Stop capture immediately upon session end or permission removal.
- Evaluate macOS-native audio capture after the Windows pipeline is reliable.
- Evaluate local transcription later only if it improves privacy, operating cost, or resilience enough to justify the added complexity.

### Scaling up

The MVP can use one realtime processing instance with database-backed session ownership. WebSocket clients should use reconnect/backoff and resumable event IDs. When traffic grows, explicitly solve multi-instance audio/session routing, fan-out, recovery, and Cloud Run connection lifetime.

Redis is one possible future mechanism for distributed coordination and pub/sub. Do not introduce it until the initial architecture has demonstrable cross-instance requirements.

---

## 7. AI functionality and knowledge retrieval

### Processing stages

- **Transcription:** Voice activity detection, stable transcript timing, optional microphone/system-output distinction.
- **Question detection:** Recognise direct and indirect questions without treating every sentence as a request; support manual trigger.
- **Translation:** Original/translated text and language metadata.
- **Knowledge retrieval:** Find relevant passages from opted-in CVs, project details, notes, job descriptions, and other user-selected documents.
- **Answer generation:** Concise answer first, followed by supporting points when useful.
- **Post-session analysis:** Summary, relevant questions, gaps, follow-up actions, and coaching feedback.

### Answer modes

| Mode | Output |
|---|---|
| Interview practice | Honest, experience-grounded talking points; STAR structure when appropriate |
| Technical Q&A | Definition, trade-offs, and practical examples |
| Project Q&A | Grounded facts, implementation details, limitations, and source references |
| Meeting assistant | Short answers, follow-ups, and a list of questions needing research |
| Translation | Original text, translation, and optional suggested response |

Generated answers should clearly distinguish known user facts, retrieved evidence, and general suggestions. If the knowledge base does not contain the required information, acknowledge the gap rather than inventing details.

### Provider interfaces (illustrative)

- `TranscriptionProvider`: stream audio and emit transcript segments.
- `TranslationProvider`: translate text or stream translated segments.
- `QuestionDetector`: identify questions and confidence.
- `KnowledgeRetriever`: retrieve relevant user-authorised sources.
- `AnswerProvider`: stream concise, context-grounded text.
- `SessionEventPublisher`: fan out consistent events to connected clients.

Model selection should be configurable and evaluated on latency, quality, reliability, and cost. Keep prompts and model settings versioned for reproducible testing.

---

## 8. Data model (initial proposal)

PostgreSQL is justified by commercial accounts, cross-device use, billing, entitlements, synchronisation, and knowledge storage. SQLite is a local cache/settings layer, not a replacement for the cloud database.

| Entity | Responsibility |
|---|---|
| `users` | Identity, preferences, languages, consent settings |
| `devices` | Registered clients, platform, revocation |
| `sessions` | Owner, status, mode, start/end, capture consent, history preference |
| `session_participants` | Optional labels/roles, not necessarily personal identities |
| `session_events` | Ordered, resumable events where persistence is enabled |
| `transcript_segments` | Original text, timestamps, speaker/source label, language, final state |
| `translations` | Segment/answer reference, target locale, output, provider version |
| `questions` | Detected/manual question, transcript references, confidence |
| `answers` | Generated text, provider/model, source references, status |
| `knowledge_sources` | User-owned context, source metadata, retention controls |
| `knowledge_chunks` | Text chunks and optional embeddings for retrieval |
| `entitlements` | Account access, purchased allowance, plan state |
| `usage_records` | Metered audio durations, AI token/translation units, idempotency |
| `billing_events` | Payment-provider webhook IDs and processing status |

Use tenant/user ownership checks at every data and realtime boundary. Prefer a simple Postgres text search baseline; investigate vector search when retrieval evaluation justifies it. Store private uploads outside the database in controlled object storage when required. Do not retain raw audio by default.

### Proposed session events

```text
session.started
session.paused
session.resumed
transcript.partial
transcript.final
translation.partial
translation.final
question.detected
answer.started
answer.delta
answer.completed
session.usage.updated
session.ended
session.error
```

Each durable event should include a session ID, event ID, sequence number, server timestamp, and validated payload. Interim events need not all be stored. Define replay semantics before implementing reconnect.

---

## 9. Security, privacy, and responsible use

- Explicit user-controlled capture; persistent capture status and accessible stop action.
- Obtain required participant permission and follow meeting, workplace, and interview rules.
- Treat the desktop audio endpoint as sensitive because it can contain non-session audio.
- Make capture scope, history settings, translation provider use, and retention clear before starting.
- Do not expose API keys to clients; store secrets server-side and keep native credentials in appropriate OS secure storage.
- Authenticate every WebSocket connection, validate its allowed session and entitlement, and revoke device access when requested.
- Use TLS, encryption at rest, data isolation, and scoped storage access.
- Avoid logging audio, personal transcript contents, CVs, or generated answers in general application logs and analytics.
- Make transcript/history deletion and account deletion available; establish retention and backup deletion behaviour.
- Set upload size/type limits, scan or validate files, and treat imported text as untrusted data rather than instructions.
- Treat translated content as fallible; display appropriate uncertainty and preserve original text.
- Never use the knowledge base to fabricate experience or qualifications.
- Verify platform permissions, store policies, recording obligations, and data-protection requirements before commercial release.

---

## 10. Commercial model

The initial target market is job seekers, with expansion into general professional and technical conversation assistance. Job seekers may only need the product for a short period, so combine a one-off pass with monthly subscriptions instead of relying only on annual subscriptions.

### Exploratory pricing (GBP, not yet validated)

| Plan | Proposed price | Initial allowance |
|---|---:|---|
| Free | £0 | 15-minute trial; basic practice |
| Single session pass | £7.99 one-off | 120 minutes of assistance |
| Pro | £19.99/month | 300 minutes; personalisation, companion, history |
| Premium | £29.99/month | 600 minutes; advanced AI, detailed feedback |

Recommend launching initially with the trial, pass, and Pro subscription; evaluate Premium later.

Competitor benchmarks discussed during planning: LockedIn AI advertised $69.99/month for 400 live minutes; Final Round AI's monthly plan advertised $150/month. These are point-in-time web observations, not verified launch-day pricing.

### Unit economics

An initial transcription benchmark from the conversation was $0.0045–$0.017 per audio minute (provider/model dependent): $1.35–$5.10 for five hours of transcription alone. Answer generation, translation, retries, knowledge retrieval, infrastructure, payment processing, support, and taxes are additional.

- Meter audio minutes and model usage separately from entitlement minutes.
- Use allowances and clear limits rather than unlimited usage at launch.
- Evaluate separate per-minute pricing or a translation allowance if dedicated live translation increases variable costs significantly.
- Reconcile payment webhooks idempotently, including refunds and cancellations.
- Offer customers a clear view of remaining allowance.
- Test projected gross margin with heavy users, free-trial abuse, lower conversion, and churn before committing to prices.

At £19.99/month, 100 paying subscribers would generate £1,999 in gross monthly revenue; 500 would generate £9,995, and 1,000 would generate £19,990. These are hypothetical revenue scenarios, not forecasts or profit estimates.

---

## 11. Delivery roadmap

### Phase 0 — Foundation and compatibility

- [ ] Initialise the Bun workspace and project conventions.
- [ ] Spike Bun, NestJS/Fastify, TypeORM/PostgreSQL, Expo, and Tauri compatibility.
- [ ] Define shared session and realtime event contracts.
- [ ] Capture the technical decisions and success criteria in repository documentation.
- [ ] Create basic automated tests and CI checks.

### Phase 1 — Windows desktop proof of concept

- [ ] Create Tauri + Rust + React/Mantine desktop application.
- [ ] Build transparent, draggable, always-on-top overlay with capture controls.
- [ ] Implement WASAPI loopback capture and device selection.
- [ ] Display live audio level and capture state.
- [ ] Prove capture using authorised test audio and headphones.
- [ ] Test stop/pause, silence, device changes, and disposal.

**Exit criterion:** The app reliably captures authorised system audio while maintaining normal playback, and releases the device on demand.

### Phase 2 — Backend and realtime transcription

- [ ] Scaffold NestJS/Fastify API, Bun runtime, PostgreSQL, and TypeORM migrations.
- [ ] Implement development auth, then production Firebase Auth integration.
- [ ] Create sessions, usage metering, and authenticated WebSocket connections.
- [ ] Integrate streaming transcription behind a provider interface.
- [ ] Display partial/final transcripts in the desktop overlay.
- [ ] Implement bounded buffering, error states, and reconnect behaviour.

**Exit criterion:** A real desktop session streams audio to the backend and receives a usable live transcript with measured end-to-end latency.

### Phase 3 — Contextual answers and translation

- [ ] Add automatic and manual question detection.
- [ ] Stream concise contextual answers into the overlay.
- [ ] Upload/select knowledge sources and retrieve relevant context.
- [ ] Add source and target languages, original transcript, and question translation.
- [ ] Generate answers in a selected language; add full transcript translation as an option.
- [ ] Benchmark quality, latency, and per-session AI cost using scripted English and multilingual test calls.

**Exit criterion:** Relevant talking points and optional translations appear reliably enough for an authorised Q&A session; unverifiable knowledge is identified instead of hallucinated.

### Phase 4 — Mobile companion

- [ ] Scaffold Expo/React Native application.
- [ ] Sign in, pair or select active desktop session.
- [ ] Render original transcript, translation, latest question, suggested answer, and usage.
- [ ] Reconnect/synchronise safely after suspension.
- [ ] Add history and preparation tools.
- [ ] Test iOS and Android device builds and permission flows.

**Exit criterion:** A desktop session can be followed by an authenticated phone without depending on mobile system-audio capture.

### Phase 5 — Commercial readiness

- [ ] Add entitlements, billing, refunds, trial limits, usage monitoring, and audit events.
- [ ] Validate pricing and gross margins against measured workload.
- [ ] Add data export/deletion, retention policies, and privacy settings.
- [ ] Add basic support, observability, error reporting, and load tests.
- [ ] Deploy via Terraform to GCP.
- [ ] Pilot with consenting testers, then release Windows and mobile companion apps.

### Phase 6 — Expansion

- macOS native audio support.
- More streaming translation languages and terminology hints.
- Local/on-device transcription options.
- Richer project knowledge retrieval and integrations.
- Broader coaching, post-session insights, and professional Q&A use cases.
- Distributed session processing, queues, Redis, and scaling only when justified.

---

## 12. Open decisions

- Final brand name and domain/trademark clearance.
- Exact transcription and translation models, audio format, and target latency.
- Whether local-only mode is required at launch or in a later privacy-focused release.
- Which initial non-English languages to test and support.
- Whether sessions are saved by default, opt-in, or per-session; set explicit retention limits.
- The best knowledge retrieval approach for uploaded technical documents.
- Whether device pairing uses a short-lived QR/link or authenticated session discovery.
- Stripe/RevenueCat division, store purchase requirements, and final entitlement semantics.
- Pricing validation, free trial design, and final allowance calculations.
- Multi-instance realtime topology, deployment cost, and capacity thresholds.

---

## 13. Reference links

Technical references for the initial implementation and validation:

- [Tauri 2 documentation](https://v2.tauri.app/)
- [Tauri mobile plugin development](https://v2.tauri.app/develop/plugins/develop-mobile/)
- [Windows WASAPI loopback recording](https://learn.microsoft.com/en-us/windows/desktop/CoreAudio/loopback-recording)
- [Android playback capture](https://developer.android.com/media/platform/av-capture)
- [Android foreground service types](https://developer.android.com/develop/background-work/services/fgs/service-types)
- [Apple ReplayKit](https://developer.apple.com/documentation/replaykit)
- [Apple ScreenCaptureKit](https://developer.apple.com/documentation/ScreenCaptureKit)
- [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- [OpenAI API pricing](https://platform.openai.com/pricing/)
- [OpenAI transcription model documentation](https://developers.openai.com/api/docs/models/gpt-transcribe)
- [LockedIn AI pricing](https://www.lockedinai.com/pricing)
- [Final Round AI subscription](https://www.finalroundai.com/subscription)

## Immediate next action

Create the monorepo skeleton and start the Windows desktop audio-capture spike. Do not wait for naming or billing decisions to begin validating the core technical experience.
