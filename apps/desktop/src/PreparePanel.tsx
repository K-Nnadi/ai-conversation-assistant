import { Button, Checkbox, Select, Text, TextInput, Textarea } from "@mantine/core";
import { SESSION_MODE_LABELS, type SessionMode } from "@conversation-assistant/shared";
import { useEffect, useState } from "react";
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
import type { PrepState } from "./prep-state";
import type { DraftSession } from "./api";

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
  const [existingId, setExistingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [readiness, setReadiness] = useState<ReadinessItem[]>([]);

  async function ensureDraft(next: PrepState = prep): Promise<string> {
    if (next.draftId) {
      await updateDraft(next.draftId, draftBody(next));
      return next.draftId;
    }
    if (!pendingDraftCreate) {
      pendingDraftCreate = createDraft(draftBody(next)).finally(() => {
        pendingDraftCreate = null;
      });
    }
    const created = await pendingDraftCreate;
    onChange({ ...next, draftId: created.id, name: created.config.name });
    return created.id;
  }

  async function refresh(draftId: string | null) {
    const listed = await listKnowledge();
    setLibrary(listed.sources);
    if (!draftId) {
      setSessionSources([]);
      setReadiness([]);
      return;
    }
    const attached = await listSessionSources(draftId);
    setSessionSources(attached.sources);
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

  async function onFile(file: File | undefined) {
    if (!file) {
      return;
    }
    await run(async () => {
      const draftId = await ensureDraft();
      const contentBase64 = await readFileAsBase64(file);
      await attachSessionSource(draftId, {
        filename: file.name,
        mimeType: file.type || undefined,
        contentBase64,
      });
      await refresh(draftId);
      setNotice("File attached to this session. Process and index it before starting.");
    });
  }

  const failedSources = sessionSources.filter((source) => source.status === "failed");

  return (
    <div className="ios-scroll">
      <Text className="footnote" mb="sm">
        Prepare a saved draft before the call. Preparation never starts audio
        capture. Materials are treated as untrusted reference data.
      </Text>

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
            <input
              type="file"
              accept=".pdf,.docx,.md,.markdown,.txt,application/pdf,text/plain,text/markdown"
              disabled={disabled || busy}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                void onFile(file);
              }}
            />
            {error ? (
              <Text size="sm" c="red" mt="xs">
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
            <Select
              label="Existing knowledge"
              variant="unstyled"
              placeholder={library.length ? "Select a library source" : "No library sources yet"}
              data={library
                .filter(
                  (source) =>
                    !sessionSources.some((attached) => attached.id === source.id),
                )
                .map((source) => ({ value: source.id, label: source.title }))}
              value={existingId}
              disabled={disabled || busy}
              onChange={setExistingId}
            />
            <Button
              mt="xs"
              radius="xl"
              disabled={disabled || busy || !existingId}
              onClick={() => {
                void run(async () => {
                  if (!existingId) {
                    return;
                  }
                  const draftId = await ensureDraft();
                  await attachSessionSource(draftId, { sourceId: existingId });
                  setExistingId(null);
                  await refresh(draftId);
                });
              }}
            >
              Add to this session
            </Button>
          </div>
        </div>
      </div>

      <div className="ios-section">
        <div className="section-label">Session sources</div>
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
                  {source.status}
                  {source.fetchedAt ? ` · fetched ${source.fetchedAt}` : ""}
                  {source.sourceUrl ? ` · ${source.sourceUrl}` : ""}
                  {source.errorMessage ? ` · ${source.errorMessage}` : ""}
                </Text>
                <Button
                  mt="xs"
                  radius="xl"
                  variant="light"
                  disabled={disabled || busy}
                  onClick={() => {
                    void run(async () => {
                      if (!prep.draftId) {
                        return;
                      }
                      try {
                        await indexSessionSource(prep.draftId, source.id);
                      } catch {
                        // The source card shows the failed status and error.
                      } finally {
                        await refresh(prep.draftId);
                      }
                    });
                  }}
                >
                  {source.status === "failed" ? "Retry" : "Process and index"}
                </Button>
                <Button
                  mt="xs"
                  ml="xs"
                  radius="xl"
                  variant="subtle"
                  color="red"
                  disabled={disabled || busy}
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

      <Button
        fullWidth
        radius="xl"
        disabled={disabled || busy || !prep.draftId}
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
        <Text size="sm" c="teal" mt="sm">
          {notice}
        </Text>
      ) : null}
      {error ? (
        <Text size="sm" c="red" mt="sm">
          {error}
        </Text>
      ) : null}
    </div>
  );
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
    recordAudio: prep.recordAudio,
    proceedWithoutFailedSources: prep.proceedWithoutFailedSources,
    proceedWithoutContext: prep.proceedWithoutContext,
  };
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("The file could not be read."));
    reader.onload = () => {
      const result = String(reader.result ?? "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}
