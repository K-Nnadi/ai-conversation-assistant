import {
  Button,
  Group,
  PasswordInput,
  Select,
  Stack,
  Text,
} from "@mantine/core";
import { useEffect, useState } from "react";
import {
  clearTranscriptionKey,
  getTranscriptionSettings,
  saveTranscriptionSettings,
  type PublicTranscriptionSettings,
} from "./settings-client";

interface SettingsPanelProps {
  onClose: () => void;
}

export function SettingsPanel({ onClose }: SettingsPanelProps) {
  const [settings, setSettings] = useState<PublicTranscriptionSettings | null>(
    null,
  );
  const [provider, setProvider] =
    useState<PublicTranscriptionSettings["provider"]>("auto");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const current = await getTranscriptionSettings();
        setSettings(current);
        setProvider(current.provider);
      } catch (loadError) {
        setError(
          loadError instanceof Error ? loadError.message : String(loadError),
        );
      }
    })();
  }, []);

  async function save() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await saveTranscriptionSettings({
        provider,
        apiKey: apiKey.trim() || undefined,
      });
      setSettings(next);
      setProvider(next.provider);
      setApiKey("");
      setNotice("Saved on this machine.");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : String(saveError));
    } finally {
      setBusy(false);
    }
  }

  async function clear(slot: "deepgram" | "openai") {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await clearTranscriptionKey(slot);
      setSettings(next);
      setProvider(next.provider);
      setApiKey("");
      setNotice("Saved key cleared.");
    } catch (clearError) {
      setError(
        clearError instanceof Error ? clearError.message : String(clearError),
      );
    } finally {
      setBusy(false);
    }
  }

  const needsKey = provider === "deepgram" || provider === "openai";
  const currentKey =
    provider === "openai" ? settings?.openai : settings?.deepgram;

  return (
    <div className="ios-scroll">
      <Group justify="space-between" mb="sm">
        <Text className="nav-title" size="xl">
          Settings
        </Text>
        <Button variant="subtle" radius="xl" onClick={onClose}>
          Done
        </Button>
      </Group>
      <Text className="footnote" mb="md">
        Keys go to the local API and stay on this machine. This window only
        shows whether a key is set. Generated replies need an OpenAI key.
      </Text>

      <div className="ios-section">
        <div className="section-label">Transcription</div>
        <div className="grouped">
          <div className="grouped-row">
            <Select
              label="Provider"
              variant="unstyled"
              data={[
                { value: "auto", label: "Auto" },
                { value: "deepgram", label: "Deepgram" },
                { value: "openai", label: "OpenAI" },
                { value: "windows-speech", label: "Windows speech" },
              ]}
              value={provider}
              onChange={(value) => {
                if (
                  value === "auto" ||
                  value === "deepgram" ||
                  value === "openai" ||
                  value === "windows-speech"
                ) {
                  setProvider(value);
                  setApiKey("");
                }
              }}
            />
          </div>
          {needsKey ? (
            <div className="grouped-row">
              <PasswordInput
                label={`${provider === "openai" ? "OpenAI" : "Deepgram"} API key`}
                variant="unstyled"
                placeholder={
                  currentKey?.set ? `Key set ${currentKey.hint ?? ""}` : "Paste API key"
                }
                value={apiKey}
                onChange={(event) => setApiKey(event.currentTarget.value)}
              />
            </div>
          ) : null}
        </div>
        <Text className="footnote">
          {needsKey
            ? currentKey?.set
              ? `A ${currentKey.source} key is set${currentKey.hint ? ` (${currentKey.hint})` : ""}.`
              : "No key is saved for this provider."
            : "Auto tries Deepgram, then OpenAI, then local Windows speech."}
        </Text>
      </div>

      {settings ? (
        <Text className="footnote" mb="sm">
          Active transcription: {settings.activeProvider}. Replies use{" "}
          {settings.openai.set ? "the saved or environment OpenAI key" : "no OpenAI key yet"}.
        </Text>
      ) : !error ? (
        <Text className="footnote" mb="sm" role="status">
          Loading settings…
        </Text>
      ) : (
        <Text className="footnote" mb="sm" role="alert">
          Settings could not be loaded. You can still choose a provider and try
          Save.
        </Text>
      )}

      <Stack gap="xs">
        <Button radius="xl" onClick={() => void save()} loading={busy}>
          Save
        </Button>
        {needsKey ? (
          <Button
            variant="subtle"
            color="red"
            radius="xl"
            onClick={() => void clear(provider === "openai" ? "openai" : "deepgram")}
            disabled={busy || !currentKey?.set || currentKey.source !== "saved"}
            title={
              !currentKey?.set || currentKey.source !== "saved"
                ? "No saved key is available to clear."
                : "Clear the saved key"
            }
          >
            Clear saved key
          </Button>
        ) : null}
      </Stack>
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
