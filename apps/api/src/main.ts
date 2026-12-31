import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { AppModule } from "./app.module";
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
  const sessions = new SessionHub(
    dataSource,
    () => credentials.resolveProvider(),
    () => credentials.resolveAnswerProvider(),
  );

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.register(sessions, credentials),
    new FastifyAdapter(),
  );
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["content-type", "authorization"],
  });

  await app.listen(config.port, config.host);
  attachRealtime(app.getHttpServer(), sessions);
  console.log(
    `API listening on http://${config.host}:${config.port} (development auth)`,
  );
}

void bootstrap();
