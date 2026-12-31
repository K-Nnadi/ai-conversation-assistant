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
import { KnowledgeService } from "../knowledge/knowledge-service";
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
      return this.sessions.getSession(id, user.id);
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
      return await this.sessions.updateDraft(id, user.id, body ?? {});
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
      return await this.sessions.readiness(id, user.id);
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
      return await this.sessions.markReady(id, user.id);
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
      this.sessions.getSession(id, user.id);
      return { sources: await this.knowledge.sessionSources(user.id, id) };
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
      sourceId?: string;
      filename?: string;
      mimeType?: string;
      contentBase64?: string;
      url?: string;
      title?: string;
    },
  ) {
    try {
      const user = this.requireUser(authorization);
      const session = this.sessions.getSession(id, user.id);
      let sourceId = body.sourceId;
      if (!sourceId && body.contentBase64 && body.filename) {
        const uploaded = await this.knowledge.upload(user.id, user.displayName, {
          filename: body.filename,
          mimeType: body.mimeType,
          contentBase64: body.contentBase64,
        });
        sourceId = uploaded.id;
      } else if (!sourceId && body.url) {
        const attached = await this.knowledge.sessionSources(user.id, id);
        const existing = attached.find((source) => source.sourceUrl === body.url);
        if (existing) {
          sourceId = existing.id;
        } else {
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
      await this.knowledge.attachToSession(user.id, id, sourceId);
      const knowledgeSourceIds = [
        ...new Set([...session.config.knowledgeSourceIds, sourceId]),
      ];
      return await this.sessions.updateDraft(id, user.id, { knowledgeSourceIds });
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
      this.sessions.getSession(id, user.id);
      return await this.knowledge.index(user.id, sourceId);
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
      const session = this.sessions.getSession(id, user.id);
      await this.knowledge.detachFromSession(user.id, id, sourceId);
      return await this.sessions.updateDraft(id, user.id, {
        knowledgeSourceIds: session.config.knowledgeSourceIds.filter(
          (value) => value !== sourceId,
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
      return await this.sessions.start(id, user.id, body ?? {});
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
