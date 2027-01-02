import { HttpException, HttpStatus } from "@nestjs/common";

export class RateLimitError extends Error {
  readonly statusCode = HttpStatus.TOO_MANY_REQUESTS;

  constructor(message = "Too many requests. Wait and try again.") {
    super(message);
    this.name = "RateLimitError";
  }
}

interface WindowBucket {
  hits: number[];
}

export class RateLimiter {
  private readonly windows = new Map<string, WindowBucket>();
  private readonly counters = new Map<string, number>();

  consume(key: string, limit: number, windowMs: number, now = Date.now()): void {
    const bucket = this.windows.get(key) ?? { hits: [] };
    bucket.hits = bucket.hits.filter((stamp) => now - stamp < windowMs);
    if (bucket.hits.length >= limit) {
      this.windows.set(key, bucket);
      throw new RateLimitError();
    }
    bucket.hits.push(now);
    this.windows.set(key, bucket);
  }

  acquire(key: string, limit: number): void {
    const current = this.counters.get(key) ?? 0;
    if (current >= limit) {
      throw new RateLimitError();
    }
    this.counters.set(key, current + 1);
  }

  release(key: string): void {
    const current = this.counters.get(key) ?? 0;
    if (current <= 1) {
      this.counters.delete(key);
      return;
    }
    this.counters.set(key, current - 1);
  }

  reset(): void {
    this.windows.clear();
    this.counters.clear();
  }
}

export const RATE_LIMITS = {
  login: { limit: 60, windowMs: 60_000 },
  sessionCreate: { limit: 60, windowMs: 60 * 60_000 },
  reply: { limit: 20, windowMs: 60_000 },
  replyHour: { limit: 120, windowMs: 60 * 60_000 },
  upload: { limit: 30, windowMs: 60 * 60_000 },
  index: { limit: 40, windowMs: 60 * 60_000 },
  urlFetch: { limit: 20, windowMs: 60 * 60_000 },
  checkout: { limit: 20, windowMs: 60 * 60_000 },
  websocketConnect: { limit: 30, windowMs: 60_000 },
  websocketAuthFail: { limit: 10, windowMs: 60_000 },
  websocketAudio: { limit: 40, windowMs: 1_000 },
  websocketPerUser: 10,
  websocketPerIp: 30,
} as const;

export const apiRateLimiter = new RateLimiter();

export function enforceRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  limiter: RateLimiter = apiRateLimiter,
): void {
  limiter.consume(key, limit, windowMs);
}

export function toRateLimitHttp(error: unknown): HttpException | null {
  if (error instanceof RateLimitError) {
    return new HttpException(error.message, HttpStatus.TOO_MANY_REQUESTS);
  }
  return null;
}
