import "reflect-metadata";
import { mergeProviderEnv } from "@conversation-assistant/ai";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { AppModule } from "./app.module";
import { EntitlementService } from "./billing/entitlement-service";
import { PostgresEntitlementStore } from "./billing/entitlement-store";
import { LiveStripeGateway } from "./billing/stripe-gateway";
import { assertLocalApiConfig } from "./config";
import { createDataSource } from "./db/data-source";
import { migrate } from "./db/migrate";
import { HistoryService } from "./history/history-service";
import { PostgresHistoryStore } from "./history/history-store";
import { KnowledgeService } from "./knowledge/knowledge-service";
import { PostgresKnowledgeStore } from "./knowledge/knowledge-store";
import { attachRealtime } from "./realtime/attach-realtime";
import { SessionHub } from "./sessions/session-hub";
import { CredentialStore } from "./settings/credential-store";

async function bootstrap() {
  const config = assertLocalApiConfig();
  await migrate(config.databaseUrl);
  const dataSource = createDataSource(config.databaseUrl);
  await dataSource.initialize();
  const credentials = new CredentialStore();
  await credentials.load();
  const knowledge = new KnowledgeService(
    new PostgresKnowledgeStore(dataSource),
    dataSource,
  );
  const history = new HistoryService(new PostgresHistoryStore(dataSource));
  const billingStore = new PostgresEntitlementStore(dataSource);
  const entitlements = new EntitlementService(billingStore);
  const stripe = new LiveStripeGateway();
  const sessions = new SessionHub(
    dataSource,
    (userId) => credentials.resolveProvider(userId),
    (userId) => credentials.resolveAnswerProvider(userId),
    {
      knowledge: {
        assertReady: (userId, sourceIds, proceedWithoutFailed) =>
          knowledge.assertReady(userId, sourceIds, proceedWithoutFailed),
        retrieve: (userId, sourceIds, query, limit) =>
          knowledge.retrieve(userId, sourceIds, query, limit),
        retrieveHits: (userId, sourceIds, query, limit) =>
          knowledge.retrieveHits(userId, sourceIds, query, limit),
        freezeVersions: (userId, sessionId, sourceIds) =>
          knowledge.freezeVersions(userId, sessionId, sourceIds),
      },
      history: {
        saveRecording: (sessionId, mimeType, bytes) =>
          history.saveRecording(sessionId, mimeType, bytes),
        deleteRecording: (sessionId) => history.deleteRecording(sessionId),
        saveSummary: (sessionId, summary) => history.saveSummary(sessionId, summary),
        saveReview: (sessionId, review) => history.saveReview(sessionId, review),
      },
      openaiKey: (userId) =>
        mergeProviderEnv(credentials.savedSettings(userId)).OPENAI_API_KEY?.trim() ||
        null,
    },
    entitlements,
  );
  await sessions.hydrateDrafts();

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.register(
      sessions,
      credentials,
      knowledge,
      history,
      entitlements,
      billingStore,
      stripe,
    ),
    new FastifyAdapter({ bodyLimit: 16 * 1024 * 1024 }),
    { rawBody: true },
  );
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["content-type", "authorization", "stripe-signature"],
  });

  await app.listen(config.port, config.host);
  attachRealtime(app.getHttpServer(), sessions);
  console.log(
    `API listening on http://${config.host}:${config.port} (development auth)`,
  );
}

void bootstrap();
