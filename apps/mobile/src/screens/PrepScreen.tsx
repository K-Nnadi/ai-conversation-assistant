import {
  SESSION_MODE_LABELS,
  type SessionMode,
} from "@conversation-assistant/shared";
import * as DocumentPicker from "expo-document-picker";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { describeApiFailure, sanitizeProviderError } from "../api-errors";
import {
  attachSessionSource,
  createDraft,
  detachSessionSource,
  getReadiness,
  getSession,
  indexSessionSource,
  listKnowledge,
  listSessionSources,
  markReady,
  updateDraft,
  type PublicKnowledgeSource,
  type ReadinessItem,
} from "../api";
import { colors, styles } from "../theme";

interface PrepScreenProps {
  draftId?: number;
  onBack: () => void;
}

const MODES = Object.keys(SESSION_MODE_LABELS) as SessionMode[];

export function PrepScreen({ draftId, onBack }: PrepScreenProps) {
  const [id, setId] = useState<number | null>(draftId ?? null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [mode, setMode] = useState<SessionMode>("technical_qa");
  const [sourceLanguage, setSourceLanguage] = useState("auto");
  const [readingLanguage, setReadingLanguage] = useState("en");
  const [answerLanguage, setAnswerLanguage] = useState("en");
  const [translationMode, setTranslationMode] = useState<"off" | "questions" | "full">(
    "off",
  );
  const [saveHistory, setSaveHistory] = useState(false);
  const [recordAudio, setRecordAudio] = useState(false);
  const [proceedWithoutFailedSources, setProceedWithoutFailedSources] =
    useState(false);
  const [url, setUrl] = useState("");
  const [library, setLibrary] = useState<PublicKnowledgeSource[]>([]);
  const [sources, setSources] = useState<PublicKnowledgeSource[]>([]);
  const [readiness, setReadiness] = useState<ReadinessItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);

  function draftBody() {
    return {
      mode,
      history: saveHistory ? "save" : "discard",
      name,
      description,
      sourceLanguage,
      readingLanguage,
      answerLanguage,
      translationMode,
      recordAudio,
      proceedWithoutFailedSources,
    };
  }

  async function ensureDraft(): Promise<number> {
    if (id) {
      await updateDraft(id, draftBody());
      return id;
    }
    const created = await createDraft(draftBody());
    setId(created.id);
    setName(created.config.name);
    return created.id;
  }

  async function refresh(nextId: number) {
    const [listed, attached, check] = await Promise.all([
      listKnowledge(),
      listSessionSources(nextId),
      getReadiness(nextId),
    ]);
    setLibrary(listed.sources);
    setSources(attached.sources);
    setReadiness(check.items);
  }

  useEffect(() => {
    void (async () => {
      try {
        if (draftId) {
          const existing = await getSession(draftId);
          setId(existing.id);
          setName(existing.config.name);
          setDescription(existing.config.description);
          setMode(existing.config.mode as SessionMode);
          setSourceLanguage(existing.config.sourceLanguage);
          setReadingLanguage(existing.config.readingLanguage);
          setAnswerLanguage(existing.config.answerLanguage);
          setTranslationMode(existing.config.translationMode);
          setSaveHistory(existing.config.history === "save");
          setRecordAudio(existing.config.recordAudio);
          setProceedWithoutFailedSources(
            existing.config.proceedWithoutFailedSources,
          );
          await refresh(existing.id);
          return;
        }
        const createdId = await ensureDraft();
        await refresh(createdId);
      } catch (loadError) {
        setError(describeApiFailure(loadError));
      } finally {
        setLoading(false);
      }
    })();
    // Create or resume a saved draft. Preparation never starts capture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftId]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (actionError) {
      setError(describeApiFailure(actionError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Pressable onPress={onBack}>
        <Text style={{ color: colors.accent }}>Back</Text>
      </Pressable>
      <Text style={styles.title}>Prepare session</Text>
      <Text style={styles.subtitle}>
        Save a named draft, attach documents or URLs, and review readiness.
        Preparation never starts audio capture, and this phone still does not use
        the microphone.
      </Text>
      {loading ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <ActivityIndicator color={colors.accent} />
          <Text style={styles.muted}>Loading this draft…</Text>
        </View>
      ) : null}
      {busy && !loading ? (
        <Text style={styles.muted}>Saving changes…</Text>
      ) : null}
      {error ? (
        <View style={styles.banner}>
          <Text style={styles.dangerText}>{error}</Text>
        </View>
      ) : null}
      {notice ? <Text style={styles.muted}>{notice}</Text> : null}

      <Text style={styles.label}>Name</Text>
      <TextInput
        style={styles.input}
        value={name}
        placeholder="Leave blank to generate a title"
        placeholderTextColor={colors.muted}
        onChangeText={setName}
        onBlur={() => {
          void run(async () => {
            const nextId = await ensureDraft();
            await refresh(nextId);
          });
        }}
      />
      <Text style={styles.label}>Description</Text>
      <TextInput
        style={[styles.input, { minHeight: 80 }]}
        value={description}
        multiline
        onChangeText={setDescription}
        onBlur={() => {
          void run(async () => {
            const nextId = await ensureDraft();
            await refresh(nextId);
          });
        }}
      />

      <Text style={styles.label}>Mode</Text>
      <View style={styles.row}>
        {MODES.map((value) => (
          <Pressable
            key={value}
            style={mode === value ? styles.button : styles.secondaryButton}
            onPress={() => {
              setMode(value);
              void run(async () => {
                const nextId = await ensureDraft();
                await updateDraft(nextId, { ...draftBody(), mode: value });
                await refresh(nextId);
              });
            }}
          >
            <Text
              style={mode === value ? styles.buttonText : styles.secondaryButtonText}
            >
              {SESSION_MODE_LABELS[value]}
            </Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.label}>Spoken language</Text>
      <TextInput
        style={styles.input}
        value={sourceLanguage}
        onChangeText={setSourceLanguage}
      />
      <Text style={styles.label}>Translated transcript language</Text>
      <TextInput
        style={styles.input}
        value={readingLanguage}
        onChangeText={setReadingLanguage}
      />
      <Text style={styles.label}>Answer language</Text>
      <TextInput
        style={styles.input}
        value={answerLanguage}
        onChangeText={setAnswerLanguage}
      />
      <Text style={styles.label}>Translation mode</Text>
      <View style={styles.row}>
        {(["off", "questions", "full"] as const).map((value) => (
          <Pressable
            key={value}
            style={
              translationMode === value ? styles.button : styles.secondaryButton
            }
            onPress={() => setTranslationMode(value)}
          >
            <Text
              style={
                translationMode === value
                  ? styles.buttonText
                  : styles.secondaryButtonText
              }
            >
              {value}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.muted}>
        Translation can be selected here. Live translation appears when those
        events exist.
      </Text>

      <View style={styles.card}>
        <Text style={styles.body}>Save transcript history</Text>
        <Switch value={saveHistory} onValueChange={setSaveHistory} />
        <Text style={styles.body}>Keep a recording of this session</Text>
        <Switch value={recordAudio} onValueChange={setRecordAudio} />
        <Text style={styles.muted}>
          Recording stays off unless you enable it. Raw audio is not stored by
          default.
        </Text>
      </View>

      <Pressable
        style={styles.button}
        disabled={busy}
        onPress={() => {
          void run(async () => {
            const picked = await DocumentPicker.getDocumentAsync({
              type: [
                "application/pdf",
                "text/plain",
                "text/markdown",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
              ],
              copyToCacheDirectory: true,
            });
            if (picked.canceled || !picked.assets[0]) {
              return;
            }
            const asset = picked.assets[0];
            const nextId = await ensureDraft();
            await attachSessionSource(nextId, {
              filename: asset.name,
              mimeType: asset.mimeType,
              contentBase64: await uriToBase64(asset.uri),
            });
            await refresh(nextId);
            setNotice("File attached. Process and index it before starting.");
          });
        }}
      >
        <Text style={styles.buttonText}>Attach a document</Text>
      </Pressable>

      <Text style={styles.label}>Reference URL</Text>
      <TextInput
        style={styles.input}
        value={url}
        autoCapitalize="none"
        placeholder="https://"
        placeholderTextColor={colors.muted}
        onChangeText={setUrl}
      />
      <Pressable
        style={styles.secondaryButton}
        disabled={busy || !url.trim()}
        onPress={() => {
          void run(async () => {
            const nextId = await ensureDraft();
            await attachSessionSource(nextId, { url: url.trim() });
            setUrl("");
            await refresh(nextId);
            setNotice("URL attached. It is fetched only if the page is accessible.");
          });
        }}
      >
        <Text style={styles.secondaryButtonText}>Add URL</Text>
      </Pressable>

      <View style={styles.card}>
        <Text style={styles.label}>Existing knowledge</Text>
        {library.length === 0 ? (
          <Text style={styles.muted}>No library sources yet.</Text>
        ) : (
          library
            .filter((source) => !sources.some((attached) => attached.id === source.id))
            .map((source) => (
              <Pressable
                key={source.id}
                style={styles.secondaryButton}
                onPress={() => {
                  void run(async () => {
                    const nextId = await ensureDraft();
                    await attachSessionSource(nextId, { sourceId: source.id });
                    await refresh(nextId);
                  });
                }}
              >
                <Text style={styles.secondaryButtonText}>Add {source.title}</Text>
              </Pressable>
            ))
        )}
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>Session sources</Text>
        {sources.length === 0 ? (
          <Text style={styles.muted}>No sources attached to this session yet.</Text>
        ) : (
          sources.map((source) => (
            <View key={source.id} style={{ gap: 6 }}>
              <Text style={styles.body}>{source.title}</Text>
              <Text style={source.status === "failed" ? styles.dangerText : styles.muted}>
                {source.status}
                {source.errorMessage
                  ? ` · ${sanitizeProviderError(source.errorMessage)}`
                  : ""}
              </Text>
              <Pressable
                style={styles.secondaryButton}
                onPress={() => {
                  void run(async () => {
                    if (!id) {
                      return;
                    }
                    try {
                      await indexSessionSource(id, source.id);
                    } finally {
                      await refresh(id);
                    }
                  });
                }}
              >
                <Text style={styles.secondaryButtonText}>
                  {source.status === "failed" ? "Retry" : "Process and index"}
                </Text>
              </Pressable>
              <Pressable
                style={styles.secondaryButton}
                onPress={() => {
                  void run(async () => {
                    if (!id) {
                      return;
                    }
                    await detachSessionSource(id, source.id);
                    await refresh(id);
                  });
                }}
              >
                <Text style={styles.secondaryButtonText}>Remove</Text>
              </Pressable>
            </View>
          ))
        )}
      </View>

      {sources.some((source) => source.status === "failed") ? (
        <View style={styles.card}>
          <Text style={styles.body}>Proceed without failed sources</Text>
          <Switch
            value={proceedWithoutFailedSources}
            onValueChange={setProceedWithoutFailedSources}
          />
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.label}>Readiness</Text>
        {readiness.length === 0 ? (
          <Text style={styles.muted}>Readiness appears after the draft is saved.</Text>
        ) : (
          readiness.map((item) => (
            <Text key={item.id} style={styles.muted}>
              {item.ok ? "Ready" : "Needs attention"} · {item.label}: {item.detail}
            </Text>
          ))
        )}
      </View>

      <Pressable
        style={styles.button}
        disabled={busy || !id}
        onPress={() => {
          void run(async () => {
            if (!id) {
              return;
            }
            await updateDraft(id, draftBody());
            await markReady(id);
            await refresh(id);
            setNotice("Draft is ready. Start capture from the desktop overlay.");
          });
        }}
      >
        <Text style={styles.buttonText}>Mark ready</Text>
      </Pressable>
    </ScrollView>
  );
}

async function uriToBase64(uri: string): Promise<string> {
  const response = await fetch(uri);
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}
