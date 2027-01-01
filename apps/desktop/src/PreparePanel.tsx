import {
  Button,
  Checkbox,
  FileButton,
  Select,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import {
  INTERVIEW_ROLE_OPTIONS,
  SESSION_MODE_LABELS,
  isInterviewMode,
  type SessionMode,
} from "@conversation-assistant/shared";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useRef, useState, type DragEvent } from "react";
import {
  attachSessionSource,
  createDraft,
  detachSessionSource,
  getReadiness,
  indexSessionSource,
  listKnowledge,
  listSessionSources,
  markReady,
  updateDraft,
  type PublicKnowledgeSource,
  type ReadinessItem,
} from "./api";
import {
  ATTACHMENT_ACCEPT,
  emptyDropError,
  isPointInRect,
  payloadFromBrowserFile,
  payloadFromDroppedPathFile,
  physicalToCssPoint,
  type AttachmentPayload,
  type DroppedPathFile,
} from "./attachment-drop";
import type { PrepState } from "./prep-state";
import type { DraftSession } from "./api";
import { toggleDefaultSource } from "./default-sources";

let pendingDraftCreate: Promise<DraftSession> | null = null;

interface PreparePanelProps {
  prep: PrepState;
  disabled: boolean;
  audioReady: boolean;
  onChange: (next: PrepState) => void;
}

