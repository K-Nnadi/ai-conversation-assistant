import { Body, Controller, Get, Post } from "@nestjs/common";
import { loadConfig } from "../config";
import { issueDevToken } from "./dev-auth";
import { firebaseCredentialsConfigured } from "./firebase-config";

@Controller("/v1/auth")
export class AuthController {
  @Get()
  status() {
    const firebase = firebaseCredentialsConfigured();
    return {
      development: true,
      firebase,
      mode: firebase ? "firebase" : "development",
      message: firebase
        ? "Firebase credentials are configured on the API."
        : "Firebase credentials are not configured. Sign in with the development account.",
    };
  }

  @Post("/dev")
  login(@Body() body: { displayName?: string; userId?: string }) {
    const user = {
      id: body.userId?.trim() || "dev-user",
      displayName: body.displayName?.trim() || "Developer",
    };
    const token = issueDevToken(user, loadConfig().devAuthSecret);
    return { token, user, mode: "development" };
  }
}
