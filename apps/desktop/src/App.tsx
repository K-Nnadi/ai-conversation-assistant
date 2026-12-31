import {
  Badge,
  Button,
  Group,
  ScrollArea,
  Select,
  Slider,
  Stack,
  Switch,
  Text,
  Title,
  useMantineColorScheme,
} from "@mantine/core";
import { clampMeter } from "@conversation-assistant/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  drainPcmFrames,
  getCaptureSnapshot,
  listOutputDevices,
  onCaptureUpdate,
  pauseCapture,
  resumeCapture,
  startCapture,
  stopCapture,
  type CaptureSnapshot,
  type OutputDevice,
} from "./capture";
import { SessionClient } from "./session-client";
import {
  applySessionEvent,
  emptyTranscriptState,
  resetTranscriptState,
  type TranscriptViewState,
} from "./transcript";

const idleSnapshot: CaptureSnapshot = {
  status: "idle",
  deviceId: null,
  deviceName: null,
  rms: 0,
  peak: 0,
  framesCaptured: 0,
  overruns: 0,
  pcmOverruns: 0,
  sampleRate: 16000,
  error: null,
};

function statusColor(status: CaptureSnapshot["status"]): string {
  switch (status) {
    case "capturing":
      return "teal";
    case "paused":
      return "yellow";
    case "error":
      return "red";
    default:
      return "gray";
  }
}

