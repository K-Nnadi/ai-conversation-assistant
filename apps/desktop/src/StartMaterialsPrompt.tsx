import { Button, Checkbox, FileButton, Modal, Select, Text, TextInput } from "@mantine/core";
import {
  INTERVIEW_ROLE_OPTIONS,
  SESSION_MODE_LABELS,
  isInterviewMode,
  type SessionMode,
} from "@conversation-assistant/shared";
import { useEffect, useState } from "react";
import {
  attachSessionSource,
  createDraft,
  indexSessionSource,
  listKnowledge,
  updateDraft,
  type PublicKnowledgeSource,
} from "./api";
import { ATTACHMENT_ACCEPT, payloadFromBrowserFile } from "./attachment-drop";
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
  const [interviewRole, setInterviewRole] = useState(prep.interviewRole);
  const [customRole, setCustomRole] = useState("");
  const [url, setUrl] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) {
      return;
    }
    setError(null);
    setNotice(null);
    setUrl("");
    setMode(prep.mode);
    const savedRole = prep.interviewRole.trim();
    const listedRole = INTERVIEW_ROLE_OPTIONS.includes(
      savedRole as (typeof INTERVIEW_ROLE_OPTIONS)[number],
    );
    setInterviewRole(savedRole && !listedRole ? "Other" : savedRole);
    setCustomRole(savedRole && !listedRole ? savedRole : "");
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

  async function run(action: () => Promise<void>) {
    setWorking(true);
    setError(null);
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
      history: prep.saveHistory ? "save" : "discard",
      name: prep.name,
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
          mode,
          interviewRole: resolvedInterviewRole(),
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
      selectedSourceIds: sourceIds,
      defaultSourceIds: defaultIds,
    });
    return created.id;
  }

  async function attachAndSelect(body: Record<string, unknown>) {
    const nextDraftId = await ensureDraft(selectedIds);
    const draft = await attachSessionSource(nextDraftId, body);
    const nextSelected = [
      ...new Set([...selectedIds, ...draft.config.knowledgeSourceIds]),
    ];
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
    if (interviewRole === "Other") {
      return customRole.trim();
    }
    return interviewRole.trim();
  }

  async function confirm(sourceIds: number[]) {
    await run(async () => {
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
        mode,
        interviewRole: resolvedInterviewRole(),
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
      <Text size="sm" mb="sm">
        Choose the session type, then add any material that can help. For an
        interview, pick the role so replies can be specific.
      </Text>

      <div className="grouped" style={{ marginBottom: 12 }}>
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
                  interviewRole as (typeof INTERVIEW_ROLE_OPTIONS)[number],
                )
                  ? interviewRole
                  : interviewRole || customRole
                    ? "Other"
                    : null
              }
              disabled={disabled}
              onChange={(value) => {
                if (!value) {
                  return;
                }
                setInterviewRole(value);
                if (value !== "Other") {
                  setCustomRole("");
                }
              }}
            />
            {interviewRole === "Other" ||
            (interviewRole &&
              !INTERVIEW_ROLE_OPTIONS.includes(
                interviewRole as (typeof INTERVIEW_ROLE_OPTIONS)[number],
              )) ? (
              <TextInput
                mt="xs"
                label="Role title"
                variant="unstyled"
                placeholder="e.g. Platform engineer"
                value={interviewRole === "Other" ? customRole : interviewRole}
                disabled={disabled}
                onChange={(event) => {
                  setInterviewRole("Other");
                  setCustomRole(event.currentTarget.value);
                }}
              />
            ) : null}
          </div>
        ) : null}
      </div>

      <Text size="sm" mb="sm">
        Can any material assist this session? Upload a file, reuse a saved
        source, or start without materials. You can keep up to 3 default
        resources for later sessions.
      </Text>

      <div className="grouped">
        <div className="grouped-row">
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
    </Modal>
  );
}
