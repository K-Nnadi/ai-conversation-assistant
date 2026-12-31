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

async function bootstrap() {
  const config = loadConfig();
  await migrate(config.databaseUrl);
  const dataSource = createDataSource(config.databaseUrl);
  await dataSource.initialize();
  const sessions = new SessionHub(dataSource);

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule.register(sessions),
    new FastifyAdapter(),
  );
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
  });

  await app.listen(config.port, config.host);
  attachRealtime(app.getHttpServer(), sessions);
  console.log(
    `API listening on http://${config.host}:${config.port} (development auth)`,
  );
}

void bootstrap();
