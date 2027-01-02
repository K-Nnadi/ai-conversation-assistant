import { HttpException, HttpStatus } from "@nestjs/common";
import { loadConfig } from "../config";
import { toRateLimitHttp } from "../rate-limit";
import { readBearerToken, verifyDevToken } from "./dev-auth";

export function requireUser(authorization: string | undefined) {
  try {
    return verifyDevToken(
      readBearerToken(authorization),
      loadConfig().devAuthSecret,
    );
  } catch {
    throw new HttpException("Unauthorized", HttpStatus.UNAUTHORIZED);
  }
}

export function toHttpError(error: unknown): HttpException {
  if (error instanceof HttpException) {
    return error;
  }
  const limited = toRateLimitHttp(error);
  if (limited) {
    return limited;
  }
  const message = error instanceof Error ? error.message : "Request failed";
  if (message === "Session not found" || message === "Knowledge source not found") {
    return new HttpException(message, HttpStatus.NOT_FOUND);
  }
  if (message === "Invalid id") {
    return new HttpException(message, HttpStatus.BAD_REQUEST);
  }
  if (message.startsWith("Invalid session transition")) {
    return new HttpException(message, HttpStatus.CONFLICT);
  }
  return new HttpException(message, HttpStatus.BAD_REQUEST);
}
