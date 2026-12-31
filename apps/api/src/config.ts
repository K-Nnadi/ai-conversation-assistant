import {
  parseNetworkDetailsMode,
  type NetworkDetailsMode,
} from "@conversation-assistant/shared";

export interface ApiConfig {
  port: number;
  host: string;
  databaseUrl: string;
  devAuthSecret: string;
  corsOrigins: string[];
  networkDetails: NetworkDetailsMode;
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
      "http://localhost:1420,http://127.0.0.1:1420,https://tauri.localhost,http://tauri.localhost,http://localhost:8081,http://127.0.0.1:8081,http://localhost:19006,http://127.0.0.1:19006"
    )
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    networkDetails: parseNetworkDetailsMode(env.NETWORK_DETAILS),
  };
}
