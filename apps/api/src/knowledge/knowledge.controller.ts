import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
} from "@nestjs/common";
import { requireUser, toHttpError } from "../auth/require-user";
import { KnowledgeService } from "./knowledge-service";

@Controller("/v1/knowledge")
export class KnowledgeController {
  constructor(private readonly knowledge: KnowledgeService) {}

  @Get()
  async list(@Headers("authorization") authorization: string | undefined) {
    try {
      const user = requireUser(authorization);
      return { sources: await this.knowledge.list(user.id) };
    } catch (error) {
      throw toHttpError(error);
    }
  }

  @Post("/upload")
  async upload(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ) {
    try {
      const user = requireUser(authorization);
      return await this.knowledge.upload(user.id, user.displayName, body);
    } catch (error) {
      throw toHttpError(error);
    }
  }

  @Post("/url")
  async addUrl(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ) {
    try {
      const user = requireUser(authorization);
      return await this.knowledge.addUrl(user.id, user.displayName, body);
    } catch (error) {
      throw toHttpError(error);
    }
  }

  @Post("/index")
  async indexMany(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: { ids?: string[] },
  ) {
    try {
      const user = requireUser(authorization);
      return {
        sources: await this.knowledge.indexMany(user.id, body?.ids ?? []),
      };
    } catch (error) {
      throw toHttpError(error);
    }
  }

  @Post("/:id/index")
  async index(
    @Headers("authorization") authorization: string | undefined,
    @Param("id") id: string,
  ) {
    try {
      const user = requireUser(authorization);
      return await this.knowledge.index(user.id, id);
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
      await this.knowledge.remove(user.id, id);
      return { ok: true };
    } catch (error) {
      throw toHttpError(error);
    }
  }
}
