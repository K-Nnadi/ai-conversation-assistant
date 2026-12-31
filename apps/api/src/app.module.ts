import { Module, type DynamicModule } from "@nestjs/common";
import { AuthController } from "./auth/auth.controller";
import { HealthController } from "./health.controller";
import { SessionHub } from "./sessions/session-hub";
import { SessionsController } from "./sessions/sessions.controller";

@Module({})
export class AppModule {
  static register(sessions: SessionHub): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, AuthController, SessionsController],
      providers: [{ provide: SessionHub, useValue: sessions }],
    };
  }
}
