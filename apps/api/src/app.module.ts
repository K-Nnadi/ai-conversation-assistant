import { Module, type DynamicModule } from "@nestjs/common";
import { AuthController } from "./auth/auth.controller";
import { BillingController } from "./billing/billing.controller";
import { EntitlementService } from "./billing/entitlement-service";
import type { EntitlementStore } from "./billing/entitlement-store";
import type { StripeGateway } from "./billing/types";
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
    entitlements: EntitlementService,
    billingStore: EntitlementStore,
    stripe: StripeGateway,
  ): DynamicModule {
    return {
      module: AppModule,
      controllers: [
        HealthController,
        AuthController,
        SessionsController,
        SettingsController,
        BillingController,
      ],
      providers: [
        { provide: SessionHub, useValue: sessions },
        { provide: CredentialStore, useValue: credentials },
        { provide: EntitlementService, useValue: entitlements },
        { provide: "ENTITLEMENT_STORE", useValue: billingStore },
        { provide: "STRIPE_GATEWAY", useValue: stripe },
      ],
    };
  }
}