export function App() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const [opacity, setOpacity] = useState(92);
  const [devices, setDevices] = useState<OutputDevice[]>([]);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<CaptureSnapshot>(idleSnapshot);
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [saveHistory, setSaveHistory] = useState(false);
  const [transcript, setTranscript] = useState<TranscriptViewState>(emptyTranscriptState);
  const [linkStatus, setLinkStatus] = useState("offline");
  const [sessionError, setSessionError] = useState<string | null>(null);
  const clientRef = useRef<SessionClient | null>(null);
  const pumpRef = useRef<number | null>(null);

  async function refreshDevices() {
    const listed = await listOutputDevices();
    setDevices(listed);
    setDeviceId((current) => {
      if (current && listed.some((device) => device.id === current)) {
        return current;
      }
      return listed.find((device) => device.isDefault)?.id ?? listed[0]?.id ?? null;
    });
  }

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void (async () => {
      try {
        await refreshDevices();
        setSnapshot(await getCaptureSnapshot());
        unlisten = await onCaptureUpdate(setSnapshot);
      } catch (error) {
        setSnapshot({
          ...idleSnapshot,
          status: "error",
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return () => {
      unlisten?.();
      stopPump();
      void clientRef.current?.end(false);
    };
  }, []);

  const meterWidth = useMemo(
    () => `${Math.round(clampMeter(snapshot.peak) * 100)}%`,
    [snapshot.peak],
  );

  function stopPump() {
    if (pumpRef.current !== null) {
      window.clearInterval(pumpRef.current);
      pumpRef.current = null;
    }
  }

  function startPump() {
    stopPump();
    pumpRef.current = window.setInterval(() => {
      void (async () => {
        const frames = await drainPcmFrames();
        for (const frame of frames) {
          clientRef.current?.sendPcm(frame.pcmBase64);
        }
      })();
    }, 80);
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setSessionError(null);
    try {
      await action();
    } catch (error) {
      setSessionError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleStart() {
    await run(async () => {
      setTranscript(resetTranscriptState());
      setSessionError(null);
      const client = new SessionClient(
        (event) => {
          setTranscript((current) => applySessionEvent(current, event));
        },
        setLinkStatus,
      );
      clientRef.current = client;
      await client.createAndStart({
        mode: "technical_qa",
        history: saveHistory ? "save" : "discard",
        sourceLanguage: "auto",
        readingLanguage: "en",
        answerLanguage: "en",
        translationMode: "off",
        knowledgeSourceIds: [],
        captureConsent: {
          systemAudio: true,
          microphone: false,
          acknowledgedAt: new Date().toISOString(),
        },
      });
      setSnapshot(await startCapture(deviceId ?? undefined));
      startPump();
    });
  }

  async function handlePauseOrResume() {
    await run(async () => {
      if (snapshot.status === "paused") {
        await clientRef.current?.resume();
        setSnapshot(await resumeCapture());
        startPump();
      } else {
        stopPump();
        setSnapshot(await pauseCapture());
        await clientRef.current?.pause();
      }
    });
  }

  async function handleStop() {
    await run(async () => {
      stopPump();
      setSnapshot(await stopCapture());
      await clientRef.current?.end(saveHistory);
      clientRef.current = null;
      setLinkStatus("offline");
    });
  }

  const capturing = snapshot.status === "capturing";
  const paused = snapshot.status === "paused";
  const active = capturing || paused;

  return (
    <div className="overlay-shell">
      <div
        className="overlay-card"
        style={{
          opacity: opacity / 100,
          background:
            colorScheme === "dark"
              ? "rgba(16, 22, 30, 0.92)"
              : "rgba(248, 250, 252, 0.94)",
          color: colorScheme === "dark" ? "#f4f7fb" : "#12202e",
        }}
      >
        <Group
          justify="space-between"
          px="md"
          py="sm"
          className="drag-region"
          data-tauri-drag-region
        >
          <div data-tauri-drag-region>
            <Title order={4} data-tauri-drag-region>
              Conversation Assistant
            </Title>
            <Text size="xs" c="dimmed" data-tauri-drag-region>
              Authorised system-audio capture
            </Text>
          </div>
          <Badge color={statusColor(snapshot.status)} variant="filled">
            {snapshot.status}
          </Badge>
        </Group>

        <Stack gap="sm" px="md" pb="md" style={{ flex: 1, minHeight: 0 }}>
          <Text size="sm">
            Capture starts only after you confirm permission and press Start.
            Audio is streamed for live transcription and is not written to disk.
          </Text>

          <Select
            label="Output device"
            placeholder={devices.length ? "Select a device" : "No output devices"}
            data={devices.map((device) => ({
              value: device.id,
              label: device.isDefault ? `${device.name} (default)` : device.name,
            }))}
            value={deviceId}
            onChange={(value) => {
              if (value) {
                setDeviceId(value);
              }
            }}
            disabled={active || devices.length === 0}
            searchable
            onDropdownOpen={() => {
              void refreshDevices();
            }}
          />
          {devices.length === 0 ? (
            <Text size="sm" c="orange">
              No output device is available. Windows needs a playback endpoint
              before loopback capture can start.
            </Text>
          ) : null}

          <div>
            <Group justify="space-between" mb={6}>
              <Text size="sm">Live level</Text>
              <Text size="xs" c="dimmed">
                peak {snapshot.peak.toFixed(3)} · rms {snapshot.rms.toFixed(3)}
              </Text>
            </Group>
            <div className="meter-track">
              <div className="meter-fill" style={{ width: meterWidth }} />
            </div>
          </div>

          <div className="transcript-panel">
            <Group justify="space-between" mb={6}>
              <Text size="sm">Live transcript</Text>
              <Text size="xs" c="dimmed">
                {linkStatus}
                {transcript.usageAudioMs
                  ? ` · ${(transcript.usageAudioMs / 1000).toFixed(1)}s`
                  : ""}
              </Text>
            </Group>
            <ScrollArea className="transcript-scroll" type="auto">
              {transcript.lines.length === 0 && !transcript.partial ? (
                <Text size="sm" c="dimmed">
                  {capturing
                    ? "Listening for speech…"
                    : "Start a session to see partial and final transcript lines."}
                </Text>
              ) : null}
              {transcript.lines.map((line) => (
                <Text key={line.segmentId} size="sm" className="transcript-final">
                  {line.text}
                </Text>
              ))}
              {transcript.partial ? (
                <Text size="sm" c="dimmed" fs="italic" className="transcript-partial">
                  {transcript.partial.text}
                </Text>
              ) : null}
            </ScrollArea>
          </div>

          <div>
            <Text size="sm" mb={6}>
              Overlay opacity
            </Text>
            <Slider
              min={40}
              max={100}
              value={opacity}
              onChange={setOpacity}
              label={(value) => `${value}%`}
            />
          </div>

          <Switch
            label="I have permission to capture this conversation audio"
            checked={consent}
            onChange={(event) => setConsent(event.currentTarget.checked)}
            disabled={active}
          />
          <Switch
            label="Save transcript history for this session"
            checked={saveHistory}
            onChange={(event) => setSaveHistory(event.currentTarget.checked)}
            disabled={active}
          />
          <Switch
            label="Dark theme"
            checked={colorScheme === "dark"}
            onChange={(event) =>
              setColorScheme(event.currentTarget.checked ? "dark" : "light")
            }
          />

          <Group grow>
            <Button
              onClick={() => {
                void handleStart();
              }}
              disabled={!consent || busy || capturing || paused || devices.length === 0}
            >
              Start
            </Button>
            <Button
              variant="light"
              onClick={() => {
                void handlePauseOrResume();
              }}
              disabled={busy || (!capturing && !paused)}
            >
              {paused ? "Resume" : "Pause"}
            </Button>
            <Button
              color="red"
              onClick={() => {
                void handleStop();
              }}
              disabled={busy || snapshot.status === "idle"}
            >
              Stop
            </Button>
          </Group>

          <Text size="xs" c="dimmed">
            Frames {snapshot.framesCaptured} · queue overruns {snapshot.overruns}
            {snapshot.pcmOverruns ? ` · pcm drops ${snapshot.pcmOverruns}` : ""}
            {snapshot.deviceName ? ` · ${snapshot.deviceName}` : ""}
          </Text>
          {snapshot.error ? (
            <Text size="sm" c="red">
              {snapshot.error}
            </Text>
          ) : null}
          {sessionError ? (
            <Text size="sm" c="red">
              {sessionError}
            </Text>
          ) : null}
          {transcript.error ? (
            <Text size="sm" c="red">
              {transcript.error}
            </Text>
          ) : null}
        </Stack>
      </div>
    </div>
  );
}
