import { Button, Checkbox, FileButton, Modal, Select, Text, TextInput } from "@mantine/core";
import {
  SESSION_MODE_LABELS,
  findInterviewRoleFamily,
  isInterviewMode,
  type SessionMode,
} from "@conversation-assistant/shared";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { InterviewRolePicker } from "./InterviewRolePicker";
import {
  attachSessionSource,
  createDraft,
  indexSessionSource,
  listKnowledge,
  updateDraft,
  type PublicKnowledgeSource,
} from "./api";
import {
  ATTACHMENT_ACCEPT,
  emptyDropError,
  isPointInRect,
  payloadFromBrowserFile,
  payloadFromDroppedPathFile,
  physicalToCssPoint,
  setStartPromptDropActive,
  type AttachmentPayload,
  type DroppedPathFile,
} from "./attachment-drop";
import {
  DEFAULT_LIMIT_MESSAGE,
  initialStartSelection,
  pruneMissingSourceIds,
  toggleDefaultSource,
} from "./default-sources";
import type { PrepState } from "./prep-state";

interface StartMaterialsPromptProps {
  opened: boolean;
  prep: PrepState;
  busy: boolean;
  onPrepChange: (next: PrepState) => void;
  onCancel: () => void;
  onConfirm: (selectedSourceIds: number[]) => Promise<void>;
}

