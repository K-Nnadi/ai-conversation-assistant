import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { logDesktopError } from "./session-log";

export type CaptureStatus = "idle" | "capturing" | "paused" | "error";

export interface OutputDevice {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface CaptureSnapshot {
  status: CaptureStatus;
  deviceId: string | null;
  deviceName: string | null;
  rms: number;
  peak: number;
  framesCaptured: number;
  overruns: number;
  pcmOverruns: number;
  sampleRate: number;
  error: string | null;
}

export interface PcmChunk {
  sampleRate: number;
  channels: number;
  encoding: string;
  pcmBase64: string;
}

export function listOutputDevices(): Promise<OutputDevice[]> {
  return invoke("list_output_devices");
}

export function startCapture(deviceId?: string): Promise<CaptureSnapshot> {
  return invoke("start_capture", { deviceId: deviceId ?? null });
}

export function pauseCapture(): Promise<CaptureSnapshot> {
  return invoke("pause_capture");
}

export function resumeCapture(): Promise<CaptureSnapshot> {
  return invoke("resume_capture");
}

export function stopCapture(): Promise<CaptureSnapshot> {
  return invoke("stop_capture");
}

export function getCaptureSnapshot(): Promise<CaptureSnapshot> {
  return invoke("get_capture_snapshot");
}

export function drainPcmFrames(): Promise<PcmChunk[]> {
  return invoke("drain_pcm_frames");
}

export function onCaptureUpdate(
  handler: (snapshot: CaptureSnapshot) => void,
): Promise<UnlistenFn> {
  return listen<CaptureSnapshot>("capture-update", (event) => {
    handler(event.payload);
  });
}

export async function closeOverlay(): Promise<void> {
  try {
    await stopCapture();
  } catch (error) {
    logDesktopError("stop capture on close failed", { error });
    // Idle or already stopped; still close the window.
  }
  await getCurrentWindow().close();
}
