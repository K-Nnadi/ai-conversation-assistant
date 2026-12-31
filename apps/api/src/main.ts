import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { AppModule } from "./app.module";
import { EntitlementService } from "./billing/entitlement-service";
import { PostgresEntitlementStore } from "./billing/entitlement-store";
import { LiveStripeGateway } from "./billing/stripe-gateway";
import { loadConfig } from "./config";
import { createDataSource } from "./db/data-source";
import { migrate } from "./db/migrate";
import { attachRealtime } from "./realtime/attach-realtime";
import { SessionHub } from "./sessions/session-hub";
import { CredentialStore } from "./settings/credential-store";

async function bootstrap() {
  const config = loadConfig();
  await migrate(config.databaseUrl);
  const dataSource = createDataSource(config.databaseUrl);
  await dataSource.initialize();
  const credentials = new CredentialStore();
  await credentials.load();
  const billingStore = new PostgresEntitlementStore(dataSource);
  const entitlements = new EntitlementService(billingStore);
  const stripe = new LiveStripeGateway();
  const sessions = new SessionHub(
    dataSource,
    () => credentials.resolveProvider(),
    () => credentials.resolveAnswerProvider(),
    entitlements,
  );

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.register(sessions, credentials, entitlements, billingStore, stripe),
    new FastifyAdapter(),
    { rawBody: true },
  );
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["content-type", "authorization", "stripe-signature"],
  });

  await app.listen(config.port, config.host);
  attachRealtime(app.getHttpServer(), sessions);
  console.log(
    `API listening on http://${config.host}:${config.port} (development auth)`,
  );
}

void bootstrap();