export function PreparePanel({
  prep,
  disabled,
  audioReady,
  onChange,
}: PreparePanelProps) {
  const [library, setLibrary] = useState<PublicKnowledgeSource[]>([]);
  const [sessionSources, setSessionSources] = useState<PublicKnowledgeSource[]>([]);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [readiness, setReadiness] = useState<ReadinessItem[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const dropZoneRef = useRef<HTMLDivElement | null>(null);
  const prepareRootRef = useRef<HTMLDivElement | null>(null);
  const dropBusyRef = useRef(false);
  const dropDisabledRef = useRef(disabled);
  const attachDroppedPathsRef = useRef<(paths: string[]) => Promise<void>>(
    async () => undefined,
  );
  const lastDropAtRef = useRef(0);
  dropDisabledRef.current = disabled || busy;
  dropBusyRef.current = busy;

  async function ensureDraft(next: PrepState = prep): Promise<number> {
    if (next.draftId) {
      try {
        await updateDraft(next.draftId, draftBody(next));
        return next.draftId;
      } catch {
        // The previous session has ended, so start a new draft and reuse library sources.
      }
    }
    if (!pendingDraftCreate) {
      pendingDraftCreate = createDraft({
        ...draftBody(next),
        knowledgeSourceIds: next.selectedSourceIds,
      }).finally(() => {
        pendingDraftCreate = null;
      });
    }
    const created = await pendingDraftCreate;
    for (const sourceId of next.selectedSourceIds) {
      if (!created.config.knowledgeSourceIds.includes(sourceId)) {
        await attachSessionSource(created.id, { sourceId });
      }
    }
    onChange({
      ...next,
      draftId: created.id,
      name: created.config.name,
      selectedSourceIds: [
        ...new Set([...created.config.knowledgeSourceIds, ...next.selectedSourceIds]),
      ],
    });
    return created.id;
  }

  async function refresh(draftId: number | null) {
    const listed = await listKnowledge();
    setLibrary(listed.sources);
    if (!draftId) {
      setSessionSources([]);
      setReadiness([]);
      return;
    }
    const attached = await listSessionSources(draftId);
    setSessionSources(attached.sources);
    const selectedSourceIds = attached.sources.map((source) => source.id);
    if (selectedSourceIds.join(",") !== prep.selectedSourceIds.join(",")) {
      onChange({ ...prep, draftId, selectedSourceIds });
    }
    const check = await getReadiness(draftId);
    setReadiness(check.items);
  }

  useEffect(() => {
    void (async () => {
      try {
        const draftId = prep.draftId ?? (await ensureDraft());
        await refresh(draftId);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : String(loadError));
      }
    })();
    // Create or resume the saved draft when preparation opens. Capture is not started here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    function preventWindowDrop(event: Event) {
      event.preventDefault();
    }
    window.addEventListener("dragover", preventWindowDrop);
    window.addEventListener("drop", preventWindowDrop);
    return () => {
      window.removeEventListener("dragover", preventWindowDrop);
      window.removeEventListener("drop", preventWindowDrop);
    };
  }, []);

  useEffect(() => {
    if (!isTauri()) {
      return;
    }
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void getCurrentWebview()
      .onDragDropEvent((event) => {
        const payload = event.payload;
        if (payload.type === "leave") {
          setDragOver(false);
          return;
        }
        if (payload.type === "enter" || payload.type === "over") {
          highlightDropZone(payload.position.x, payload.position.y);
          return;
        }
        setDragOver(false);
        if (dropDisabledRef.current || dropBusyRef.current) {
          return;
        }
        if (
          payload.paths.length > 0 &&
          !dropTargetContains(payload.position.x, payload.position.y)
        ) {
          return;
        }
        void attachDroppedPathsRef.current(payload.paths);
      })
      .then((stop) => {
        if (cancelled) {
          stop();
          return;
        }
        unlisten = stop;
      })
      .catch(() => {
        setError("Dropped files could not be read in this window.");
      });
    return () => {
      cancelled = true;
      unlisten?.();
    };
    // Native OS drops are window-scoped; keep one listener while preparation is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!prep.draftId || !sessionSources.some((source) => source.status === "processing")) {
      return;
    }
    const timer = window.setInterval(() => {
      void refresh(prep.draftId);
    }, 1000);
    return () => window.clearInterval(timer);
    // Poll while a source is indexing so the card can leave processing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prep.draftId, sessionSources]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (actionError) {
      setError(
        actionError instanceof Error ? actionError.message : String(actionError),
      );
    } finally {
      setBusy(false);
    }
  }

  async function persist(next: PrepState) {
    onChange(next);
    const draftId = await ensureDraft(next);
    await refresh(draftId);
  }

  async function attachPayloads(payloads: AttachmentPayload[]) {
    const draftId = await ensureDraft();
    for (const payload of payloads) {
      await attachSessionSource(draftId, {
        filename: payload.filename,
        mimeType: payload.mimeType,
        contentBase64: payload.contentBase64,
      });
    }
    await refresh(draftId);
    const listed = await listKnowledge();
    const reusedReady = payloads.every((payload) =>
      listed.sources.some(
        (source) =>
          (source.originalFilename === payload.filename ||
            source.title === payload.filename) &&
          source.status === "ready",
      ),
    );
    setNotice(
      reusedReady
        ? "Previous upload reused. It is already indexed."
        : "File attached to this session. Process and index it before starting.",
    );
  }

  async function onFile(file: File | undefined) {
    if (!file) {
      return;
    }
    await run(async () => {
      await attachPayloads([await payloadFromBrowserFile(file)]);
    });
  }

  function claimDrop(): boolean {
    const now = Date.now();
    if (now - lastDropAtRef.current < 750) {
      return false;
    }
    lastDropAtRef.current = now;
    return true;
  }

  async function attachBrowserFiles(files: File[]) {
    if (!claimDrop()) {
      return;
    }
    const empty = emptyDropError(files.length);
    if (empty) {
      setError(empty);
      setNotice(null);
      return;
    }
    await run(async () => {
      const payloads: AttachmentPayload[] = [];
      for (const file of files) {
        payloads.push(await payloadFromBrowserFile(file));
      }
      await attachPayloads(payloads);
    });
  }

  async function attachDroppedPaths(paths: string[]) {
    if (!claimDrop()) {
      return;
    }
    const empty = emptyDropError(paths.length);
    if (empty) {
      setError(empty);
      setNotice(null);
      return;
    }
    await run(async () => {
      const payloads: AttachmentPayload[] = [];
      for (const path of paths) {
        const dropped = await invoke<DroppedPathFile>("read_dropped_attachment", {
          path,
        });
        payloads.push(payloadFromDroppedPathFile(dropped));
      }
      await attachPayloads(payloads);
    });
  }
  attachDroppedPathsRef.current = attachDroppedPaths;

  function dropTargetContains(physicalX: number, physicalY: number): boolean {
    const point = physicalToCssPoint(
      physicalX,
      physicalY,
      window.devicePixelRatio,
    );
    const zone = dropZoneRef.current?.getBoundingClientRect();
    if (zone && isPointInRect(point.x, point.y, zone)) {
      return true;
    }
    const root = prepareRootRef.current?.getBoundingClientRect();
    return Boolean(root && isPointInRect(point.x, point.y, root));
  }

  function highlightDropZone(physicalX: number, physicalY: number) {
    const point = physicalToCssPoint(
      physicalX,
      physicalY,
      window.devicePixelRatio,
    );
    const zone = dropZoneRef.current?.getBoundingClientRect();
    setDragOver(Boolean(zone && isPointInRect(point.x, point.y, zone)));
  }

  function onHtmlDragOver(event: DragEvent<HTMLDivElement>) {
    if (![...event.dataTransfer.types].includes("Files")) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    if (!disabled && !busy) {
      setDragOver(true);
    }
  }

  function onHtmlDragLeave(event: DragEvent<HTMLDivElement>) {
    const next = event.relatedTarget;
    if (next instanceof Node && event.currentTarget.contains(next)) {
      return;
    }
    setDragOver(false);
  }

  function onHtmlDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragOver(false);
    if (disabled || busy) {
      return;
    }
    void attachBrowserFiles(Array.from(event.dataTransfer.files ?? []));
  }

  const failedSources = sessionSources.filter((source) => source.status === "failed");

  return (
    <div className="ios-scroll" ref={prepareRootRef}>
      <Text className="footnote" mb="sm">
        Prepare a saved draft before the call. Preparation never starts audio
        capture. Materials are treated as untrusted reference data.
      </Text>
      {disabled ? (
        <Text className="panel-banner" role="status">
          Stop capture to edit this draft.
        </Text>
      ) : null}

      <div className="ios-section">
        <div className="section-label">Session</div>
        <div className="grouped">
          <div className="grouped-row">
            <TextInput
              label="Name"
              variant="unstyled"
              placeholder="Leave blank to generate a title"
              value={prep.name}
              disabled={disabled}
              onChange={(event) =>
                onChange({ ...prep, name: event.currentTarget.value })
              }
              onBlur={() => {
                void persist(prep);
              }}
            />
          </div>
          <div className="grouped-row">
            <Select
              label="Mode"
              variant="unstyled"
              data={Object.entries(SESSION_MODE_LABELS).map(([value, label]) => ({
                value,
                label,
              }))}
              value={prep.mode}
              disabled={disabled}
              onChange={(value) => {
                if (value) {
                  void persist({ ...prep, mode: value as SessionMode });
                }
              }}
            />
          </div>
          {isInterviewMode(prep.mode) ? (
            <div className="grouped-row">
              <Select
                label="Interview role"
                variant="unstyled"
                placeholder="Select the role"
                data={INTERVIEW_ROLE_OPTIONS.map((role) => ({
                  value: role,
                  label: role,
                }))}
                value={
                  INTERVIEW_ROLE_OPTIONS.includes(
                    prep.interviewRole as (typeof INTERVIEW_ROLE_OPTIONS)[number],
                  )
                    ? prep.interviewRole
                    : prep.interviewRole
                      ? "Other"
                      : null
                }
                disabled={disabled}
                onChange={(value) => {
                  if (value) {
                    void persist({
                      ...prep,
                      interviewRole: value === "Other" ? prep.interviewRole || "Other" : value,
                    });
                  }
                }}
              />
              {prep.interviewRole === "Other" ||
              (prep.interviewRole &&
                !INTERVIEW_ROLE_OPTIONS.includes(
                  prep.interviewRole as (typeof INTERVIEW_ROLE_OPTIONS)[number],
                )) ? (
                <TextInput
                  mt="xs"
                  label="Role title"
                  variant="unstyled"
                  placeholder="e.g. Platform engineer"
                  value={prep.interviewRole === "Other" ? "" : prep.interviewRole}
                  disabled={disabled}
                  onChange={(event) =>
                    onChange({ ...prep, interviewRole: event.currentTarget.value })
                  }
                  onBlur={() => {
                    void persist(prep);
                  }}
                />
              ) : null}
            </div>
          ) : null}
          <div className="grouped-row">
            <Textarea
              label="Description"
              variant="unstyled"
              minRows={2}
              placeholder="Optional objective, job description, or topics"
              value={prep.description}
              disabled={disabled}
              onChange={(event) =>
                onChange({ ...prep, description: event.currentTarget.value })
              }
              onBlur={() => {
                void persist(prep);
              }}
            />
          </div>
        </div>
      </div>

      <div className="ios-section">
        <div className="section-label">Languages</div>
        <div className="grouped">
          <div className="grouped-row">
            <TextInput
              label="Source language"
              variant="unstyled"
              value={prep.sourceLanguage}
              disabled={disabled}
              onChange={(event) =>
                onChange({ ...prep, sourceLanguage: event.currentTarget.value })
              }
              onBlur={() => {
                void persist(prep);
              }}
            />
          </div>
          <div className="grouped-row">
            <TextInput
              label="Reading language"
              variant="unstyled"
              value={prep.readingLanguage}
              disabled={disabled}
              onChange={(event) =>
                onChange({ ...prep, readingLanguage: event.currentTarget.value })
              }
              onBlur={() => {
                void persist(prep);
              }}
            />
          </div>
          <div className="grouped-row">
            <TextInput
              label="Answer language"
              variant="unstyled"
              value={prep.answerLanguage}
              disabled={disabled}
              onChange={(event) =>
                onChange({ ...prep, answerLanguage: event.currentTarget.value })
              }
              onBlur={() => {
                void persist(prep);
              }}
            />
          </div>
          <div className="grouped-row">
            <Select
              label="Translation mode"
              variant="unstyled"
              data={[
                { value: "off", label: "Off" },
                { value: "questions", label: "Questions" },
                { value: "full", label: "Full" },
              ]}
              value={prep.translationMode}
              disabled={disabled}
              onChange={(value) => {
                if (value) {
                  void persist({
                    ...prep,
                    translationMode: value as PrepState["translationMode"],
                  });
                }
              }}
            />
            <Text size="xs" c="dimmed" mt={6}>
              Translation can be selected here. This pass stores the choice and
              does not translate.
            </Text>
          </div>
        </div>
      </div>

      <div className="ios-section">
        <div className="section-label">Attachments and URLs</div>
        <div className="grouped">
          <div className="grouped-row">
            <div
              ref={dropZoneRef}
              className={`drop-zone${dragOver ? " drop-zone-active" : ""}`}
              onDragEnter={onHtmlDragOver}
              onDragOver={onHtmlDragOver}
              onDragLeave={onHtmlDragLeave}
              onDrop={onHtmlDrop}
            >
              {dragOver ? (
                <div className="drop-overlay">Drop to attach</div>
              ) : null}
              <Text size="sm" fw={600}>
                Drop a file here
              </Text>
              <Text size="xs" c="dimmed" mt={6}>
                PDF, Word, Markdown, or text
              </Text>
              <FileButton
                accept={ATTACHMENT_ACCEPT}
                disabled={disabled || busy}
                onChange={(file) => {
                  void onFile(file ?? undefined);
                }}
              >
                {(props) => (
                  <Button
                    {...props}
                    mt="md"
                    radius="xl"
                    variant="light"
                    disabled={disabled || busy}
                  >
                    Choose file
                  </Button>
                )}
              </FileButton>
            </div>
            {error ? (
              <Text size="sm" c="red" mt="xs" role="alert">
                {error}
              </Text>
            ) : null}
          </div>
          <div className="grouped-row">
            <TextInput
              label="Reference URL"
              variant="unstyled"
              placeholder="https://"
              value={url}
              disabled={disabled || busy}
              onChange={(event) => setUrl(event.currentTarget.value)}
            />
            <Button
              mt="xs"
              radius="xl"
              disabled={disabled || busy || !url.trim()}
              onClick={() => {
                void run(async () => {
                  const draftId = await ensureDraft();
                  await attachSessionSource(draftId, { url: url.trim() });
                  setUrl("");
                  await refresh(draftId);
                  setNotice("URL attached. It is fetched only if the page is accessible.");
                });
              }}
            >
              Add URL
            </Button>
          </div>
          <div className="grouped-row">
            <Text size="sm" fw={600}>
              Previous sources
            </Text>
            <Text size="xs" c="dimmed" mt={4}>
              Indexed uploads stay available for later sessions. Use one here
              without uploading it again. You can keep up to 3 default resources
              for the Start prompt.
            </Text>
            {library.filter(
              (source) =>
                !sessionSources.some((attached) => attached.id === source.id),
            ).length === 0 ? (
              <Text size="sm" c="dimmed" mt="xs">
                {library.length === 0
                  ? "No previous sources yet."
                  : "Every saved source is already on this session."}
              </Text>
            ) : (
              library
                .filter(
                  (source) =>
                    !sessionSources.some((attached) => attached.id === source.id),
                )
                .map((source) => (
                  <div key={source.id} style={{ marginTop: 10 }}>
                    <Text size="sm">{source.title}</Text>
                    <Text size="xs" c={source.status === "failed" ? "red" : "dimmed"}>
                      {statusLabel(source.status)}
                      {source.errorMessage ? ` · ${source.errorMessage}` : ""}
                    </Text>
                    <Button
                      mt="xs"
                      radius="xl"
                      variant="light"
                      disabled={disabled || busy}
                      aria-label={`Use in this session: ${source.title}`}
                      onClick={() => {
                        void run(async () => {
                          const draftId = await ensureDraft();
                          await attachSessionSource(draftId, { sourceId: source.id });
                          await refresh(draftId);
                          setNotice(
                            source.status === "ready"
                              ? "Previous source added. It is already indexed."
                              : "Previous source added. Process and index it before starting.",
                          );
                        });
                      }}
                    >
                      Use in this session
                    </Button>
                    <Button
                      mt="xs"
                      ml="xs"
                      radius="xl"
                      variant={prep.defaultSourceIds.includes(source.id) ? "filled" : "light"}
                      disabled={disabled || busy}
                      aria-label={
                        prep.defaultSourceIds.includes(source.id)
                          ? `Remove default resource ${source.title}`
                          : `Make default resource ${source.title}`
                      }
                      onClick={() => {
                        const next = toggleDefaultSource(prep.defaultSourceIds, source.id);
                        if (next.error) {
                          setError(next.error);
                          setNotice(null);
                          return;
                        }
                        onChange({ ...prep, defaultSourceIds: next.ids });
                      }}
                    >
                      {prep.defaultSourceIds.includes(source.id) ? "Default" : "Make default"}
                    </Button>
                  </div>
                ))
            )}
          </div>
        </div>
      </div>

      <div className="ios-section">
        <div className="section-label">Session sources</div>
        <Text size="xs" c="dimmed" mb={6}>
          {prep.defaultSourceIds.length} of 3 default resources selected.
        </Text>
        <div className="grouped">
          {sessionSources.length === 0 ? (
            <div className="grouped-row">
              <Text size="sm" c="dimmed">
                No sources attached to this session yet.
              </Text>
            </div>
          ) : (
            sessionSources.map((source) => (
              <div className="grouped-row" key={source.id}>
                <Text size="sm">{source.title}</Text>
                <Text size="xs" c={source.status === "failed" ? "red" : "dimmed"}>
                  {statusLabel(source.status)}
                  {source.fetchedAt ? ` · fetched ${source.fetchedAt}` : ""}
                  {source.sourceUrl ? ` · ${source.sourceUrl}` : ""}
                  {source.errorMessage ? ` · ${source.errorMessage}` : ""}
                </Text>
                <Button
                  mt="xs"
                  radius="xl"
                  variant="light"
                  disabled={disabled || busy || source.status === "processing"}
                  aria-label={`${
                    source.status === "failed"
                      ? "Retry"
                      : source.status === "ready"
                        ? "Re-index"
                        : source.status === "processing"
                          ? "Indexing…"
                          : "Process and index"
                  } ${source.title}`}
                  onClick={() => {
                    void run(async () => {
                      const draftId = prep.draftId ?? (await ensureDraft());
                      setSessionSources((current) =>
                        current.map((entry) =>
                          entry.id === source.id
                            ? { ...entry, status: "processing", errorMessage: null }
                            : entry,
                        ),
                      );
                      try {
                        await indexSessionSource(draftId, source.id);
                      } catch {
                        // The source card shows the failed status and error.
                      } finally {
                        await refresh(draftId);
                      }
                    });
                  }}
                >
                  {source.status === "failed"
                    ? "Retry"
                    : source.status === "ready"
                      ? "Re-index"
                      : source.status === "processing"
                        ? "Indexing…"
                        : "Process and index"}
                </Button>
                <Button
                  mt="xs"
                  ml="xs"
                  radius="xl"
                  variant={prep.defaultSourceIds.includes(source.id) ? "filled" : "light"}
                  disabled={disabled || busy}
                  aria-label={
                    prep.defaultSourceIds.includes(source.id)
                      ? `Remove default resource ${source.title}`
                      : `Make default resource ${source.title}`
                  }
                  onClick={() => {
                    const next = toggleDefaultSource(prep.defaultSourceIds, source.id);
                    if (next.error) {
                      setError(next.error);
                      setNotice(null);
                      return;
                    }
                    onChange({ ...prep, defaultSourceIds: next.ids });
                  }}
                >
                  {prep.defaultSourceIds.includes(source.id) ? "Default" : "Make default"}
                </Button>
                <Button
                  mt="xs"
                  ml="xs"
                  radius="xl"
                  variant="subtle"
                  color="red"
                  disabled={disabled || busy}
                  aria-label={`Remove ${source.title}`}
                  onClick={() => {
                    void run(async () => {
                      if (!prep.draftId) {
                        return;
                      }
                      await detachSessionSource(prep.draftId, source.id);
                      await refresh(prep.draftId);
                    });
                  }}
                >
                  Remove
                </Button>
              </div>
            ))
          )}
        </div>
      </div>

      {failedSources.length > 0 ? (
        <Checkbox
          mb="sm"
          label="Proceed without failed sources"
          checked={prep.proceedWithoutFailedSources}
          disabled={disabled}
          onChange={(event) => {
            void persist({
              ...prep,
              proceedWithoutFailedSources: event.currentTarget.checked,
            });
          }}
        />
      ) : null}

      <div className="ios-section">
        <div className="section-label">Readiness</div>
        <div className="grouped">
          {readiness.length === 0 ? (
            <div className="grouped-row">
              <Text size="sm" c="dimmed">
                Readiness appears after the draft is saved.
              </Text>
            </div>
          ) : (
            readiness.map((item) => (
              <div className="grouped-row" key={item.id}>
                <Text size="sm">
                  {(item.id === "audio" ? audioReady && item.ok : item.ok)
                    ? "Ready"
                    : "Needs attention"}{" "}
                  · {item.label}
                </Text>
                <Text size="xs" c="dimmed">
                  {item.id === "audio" && !audioReady
                    ? "Select an output device on the live overlay."
                    : item.detail}
                </Text>
              </div>
            ))
          )}
        </div>
      </div>

      {!prep.draftId ? (
        <Text className="action-hint" id="mark-ready-reason">
          Mark ready becomes available after the draft is saved.
        </Text>
      ) : null}
      <Button
        fullWidth
        radius="xl"
        disabled={disabled || busy || !prep.draftId}
        aria-describedby={!prep.draftId ? "mark-ready-reason" : undefined}
        onClick={() => {
          void run(async () => {
            if (!prep.draftId) {
              return;
            }
            await persist(prep);
            await markReady(prep.draftId);
            await refresh(prep.draftId);
            setNotice("Draft is ready. Start capture from the live overlay.");
          });
        }}
      >
        Mark ready
      </Button>
      {notice ? (
        <Text size="sm" c="teal" mt="sm" role="status">
          {notice}
        </Text>
      ) : null}
      {error ? (
        <Text size="sm" c="red" mt="sm" role="alert">
          {error}
        </Text>
      ) : null}
    </div>
  );
}

function statusLabel(status: PublicKnowledgeSource["status"]): string {
  switch (status) {
    case "pending":
      return "Not indexed yet";
    case "processing":
      return "Indexing…";
    case "ready":
      return "Ready";
    case "failed":
      return "Failed";
  }
}

function draftBody(prep: PrepState): Record<string, unknown> {
  return {
    mode: prep.mode,
    history: prep.saveHistory ? "save" : "discard",
    name: prep.name,
    description: prep.description,
    sourceLanguage: prep.sourceLanguage,
    readingLanguage: prep.readingLanguage,
    answerLanguage: prep.answerLanguage,
    translationMode: prep.translationMode,
    interviewRole: prep.interviewRole,
    recordAudio: prep.recordAudio,
    proceedWithoutFailedSources: prep.proceedWithoutFailedSources,
    proceedWithoutContext: prep.proceedWithoutContext,
  };
}

