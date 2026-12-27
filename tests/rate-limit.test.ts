import { beforeEach, describe, expect, it } from "vitest";
import { consumeRateLimit, resetRateLimits } from "@/lib/server/rate-limit";

describe("consumeRateLimit", () => {
  beforeEach(() => resetRateLimits());

  it("allows up to the limit, then blocks until the window ends", () => {
    const start = 1_000_000;
    for (let i = 0; i < 3; i += 1) {
      expect(consumeRateLimit("client", 3, 60_000, start + i)).toEqual({
        allowed: true,
        retryAfterSeconds: 0,
      });
    }

    expect(consumeRateLimit("client", 3, 60_000, start + 10_000)).toEqual({
      allowed: false,
      retryAfterSeconds: 50,
    });

    // Blocked requests do not extend the window.
    expect(consumeRateLimit("client", 3, 60_000, start + 59_999).allowed).toBe(
      false,
    );
    expect(consumeRateLimit("client", 3, 60_000, start + 60_000).allowed).toBe(
      true,
    );
  });

  it("tracks each key separately", () => {
    expect(consumeRateLimit("a", 1, 60_000, 0).allowed).toBe(true);
    expect(consumeRateLimit("a", 1, 60_000, 1).allowed).toBe(false);
    expect(consumeRateLimit("b", 1, 60_000, 1).allowed).toBe(true);
  });

  it("always asks the caller to wait at least one second", () => {
    consumeRateLimit("client", 1, 60_000, 0);
    expect(consumeRateLimit("client", 1, 60_000, 59_999)).toEqual({
      allowed: false,
      retryAfterSeconds: 1,
    });
  });
});
