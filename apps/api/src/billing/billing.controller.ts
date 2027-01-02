import {
  Body,
  Controller,
  Get,
  Headers,
  HttpException,
  HttpStatus,
  Inject,
  Post,
  Req,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { loadConfig } from "../config";
import { readBearerToken, verifyDevToken } from "../auth/dev-auth";
import { EntitlementError, EntitlementService } from "./entitlement-service";
import type { EntitlementStore } from "./entitlement-store";
import { PLANS, isPaidPlanId } from "./plans";
import { StripeConfigError, readStripeConfig } from "./stripe-config";
import { StripeSignatureError } from "./stripe-signature";
import type { StripeGateway } from "./types";
import { processStripeWebhook } from "./webhook";
import { RATE_LIMITS, enforceRateLimit, toRateLimitHttp } from "../rate-limit";

@Controller("/v1/billing")
export class BillingController {
  constructor(
    private readonly entitlements: EntitlementService,
    @Inject("ENTITLEMENT_STORE") private readonly store: EntitlementStore,
    @Inject("STRIPE_GATEWAY") private readonly stripe: StripeGateway,
  ) {}

  @Get("/plans")
  plans() {
    return {
      plans: [PLANS.free, PLANS.session_pass, PLANS.pro],
    };
  }

  @Get("/entitlement")
  async entitlement(@Headers("authorization") authorization: string | undefined) {
    const user = this.requireUser(authorization);
    return this.entitlements.snapshot(user.id, user.displayName);
  }

  @Post("/checkout")
  async checkout(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: { plan?: string },
  ) {
    const user = this.requireUser(authorization);
    try {
      enforceRateLimit(
        `checkout:${user.id}`,
        RATE_LIMITS.checkout.limit,
        RATE_LIMITS.checkout.windowMs,
      );
    } catch (error) {
      throw this.toHttp(error);
    }
    const plan = body?.plan ?? "";
    if (!isPaidPlanId(plan)) {
      throw new HttpException(
        "Choose session_pass or pro.",
        HttpStatus.BAD_REQUEST,
      );
    }
    try {
      await this.entitlements.snapshot(user.id, user.displayName);
      const config = readStripeConfig();
      const session = await this.stripe.createCheckoutSession({
        userId: user.id,
        plan,
        successUrl: config.successUrl ?? "http://127.0.0.1:1420/?billing=success",
        cancelUrl: config.cancelUrl ?? "http://127.0.0.1:1420/?billing=cancel",
      });
      await this.entitlements.rememberCheckout({
        userId: user.id,
        checkoutSessionId: session.id,
      });
      return { url: session.url, checkoutSessionId: session.id };
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Post("/portal")
  async portal(@Headers("authorization") authorization: string | undefined) {
    const user = this.requireUser(authorization);
    try {
      await this.entitlements.snapshot(user.id, user.displayName);
      const current = await this.store.getEntitlement(user.id);
      if (!current?.stripeCustomerId) {
        throw new HttpException(
          "No Stripe customer is on file for this account.",
          HttpStatus.BAD_REQUEST,
        );
      }
      const config = readStripeConfig();
      return await this.stripe.createPortalSession(
        current.stripeCustomerId,
        config.successUrl ?? "http://127.0.0.1:1420/?billing=portal",
      );
    } catch (error) {
      throw this.toHttp(error);
    }
  }

  @Post("/webhook")
  async webhook(
    @Req() request: FastifyRequest & { rawBody?: Buffer | string },
    @Headers("stripe-signature") signature: string | undefined,
  ) {
    try {
      const rawBody = readRawBody(request);
      const event = this.stripe.constructEvent(rawBody, signature);
      return await processStripeWebhook(event, this.store, this.entitlements);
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
    if (error instanceof StripeConfigError) {
      return new HttpException(error.message, HttpStatus.SERVICE_UNAVAILABLE);
    }
    if (error instanceof StripeSignatureError) {
      return new HttpException(error.message, HttpStatus.BAD_REQUEST);
    }
    if (error instanceof EntitlementError) {
      return new HttpException(error.message, error.statusCode);
    }
    const message = error instanceof Error ? error.message : "Billing request failed";
    return new HttpException(message, HttpStatus.BAD_REQUEST);
  }
}

function readRawBody(
  request: FastifyRequest & { rawBody?: Buffer | string },
): string {
  if (typeof request.rawBody === "string") {
    return request.rawBody;
  }
  if (request.rawBody) {
    return request.rawBody.toString("utf8");
  }
  if (typeof request.body === "string") {
    return request.body;
  }
  if (Buffer.isBuffer(request.body)) {
    return request.body.toString("utf8");
  }
  throw new HttpException(
    "Stripe webhook requires the raw request body.",
    HttpStatus.BAD_REQUEST,
  );
}
