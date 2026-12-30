import {
  Badge,
  Button,
  Group,
  Select,
  Slider,
  Stack,
  Switch,
  Text,
  Title,
  useMantineColorScheme,
} from "@mantine/core";
import { clampMeter } from "@conversation-assistant/shared";
import { useEffect, useMemo, useState } from "react";
import {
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

const idleSnapshot: CaptureSnapshot = {
  status: "idle",
  deviceId: null,
  deviceName: null,
  rms: 0,
  peak: 0,
  framesCaptured: 0,
  overruns: 0,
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
    };
  }, []);

  const meterWidth = useMemo(
    () => `${Math.round(clampMeter(snapshot.peak) * 100)}%`,
    [snapshot.peak],
  );

  async function run(action: () => Promise<CaptureSnapshot>) {
    setBusy(true);
    try {
      setSnapshot(await action());
    } catch (error) {
      setSnapshot((current) => ({
        ...current,
        status: "error",
        error: error instanceof Error ? error.message : String(error),
      }));
    } finally {
      setBusy(false);
    }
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

        <Stack gap="sm" px="md" pb="md" style={{ flex: 1 }}>
          <Text size="sm">
            Capture starts only after you confirm permission and press Start.
            Audio stays on this device and is not written to disk.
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
          <Button
            variant="subtle"
            size="compact-xs"
            onClick={() => {
              void refreshDevices();
            }}
            disabled={active}
          >
            Refresh devices
          </Button>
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
            label="Dark theme"
            checked={colorScheme === "dark"}
            onChange={(event) =>
              setColorScheme(event.currentTarget.checked ? "dark" : "light")
            }
          />

          <Group grow>
            <Button
              onClick={() => run(() => startCapture(deviceId ?? undefined))}
              disabled={!consent || busy || capturing || paused || devices.length === 0}
            >
              Start
            </Button>
            <Button
              variant="light"
              onClick={() => run(paused ? resumeCapture : pauseCapture)}
              disabled={busy || (!capturing && !paused)}
            >
              {paused ? "Resume" : "Pause"}
            </Button>
            <Button
              color="red"
              onClick={() => run(stopCapture)}
              disabled={busy || snapshot.status === "idle"}
            >
              Stop
            </Button>
          </Group>

          <Text size="xs" c="dimmed">
            Frames {snapshot.framesCaptured} · queue overruns {snapshot.overruns}
            {snapshot.deviceName ? ` · ${snapshot.deviceName}` : ""}
          </Text>
          {snapshot.error ? (
            <Text size="sm" c="red">
              {snapshot.error}
            </Text>
          ) : null}
        </Stack>
      </div>
    </div>
  );
}
