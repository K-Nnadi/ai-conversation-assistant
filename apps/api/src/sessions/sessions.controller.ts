import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { loadConfig } from "../config";
import { readBearerToken, verifyDevToken } from "../auth/dev-auth";
import { parseEntityId } from "../db/ids";
import { KnowledgeService } from "../knowledge/knowledge-service";
import { RATE_LIMITS, enforceRateLimit, toRateLimitHttp } from "../rate-limit";
import { SessionHub } from "./session-hub";

@Controller("/v1/sessions")
export class SessionsController {
  constructor(
    private readonly sessions: SessionHub,
    private readonly knowledge: KnowledgeService,
  ) {}

  @Post()
  async create(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ) {
    try {
      const user = this.requireUser(authorization);
      enforceRateLimit(
        `session-create:${user.id}`,
        RATE_LIMITS.sessionCreate.limit,
        RATE_LIMITS.sessionCreate.windowMs,
      );
      return await this.sessions.createSession(
        user.id,
        user.displayName,
        body ?? {},
      );
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Get()
  list(
    @Headers("authorization") authorization: string | undefined,
    @Query("lifecycle") lifecycle?: string,
  ) {
    try {
      const user = this.requireUser(authorization);
      if (
        lifecycle === "live" ||
        lifecycle === "active" ||
        lifecycle === "paused"
      ) {
        const sessions = this.sessions.listLiveSessions(user.id);
        return {
          sessions:
            lifecycle === "active" || lifecycle === "paused"
              ? sessions.filter((session) => session.lifecycle === lifecycle)
              : sessions,
        };
      }
      const sessions = this.sessions.listDrafts(user.id);
      return {
        sessions:
          lifecycle === "draft" || lifecycle === "ready"
            ? sessions.filter((session) => session.lifecycle === lifecycle)
            : sessions,
      };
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
      return this.sessions.getSession(parseEntityId(id), user.id);
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Patch("/:id")
  async update(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    try {
      const user = this.requireUser(authorization);
      return await this.sessions.updateDraft(parseEntityId(id), user.id, body ?? {});
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Get("/:id/readiness")
  async readiness(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    try {
      const user = this.requireUser(authorization);
      return await this.sessions.readiness(parseEntityId(id), user.id);
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Post("/:id/ready")
  async ready(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    try {
      const user = this.requireUser(authorization);
      return await this.sessions.markReady(parseEntityId(id), user.id);
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Get("/:id/sources")
  async sources(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    try {
      const user = this.requireUser(authorization);
      const sessionId = parseEntityId(id);
      this.sessions.getSession(sessionId, user.id);
      return { sources: await this.knowledge.sessionSources(user.id, sessionId) };
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Post("/:id/sources")
  async attachSource(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body()
    body: {
      sourceId?: string | number;
      filename?: string;
      mimeType?: string;
      contentBase64?: string;
      url?: string;
      title?: string;
    },
  ) {
    try {
      const user = this.requireUser(authorization);
      const sessionId = parseEntityId(id);
      const session = this.sessions.getSession(sessionId, user.id);
      let sourceId =
        body.sourceId === undefined || body.sourceId === null || body.sourceId === ""
          ? undefined
          : parseEntityId(body.sourceId);
      if (!sourceId && body.contentBase64 && body.filename) {
        enforceRateLimit(
          `upload:${user.id}`,
          RATE_LIMITS.upload.limit,
          RATE_LIMITS.upload.windowMs,
        );
        const uploaded = await this.knowledge.upload(user.id, user.displayName, {
          filename: body.filename,
          mimeType: body.mimeType,
          contentBase64: body.contentBase64,
        });
        sourceId = uploaded.id;
      } else if (!sourceId && body.url) {
        const attached = await this.knowledge.sessionSources(user.id, sessionId);
        const existing = attached.find((source) => source.sourceUrl === body.url);
        if (existing) {
          sourceId = existing.id;
        } else {
          enforceRateLimit(
            `url-fetch:${user.id}`,
            RATE_LIMITS.urlFetch.limit,
            RATE_LIMITS.urlFetch.windowMs,
          );
          const added = await this.knowledge.addUrl(user.id, user.displayName, {
            url: body.url,
            title: body.title,
          });
          sourceId = added.id;
        }
      }
      if (!sourceId) {
        throw new Error("Choose a file, URL, or existing knowledge source.");
      }
      await this.knowledge.attachToSession(user.id, sessionId, sourceId);
      const knowledgeSourceIds = [
        ...new Set([...session.config.knowledgeSourceIds, sourceId]),
      ];
      return await this.sessions.updateDraft(sessionId, user.id, { knowledgeSourceIds });
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Post("/:id/sources/:sourceId/index")
  async indexSource(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Param("sourceId") sourceId: string,
  ) {
    try {
      const user = this.requireUser(authorization);
      enforceRateLimit(
        `index:${user.id}`,
        RATE_LIMITS.index.limit,
        RATE_LIMITS.index.windowMs,
      );
      this.sessions.getSession(parseEntityId(id), user.id);
      return await this.knowledge.index(user.id, parseEntityId(sourceId));
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Delete("/:id/sources/:sourceId")
  async detachSource(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Param("sourceId") sourceId: string,
  ) {
    try {
      const user = this.requireUser(authorization);
      const sessionId = parseEntityId(id);
      const parsedSourceId = parseEntityId(sourceId);
      const session = this.sessions.getSession(sessionId, user.id);
      await this.knowledge.detachFromSession(user.id, sessionId, parsedSourceId);
      return await this.sessions.updateDraft(sessionId, user.id, {
        knowledgeSourceIds: session.config.knowledgeSourceIds.filter(
          (value) => value !== parsedSourceId,
        ),
      });
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Post("/:id/start")
  async start(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    try {
      const user = this.requireUser(authorization);
      return await this.sessions.start(parseEntityId(id), user.id, body ?? {});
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
      return await this.sessions.pause(parseEntityId(id), user.id);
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
      return await this.sessions.resume(parseEntityId(id), user.id);
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Post("/:id/answer-style")
  async answerStyle(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    try {
      const user = this.requireUser(authorization);
      return await this.sessions.setAnswerStyle(
        parseEntityId(id),
        user.id,
        body ?? {},
      );
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Post("/:id/reply")
  async reply(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() body: unknown,
  ) {
    try {
      const user = this.requireUser(authorization);
      const sessionId = parseEntityId(id);
      enforceRateLimit(
        `reply:${user.id}:${sessionId}`,
        RATE_LIMITS.reply.limit,
        RATE_LIMITS.reply.windowMs,
      );
      enforceRateLimit(
        `reply-hour:${user.id}`,
        RATE_LIMITS.replyHour.limit,
        RATE_LIMITS.replyHour.windowMs,
      );
      return await this.sessions.requestReply(sessionId, user.id, body ?? {});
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
      return await this.sessions.end(parseEntityId(id), user.id, body?.retainHistory);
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
        events: this.sessions.replay(parseEntityId(id), user.id, Number(afterSequence ?? 0)),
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
    const limited = toRateLimitHttp(error);
    if (limited) {
      return limited;
    }
    const message = error instanceof Error ? error.message : "Request failed";
    if (message === "Session not found") {
      return new HttpException(message, HttpStatus.NOT_FOUND);
    }
    if (message === "Invalid id") {
      return new HttpException(message, HttpStatus.BAD_REQUEST);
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
