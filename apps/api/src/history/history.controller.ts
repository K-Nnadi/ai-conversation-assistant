import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Patch,
  Query,
  Res,
} from "@nestjs/common";
import type { FastifyReply } from "fastify";
import { requireUser, toHttpError } from "../auth/require-user";
import { parseEntityId } from "../db/ids";
import { HistoryService } from "./history-service";

@Controller("/v1/history")
export class HistoryController {
  constructor(private readonly history: HistoryService) {}

  @Get()
  async list(
    @Headers("authorization") authorization: string | undefined,
    @Query("q") q?: string,
    @Query("mode") mode?: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
    @Query("sort") sort?: "date" | "duration",
    @Query("recording") recording?: "recorded" | "transcript_only",
  ) {
    try {
      const user = requireUser(authorization);
      return {
        sessions: await this.history.list(user.id, {
          q,
          mode,
          from,
          to,
          sort,
          recording,
        }),
      };
    } catch (error) {
      throw toHttpError(error);
    }
  }

  @Get("/:id")
  async get(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    try {
      const user = requireUser(authorization);
      return await this.history.get(user.id, parseEntityId(id));
    } catch (error) {
      throw toHttpError(error);
    }
  }

  @Patch("/:id")
  async rename(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Body() body: { name?: string },
  ) {
    try {
      const user = requireUser(authorization);
      return await this.history.rename(user.id, parseEntityId(id), body?.name ?? "");
    } catch (error) {
      throw toHttpError(error);
    }
  }

  @Get("/:id/export")
  async exportSession(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    try {
      const user = requireUser(authorization);
      return await this.history.export(user.id, parseEntityId(id));
    } catch (error) {
      throw toHttpError(error);
    }
  }

  @Get("/:id/recording")
  async recording(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
    @Res() reply: FastifyReply,
  ) {
    try {
      const user = requireUser(authorization);
      const recording = await this.history.recording(user.id, parseEntityId(id));
      return reply
        .header("content-type", recording.mimeType)
        .header("cache-control", "no-store")
        .send(Buffer.from(recording.bytes));
    } catch (error) {
      throw toHttpError(error);
    }
  }

  @Delete("/:id/recording")
  async removeRecording(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    try {
      const user = requireUser(authorization);
      await this.history.deleteRecordingForUser(user.id, parseEntityId(id));
      return { ok: true };
    } catch (error) {
      throw toHttpError(error);
    }
  }

  @Delete("/:id")
  async remove(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    try {
      const user = requireUser(authorization);
      await this.history.delete(user.id, parseEntityId(id));
      return { ok: true };
    } catch (error) {
      throw toHttpError(error);
    }
  }
}
