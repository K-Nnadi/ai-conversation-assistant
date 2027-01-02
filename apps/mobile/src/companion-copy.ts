import type { ConnectionState } from "./companion-client";
import { LOCAL_API_UNREACHABLE } from "./api-errors";
import type { DesktopCaptureStatus } from "./live-state";

export const PHONE_NOT_LISTENING =
  "This phone follows the desktop session. It is not listening and does not use the microphone.";

export function connectionLabel(status: ConnectionState): string {
  switch (status) {
    case "connected":
      return "Connected to the local API";
    case "connecting":
      return "Connecting to the local API";
    case "reconnecting":
      return "Reconnecting. Live updates may be behind. This phone is still not listening.";
    case "unauthorized":
      return "Sign-in required. Sign in again on this machine.";
    case "offline":
      return LOCAL_API_UNREACHABLE;
    default:
      return "Not connected";
  }
}

export function liveDesktopStatusLabel(
  connection: ConnectionState,
  desktopStatus: DesktopCaptureStatus,
): string {
  if (connection !== "connected") {
    if (desktopStatus === "capturing" || desktopStatus === "paused") {
      return "Last known desktop status may be stale until the companion reconnects.";
    }
    return "Desktop capture status is unknown until the companion connects.";
  }
  switch (desktopStatus) {
    case "capturing":
      return "Desktop capture is active. This phone is not listening.";
    case "paused":
      return "Desktop capture is paused. This phone is not listening.";
    case "ended":
      return "Desktop session ended.";
    case "error":
      return "Desktop session reported an error.";
    default:
      return "Waiting for desktop capture status. This phone is not listening.";
  }
}

export function emptyTranscriptCopy(
  connection: ConnectionState,
  desktopStatus: DesktopCaptureStatus,
): string {
  if (connection !== "connected") {
    return "Transcript appears here after the companion connects to the local API.";
  }
  if (desktopStatus === "capturing") {
    return "Transcript appears here when the desktop session sends speech.";
  }
  return "Transcript appears here.";
}

export function emptyQuestionCopy(connection: ConnectionState): string {
  if (connection !== "connected") {
    return "Detected questions appear here after the companion connects.";
  }
  return "Detected questions appear here.";
}
