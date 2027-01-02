import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Post,
  Req,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { loadConfig } from "../config";
import { RATE_LIMITS, enforceRateLimit, toRateLimitHttp } from "../rate-limit";
import { issueDevToken } from "./dev-auth";
import { firebaseCredentialsConfigured } from "./firebase-config";
import { isLoopbackAddress, readSocketAddress } from "./loopback";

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
  login(
    @Req() request: FastifyRequest,
    @Body() body: { displayName?: string; userId?: string },
  ) {
    try {
      const remoteAddress = readSocketAddress(request);
      if (!isLoopbackAddress(remoteAddress)) {
        throw new HttpException(
          "Development sign-in is available only from this machine.",
          HttpStatus.FORBIDDEN,
        );
      }
      enforceRateLimit(
        `login:${remoteAddress || "loopback"}`,
        RATE_LIMITS.login.limit,
        RATE_LIMITS.login.windowMs,
      );
      const user = {
        id: body.userId?.trim() || "dev-user",
        displayName: body.displayName?.trim() || "Developer",
      };
      const token = issueDevToken(user, loadConfig().devAuthSecret);
      return { token, user, mode: "development" };
    } catch (error) {
      const limited = toRateLimitHttp(error);
      if (limited) {
        throw limited;
      }
      throw error;
    }
  }
}
