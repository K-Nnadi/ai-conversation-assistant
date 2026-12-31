export interface ApiConfig {
  port: number;
  host: string;
  databaseUrl: string;
  devAuthSecret: string;
  corsOrigins: string[];
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  return {
    port: Number(env.PORT ?? 3001),
    host: env.HOST ?? "127.0.0.1",
    databaseUrl:
      env.DATABASE_URL ??
      "postgres://postgres:postgres@127.0.0.1:5432/conversation_assistant",
    devAuthSecret: env.DEV_AUTH_SECRET ?? "dev-only-conversation-assistant",
    corsOrigins: (
      env.CORS_ORIGINS ??
      "http://localhost:1420,http://127.0.0.1:1420,https://tauri.localhost,http://tauri.localhost"
    )
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
  };
}
