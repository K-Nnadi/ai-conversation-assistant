import { Module, type DynamicModule } from "@nestjs/common";
import { AuthController } from "./auth/auth.controller";
import { HealthController } from "./health.controller";
import { SessionHub } from "./sessions/session-hub";
import { SessionsController } from "./sessions/sessions.controller";
import { CredentialStore } from "./settings/credential-store";
import { SettingsController } from "./settings/settings.controller";

@Module({})
export class AppModule {
  static register(
    sessions: SessionHub,
    credentials: CredentialStore,
  ): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        HealthController,
        AuthController,
        SessionsController,
        SettingsController,
      ],
      providers: [
        { provide: SessionHub, useValue: sessions },
        { provide: CredentialStore, useValue: credentials },
      ],
    };
  }
}
