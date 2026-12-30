import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { AppModule } from "./app.module";

const port = Number(process.env.PORT ?? 3001);

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter(),
  );
  await app.listen(port, "127.0.0.1");
  console.log(`API compatibility spike listening on http://127.0.0.1:${port}`);
}

void bootstrap();
