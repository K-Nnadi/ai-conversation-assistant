import { Controller, Get } from "@nestjs/common";

@Controller()
export class HealthController {
  @Get("/health")
  health() {
    return {
      status: "ok",
      service: "conversation-assistant-api",
      phase: "compatibility-spike",
    };
  }
}
