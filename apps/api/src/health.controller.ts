import { Controller, Get } from "@nestjs/common";
import { selectTranscriptionProvider } from "@conversation-assistant/ai";

@Controller()
export class HealthController {
  @Get("/health")
  health() {
    let transcriptionProvider = "unavailable";
    try {
      transcriptionProvider = selectTranscriptionProvider().name;
    } catch {
      transcriptionProvider = "unavailable";
    }
    return {
      status: "ok",
      service: "conversation-assistant-api",
      phase: "live-transcription",
      transcriptionProvider,
    };
  }
}
