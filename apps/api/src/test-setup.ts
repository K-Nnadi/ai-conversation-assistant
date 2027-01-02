import { DEFAULT_DEV_AUTH_SECRET } from "./auth/dev-auth-secret";

if (
  !process.env.DEV_AUTH_SECRET?.trim() ||
  process.env.DEV_AUTH_SECRET.trim() === DEFAULT_DEV_AUTH_SECRET
) {
  process.env.DEV_AUTH_SECRET = "test-dev-auth-secret-not-default";
}
