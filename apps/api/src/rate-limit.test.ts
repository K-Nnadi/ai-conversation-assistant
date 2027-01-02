import { describe, expect, test } from "bun:test";
import { RateLimitError, RateLimiter } from "./rate-limit";

describe("rate limiter", () => {
  test("allows traffic under the limit and rejects the next hit", () => {
    const limiter = new RateLimiter();
    limiter.consume("login:local", 2, 60_000, 1_000);
    limiter.consume("login:local", 2, 60_000, 1_100);
    expect(() => limiter.consume("login:local", 2, 60_000, 1_200)).toThrow(
      RateLimitError,
    );
  });

  test("forgets hits after the window", () => {
    const limiter = new RateLimiter();
    limiter.consume("reply:user", 1, 1_000, 1_000);
    expect(() => limiter.consume("reply:user", 1, 1_000, 1_500)).toThrow(
      RateLimitError,
    );
    limiter.consume("reply:user", 1, 1_000, 2_100);
  });

  test("caps concurrent counters", () => {
    const limiter = new RateLimiter();
    limiter.acquire("ws-user:dev", 1);
    expect(() => limiter.acquire("ws-user:dev", 1)).toThrow(RateLimitError);
    limiter.release("ws-user:dev");
    limiter.acquire("ws-user:dev", 1);
  });
});
