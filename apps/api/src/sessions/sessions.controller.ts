import {
  Body,
  Controller,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { loadConfig } from "../config";
import { readBearerToken, verifyDevToken } from "../auth/dev-auth";
import { SessionHub } from "./session-hub";

@Controller("/v1/sessions")
export class SessionsController {
  constructor(private readonly sessions: SessionHub) {}

  @Post()
  async create(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ) {
    try {
      const user = this.requireUser(authorization);
      return await this.sessions.createSession(user.id, user.displayName, body);
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Get("/:id")
  get(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    try {
      const user = this.requireUser(authorization);
      return this.sessions.getSession(id, user.id);
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Post("/:id/start")
  async start(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    try {
      const user = this.requireUser(authorization);
      return await this.sessions.start(id, user.id);
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Post("/:id/pause")
  async pause(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    try {
      const user = this.requireUser(authorization);
      return await this.sessions.pause(id, user.id);
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Post("/:id/resume")
  async resume(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    try {
      const user = this.requireUser(authorization);
      return await this.sessions.resume(id, user.id);
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Post("/:id/reply")
  async reply(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    try {
      const user = this.requireUser(authorization);
      return await this.sessions.requestReply(id, user.id);
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Post("/:id/end")
  async end(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() body: { retainHistory?: boolean },
  ) {
    try {
      const user = this.requireUser(authorization);
      return await this.sessions.end(id, user.id, body?.retainHistory);
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Get("/:id/events")
  events(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Query("afterSequence") afterSequence?: string,
  ) {
    try {
      const user = this.requireUser(authorization);
      return {
        events: this.sessions.replay(id, user.id, Number(afterSequence ?? 0)),
      };
    } catch (error) {
      throw this.toHttp(error);
    }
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

  private toHttp(error: unknown): HttpException {
    if (error instanceof HttpException) {
      return error;
    }
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Session not found") {
      return new HttpException(message, HttpStatus.NOT_FOUND);
    }
    if (message.startsWith("Invalid session transition")) {
      return new HttpException(message, HttpStatus.CONFLICT);
    }
    if (error instanceof Error && error.name === "EntitlementError") {
      return new HttpException(message, 402);
    }
    return new HttpException(message, HttpStatus.BAD_REQUEST);
  }
}
