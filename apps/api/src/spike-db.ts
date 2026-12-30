import "reflect-metadata";
import { DataSource } from "typeorm";

const databaseUrl =
  process.env.DATABASE_URL ??
  "postgres://postgres:postgres@127.0.0.1:5432/conversation_assistant";

async function main() {
  const dataSource = new DataSource({
    type: "postgres",
    url: databaseUrl,
    synchronize: false,
  });

  await dataSource.initialize();
  const rows = await dataSource.query("select 1 as ok");
  console.log("TypeORM/PostgreSQL spike ok", rows);
  await dataSource.destroy();
}

main().catch((error: unknown) => {
  console.error("TypeORM/PostgreSQL spike failed");
  console.error(error);
  process.exit(1);
});
