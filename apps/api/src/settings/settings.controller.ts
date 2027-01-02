import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Param,
  Put,
} from "@nestjs/common";
import { loadConfig } from "../config";
import { readBearerToken, verifyDevToken } from "../auth/dev-auth";
import { CredentialStore } from "./credential-store";

@Controller("/v1/settings")
export class SettingsController {
  constructor(private readonly credentials: CredentialStore) {}

  @Get("/transcription")
  async get(@Headers("authorization") authorization: string | undefined) {
    const user = this.requireUser(authorization);
    await this.credentials.load();
    return this.credentials.publicSettings(user.id);
  }

  @Put("/transcription")
  async save(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: { provider?: string; apiKey?: string },
  ) {
    const user = this.requireUser(authorization);
    try {
      return await this.credentials.save(user.id, body ?? {});
    } catch (error) {
      throw new HttpException(
        error instanceof Error ? error.message : "Unable to save settings",
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  @Delete("/transcription/keys/:provider")
  async clear(
    @Headers("authorization") authorization: string | undefined,
    @Param("provider") provider: string,
  ) {
    const user = this.requireUser(authorization);
    if (provider !== "deepgram" && provider !== "openai" && provider !== "all") {
      throw new HttpException("Unknown key slot", HttpStatus.BAD_REQUEST);
    }
    return this.credentials.clear(user.id, provider);
  }

  private requireUser(authorization: string | undefined) {
    try {
      return verifyDevToken(
        readBearerToken(authorization),
        loadConfig().devAuthSecret,
      );
    } catch {
      throw new HttpException("Unauthorized", HttpStatus.UNAUTHORIZED);
    }
  }
}
