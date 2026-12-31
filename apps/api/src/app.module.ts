import { Module, type DynamicModule } from "@nestjs/common";
import { AuthController } from "./auth/auth.controller";
import { HealthController } from "./health.controller";
import { HistoryController } from "./history/history.controller";
import { HistoryService } from "./history/history-service";
import { KnowledgeController } from "./knowledge/knowledge.controller";
import { KnowledgeService } from "./knowledge/knowledge-service";
import { SessionHub } from "./sessions/session-hub";
import { SessionsController } from "./sessions/sessions.controller";
import { CredentialStore } from "./settings/credential-store";
import { SettingsController } from "./settings/settings.controller";

@Module({})
export class AppModule {
  static register(
    sessions: SessionHub,
    credentials: CredentialStore,
    knowledge: KnowledgeService,
    history: HistoryService,
  ): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        HealthController,
        AuthController,
        SessionsController,
        SettingsController,
        KnowledgeController,
        HistoryController,
      ],
      providers: [
        { provide: SessionHub, useValue: sessions },
        { provide: CredentialStore, useValue: credentials },
        { provide: KnowledgeService, useValue: knowledge },
        { provide: HistoryService, useValue: history },
      ],
    };
  }
}
