import { Controller, Get } from "@nestjs/common";
import { CredentialStore } from "./settings/credential-store";

@Controller()
export class HealthController {
  constructor(private readonly credentials: CredentialStore) {}

  @Get("/health")
  async health() {
    await this.credentials.load();
    let transcriptionProvider = "unavailable";
    try {
      transcriptionProvider = this.credentials.resolveEnvironmentProvider().name;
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