export function StartMaterialsPrompt({
  opened,
  prep,
  busy,
  onPrepChange,
  onCancel,
  onConfirm,
}: StartMaterialsPromptProps) {
  const [library, setLibrary] = useState<PublicKnowledgeSource[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [defaultIds, setDefaultIds] = useState<number[]>(prep.defaultSourceIds);
  const [draftId, setDraftId] = useState<number | null>(prep.draftId);
  const [mode, setMode] = useState<SessionMode>(prep.mode);
  const [name, setName] = useState(prep.name);
  const [interviewRole, setInterviewRole] = useState(prep.interviewRole);
  const [interviewRoleFamily, setInterviewRoleFamily] = useState(
    prep.interviewRoleFamily,
  );
  const [url, setUrl] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const dropZoneRef = useRef<HTMLDivElement | null>(null);
  const promptRootRef = useRef<HTMLDivElement | null>(null);
  const dropBusyRef = useRef(false);
  const dropDisabledRef = useRef(false);
  const attachDroppedPathsRef = useRef<(paths: string[]) => Promise<void>>(
    async () => undefined,
  );
  const lastDropAtRef = useRef(0);
  const selectedIdsRef = useRef(selectedIds);
  selectedIdsRef.current = selectedIds;
  dropDisabledRef.current = busy || working;
  dropBusyRef.current = working;

  useEffect(() => {
    if (!opened) {
      return;
    }
    setError(null);
    setNotice(null);
    setUrl("");
    setDragOver(false);
    setMode(prep.mode);
    setName(prep.name);
    setInterviewRole(prep.interviewRole);
    setInterviewRoleFamily(
      prep.interviewRoleFamily.trim() ||
        findInterviewRoleFamily(prep.interviewRole),
    );
    void (async () => {
      try {
        const listed = await listKnowledge();
        setLibrary(listed.sources);
        setDraftId(prep.draftId);
        const available = listed.sources.map((source) => source.id);
        const defaults = pruneMissingSourceIds(prep.defaultSourceIds, available);
        setDefaultIds(defaults);
        setSelectedIds(
          pruneMissingSourceIds(
            initialStartSelection(prep.selectedSourceIds, defaults),
            available,
          ),
        );
        if (defaults.join(",") !== prep.defaultSourceIds.join(",")) {
          onPrepChange({ ...prep, defaultSourceIds: defaults });
        }
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : String(loadError));
      }
    })();
    // Load the library each time Start asks about materials.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  useEffect(() => {
    setStartPromptDropActive(opened);
    return () => {
      setStartPromptDropActive(false);
    };
  }, [opened]);

  useEffect(() => {
    if (!opened) {
      return;
    }
    function preventWindowDrop(event: Event) {
      event.preventDefault();
    }
    window.addEventListener("dragover", preventWindowDrop);
    window.addEventListener("drop", preventWindowDrop);
    return () => {
      window.removeEventListener("dragover", preventWindowDrop);
      window.removeEventListener("drop", preventWindowDrop);
    };
  }, [opened]);

  useEffect(() => {
    if (!opened || !isTauri()) {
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
    // Native OS drops are window-scoped; keep one listener while the Start prompt is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  async function run(action: () => Promise<void>) {
    setWorking(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : String(actionError));
    } finally {
      setWorking(false);
    }
  }

  async function refreshLibrary() {
    const listed = await listKnowledge();
    setLibrary(listed.sources);
    return listed.sources;
  }

  async function ensureDraft(sourceIds: number[]): Promise<number> {
    const body = {
      mode,
      interviewRole: resolvedInterviewRole(),
      interviewRoleFamily: resolvedInterviewRoleFamily(),
      history: prep.saveHistory ? "save" : "discard",
      name: name.trim(),
      description: prep.description,
      sourceLanguage: prep.sourceLanguage,
      readingLanguage: prep.readingLanguage,
      answerLanguage: prep.answerLanguage,
      translationMode: prep.translationMode,
      recordAudio: prep.recordAudio,
      proceedWithoutFailedSources: prep.proceedWithoutFailedSources,
      proceedWithoutContext: prep.proceedWithoutContext,
      knowledgeSourceIds: sourceIds,
    };
    if (draftId) {
      try {
        const updated = await updateDraft(draftId, body);
        setDraftId(updated.id);
        onPrepChange({
          ...prep,
          draftId: updated.id,
          name: name.trim(),
          mode,
          interviewRole: resolvedInterviewRole(),
          interviewRoleFamily: resolvedInterviewRoleFamily(),
          selectedSourceIds: sourceIds,
          defaultSourceIds: defaultIds,
        });
        return updated.id;
      } catch {
        // The previous session ended, so start a new draft.
      }
    }
    const created = await createDraft(body);
    setDraftId(created.id);
    onPrepChange({
      ...prep,
      draftId: created.id,
      name: created.config.name,
      mode,
      interviewRole: resolvedInterviewRole(),
      interviewRoleFamily: resolvedInterviewRoleFamily(),
      selectedSourceIds: sourceIds,
      defaultSourceIds: defaultIds,
    });
    return created.id;
  }

  async function attachAndSelect(body: Record<string, unknown>) {
    const currentSelected = selectedIdsRef.current;
    const nextDraftId = await ensureDraft(currentSelected);
    const draft = await attachSessionSource(nextDraftId, body);
    const nextSelected = [
      ...new Set([...currentSelected, ...draft.config.knowledgeSourceIds]),
    ];
    selectedIdsRef.current = nextSelected;
    setSelectedIds(nextSelected);
    let sources = await refreshLibrary();
    for (const sourceId of nextSelected) {
      const source = sources.find((entry) => entry.id === sourceId);
      if (source && source.status !== "ready" && source.status !== "failed") {
        await indexSessionSource(nextDraftId, sourceId);
      }
    }
    sources = await refreshLibrary();
    setLibrary(sources);
    setNotice("Source added for this session.");
  }

  async function attachPayloads(payloads: AttachmentPayload[]) {
    for (const payload of payloads) {
      await attachAndSelect({
        filename: payload.filename,
        mimeType: payload.mimeType,
        contentBase64: payload.contentBase64,
      });
    }
  }

  function persistDefaults(nextDefaults: number[]) {
    setDefaultIds(nextDefaults);
    onPrepChange({
      ...prep,
      defaultSourceIds: nextDefaults,
      selectedSourceIds: selectedIds,
    });
  }

  function resolvedInterviewRole(): string {
    if (!isInterviewMode(mode)) {
      return "";
    }
    return interviewRole.trim();
  }

  function resolvedInterviewRoleFamily(): string {
    if (!isInterviewMode(mode)) {
      return "";
    }
    return (
      interviewRoleFamily.trim() || findInterviewRoleFamily(interviewRole)
    );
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
    const root = promptRootRef.current?.getBoundingClientRect();
    return Boolean(root && isPointInRect(point.x, point.y, root));
  }

  function highlightDropZone(physicalX: number, physicalY: number) {
    const point = physicalToCssPoint(
      physicalX,
      physicalY,
      window.devicePixelRatio,
    );
    const zone = dropZoneRef.current?.getBoundingClientRect();
    const root = promptRootRef.current?.getBoundingClientRect();
    const overZone = Boolean(zone && isPointInRect(point.x, point.y, zone));
    const overPrompt = Boolean(root && isPointInRect(point.x, point.y, root));
    setDragOver(overZone || overPrompt);
  }

  function onHtmlDragOver(event: DragEvent<HTMLDivElement>) {
    if (![...event.dataTransfer.types].includes("Files")) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "copy";
    if (!busy && !working) {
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
    event.stopPropagation();
    setDragOver(false);
    if (busy || working) {
      return;
    }
    void attachBrowserFiles(Array.from(event.dataTransfer.files ?? []));
  }

  async function confirm(sourceIds: number[]) {
    await run(async () => {
      if (isInterviewMode(mode) && !resolvedInterviewRoleFamily()) {
        throw new Error("Select the role field before starting.");
      }
      if (isInterviewMode(mode) && !resolvedInterviewRole()) {
        throw new Error("Select the interview role before starting.");
      }
      if (sourceIds.length > 0) {
        const draftId = await ensureDraft(sourceIds);
        for (const sourceId of sourceIds) {
          await attachSessionSource(draftId, { sourceId });
        }
        let sources = await refreshLibrary();
        for (const sourceId of sourceIds) {
          const source = sources.find((entry) => entry.id === sourceId);
          if (source && source.status !== "ready" && source.status !== "failed") {
            await indexSessionSource(draftId, sourceId);
          }
        }
        sources = await refreshLibrary();
        const blocked = sources.filter(
          (source) =>
            sourceIds.includes(source.id) &&
            source.status !== "ready" &&
            !(source.status === "failed" && prep.proceedWithoutFailedSources),
        );
        if (blocked.length > 0 && !prep.proceedWithoutContext) {
          throw new Error(
            `${blocked[0]?.title ?? "A selected source"} is not ready. Index it, remove it, or prepare the session first.`,
          );
        }
      }
      onPrepChange({
        ...prep,
        name: name.trim(),
        mode,
        interviewRole: resolvedInterviewRole(),
        interviewRoleFamily: resolvedInterviewRoleFamily(),
        selectedSourceIds: sourceIds,
        defaultSourceIds: defaultIds,
      });
      await onConfirm(sourceIds);
    });
  }

  const disabled = busy || working;

  return (
    <Modal
      opened={opened}
      onClose={onCancel}
      title="Start session"
      centered
      radius="lg"
      size="92%"
      padding="md"
      overlayProps={{ backgroundOpacity: 0.55, blur: 8 }}
      closeButtonProps={{ "aria-label": "Close materials prompt" }}
      classNames={{
        content: "start-materials-content",
        header: "history-modal-header",
        body: "start-materials-body",
        title: "history-modal-title",
      }}
    >
      <div
        ref={promptRootRef}
        className="start-materials-prompt"
        onDragEnter={onHtmlDragOver}
        onDragOver={onHtmlDragOver}
        onDragLeave={onHtmlDragLeave}
        onDrop={onHtmlDrop}
      >
      <Text size="sm" mb="sm">
        Name the session, choose the session type, then add any material that
        can help. For an interview, pick the field and role so replies can
        match that job. You can add your own field or role.
      </Text>

      <div className="grouped" style={{ marginBottom: 12 }}>
        <div className="grouped-row">
          <TextInput
            label="Session name"
            variant="unstyled"
            placeholder="Leave blank to generate a title"
            value={name}
            maxLength={120}
            disabled={disabled}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        </div>
        <div className="grouped-row">
          <Select
            label="Session type"
            variant="unstyled"
            data={Object.entries(SESSION_MODE_LABELS).map(([value, label]) => ({
              value,
              label,
            }))}
            value={mode}
            disabled={disabled}
            onChange={(value) => {
              if (value) {
                setMode(value as SessionMode);
              }
            }}
          />
        </div>
        {isInterviewMode(mode) ? (
          <div className="grouped-row">
            <InterviewRolePicker
              family={interviewRoleFamily}
              role={interviewRole}
              disabled={disabled}
              onChange={({ family, role }) => {
                setInterviewRoleFamily(family);
                setInterviewRole(role);
              }}
            />
          </div>
        ) : null}
      </div>

      <Text size="sm" mb="sm">
        Can any material assist this session? Drop a PDF, Word, Markdown, or
        text file onto this prompt, upload a file, reuse a saved source, or
        start without materials. You can keep up to 3 default resources for
        later sessions.
      </Text>

      <div className="grouped">
        <div className="grouped-row">
          <div
            ref={dropZoneRef}
            className={`drop-zone start-materials-drop-zone${dragOver ? " drop-zone-active" : ""}`}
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
              disabled={disabled}
              onChange={(file) => {
                if (!file) {
                  return;
                }
                void run(async () => {
                  const payload = await payloadFromBrowserFile(file);
                  await attachAndSelect({
                    filename: payload.filename,
                    mimeType: payload.mimeType,
                    contentBase64: payload.contentBase64,
                  });
                });
              }}
            >
              {(props) => (
                <Button
                  {...props}
                  mt="md"
                  radius="xl"
                  variant="light"
                  disabled={disabled}
                  aria-label="Upload a file for this session"
                >
                  Upload file
                </Button>
              )}
            </FileButton>
          </div>
        </div>
        <div className="grouped-row">
          <TextInput
            label="Reference URL"
            variant="unstyled"
            placeholder="https://"
            value={url}
            disabled={disabled}
            onChange={(event) => setUrl(event.currentTarget.value)}
          />
          <Button
            mt="xs"
            radius="xl"
            disabled={disabled || !url.trim()}
            aria-label="Add reference URL for this session"
            onClick={() => {
              void run(async () => {
                await attachAndSelect({ url: url.trim() });
                setUrl("");
              });
            }}
          >
            Add URL
          </Button>
        </div>
      </div>

      <div className="ios-section" style={{ marginTop: 12 }}>
        <div className="section-label">Existing sources</div>
        <div className="grouped start-materials-list">
          {library.length === 0 ? (
            <div className="grouped-row">
              <Text size="sm" c="dimmed">
                No saved sources yet. Upload a file if this session needs one.
              </Text>
            </div>
          ) : (
            library.map((source) => {
              const selected = selectedIds.includes(source.id);
              const isDefault = defaultIds.includes(source.id);
              return (
                <div className="grouped-row" key={source.id}>
                  <Checkbox
                    label={source.title}
                    checked={selected}
                    disabled={disabled}
                    onChange={(event) => {
                      const checked = event.currentTarget.checked;
                      setSelectedIds((current) =>
                        checked
                          ? [...new Set([...current, source.id])]
                          : current.filter((id) => id !== source.id),
                      );
                    }}
                  />
                  <Text size="xs" c={source.status === "failed" ? "red" : "dimmed"}>
                    {source.status === "ready"
                      ? "Ready"
                      : source.status === "failed"
                        ? "Failed"
                        : source.status === "processing"
                          ? "Indexing…"
                          : "Not indexed yet"}
                    {isDefault ? " · Default" : ""}
                  </Text>
                  <Button
                    mt="xs"
                    radius="xl"
                    variant={isDefault ? "filled" : "light"}
                    disabled={disabled}
                    aria-label={
                      isDefault
                        ? `Remove default resource ${source.title}`
                        : `Make default resource ${source.title}`
                    }
                    onClick={() => {
                      const next = toggleDefaultSource(defaultIds, source.id);
                      if (next.error) {
                        setError(next.error);
                        return;
                      }
                      persistDefaults(next.ids);
                      if (!isDefault) {
                        setSelectedIds((current) => [
                          ...new Set([...current, source.id]),
                        ]);
                      }
                    }}
                  >
                    {isDefault ? "Default" : "Make default"}
                  </Button>
                </div>
              );
            })
          )}
        </div>
      </div>

      <Text size="xs" c="dimmed" mt="xs">
        {defaultIds.length} of 3 default resources selected.
      </Text>
      {notice ? (
        <Text size="sm" c="teal" mt="xs" role="status">
          {notice}
        </Text>
      ) : null}
      {error ? (
        <Text size="sm" c="red" mt="xs" role="alert">
          {error === DEFAULT_LIMIT_MESSAGE ? DEFAULT_LIMIT_MESSAGE : error}
        </Text>
      ) : null}

      <div className="start-materials-actions">
        <Button
          variant="subtle"
          radius="xl"
          disabled={disabled}
          onClick={onCancel}
        >
          Cancel
        </Button>
        <Button
          variant="light"
          radius="xl"
          disabled={disabled}
          onClick={() => {
            void confirm([]);
          }}
        >
          Start without materials
        </Button>
        <Button
          radius="xl"
          disabled={disabled}
          onClick={() => {
            void confirm(selectedIds);
          }}
        >
          Start with selected materials
        </Button>
      </div>
      </div>
    </Modal>
  );
}
