import { Body, Controller, Post } from "@nestjs/common";
import { loadConfig } from "../config";
import { issueDevToken } from "./dev-auth";

@Controller("/v1/auth")
export class AuthController {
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
