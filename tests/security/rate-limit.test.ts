import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkRateLimit, getClientIp, resetInMemoryRateLimitStore } from "@/security/rate-limit";

describe("Rate limiter and Render trusted IP extraction", () => {
  beforeEach(() => {
    resetInMemoryRateLimitStore();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("enforces sliding-window limit per IP in local dev and recovers after window expires", async () => {
    const t0 = 1_700_000_000_000;

    for (let i = 0; i < 3; i++) {
      const res = await checkRateLimit(
        { key: "203.0.113.10", prefix: "contact", limit: 3, windowSeconds: 60 },
        t0 + i * 1000
      );
      expect(res.allowed).toBe(true);
      expect(res.store).toBe("memory");
    }

    const blocked = await checkRateLimit(
      { key: "203.0.113.10", prefix: "contact", limit: 3, windowSeconds: 60 },
      t0 + 4000
    );
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    const otherIp = await checkRateLimit(
      { key: "203.0.113.99", prefix: "contact", limit: 3, windowSeconds: 60 },
      t0 + 4000
    );
    expect(otherIp.allowed).toBe(true);

    const afterWindow = await checkRateLimit(
      { key: "203.0.113.10", prefix: "contact", limit: 3, windowSeconds: 60 },
      t0 + 61_000
    );
    expect(afterWindow.allowed).toBe(true);
  });

  it("derives IP from Render headers (cf-connecting-ip / true-client-ip) while ignoring spoofed x-forwarded-for", () => {
    vi.stubEnv("RENDER", "true");

    expect(
      getClientIp({
        headers: {
          "x-forwarded-for": "198.51.100.55",
          "cf-connecting-ip": "203.0.113.71",
          "true-client-ip": "203.0.113.72",
          "x-real-ip": "203.0.113.73",
        },
      })
    ).toBe("203.0.113.71");

    expect(
      getClientIp({
        headers: {
          "x-forwarded-for": "198.51.100.55",
          "true-client-ip": "203.0.113.72",
          "x-real-ip": "203.0.113.73",
        },
      })
    ).toBe("203.0.113.72");
  });

  it("ignores spoofed x-forwarded-for and non-Render cf-connecting-ip outside Render", () => {
    vi.stubEnv("RENDER", "");

    expect(
      getClientIp({
        headers: {
          "x-forwarded-for": "198.51.100.55",
          "cf-connecting-ip": "198.51.100.66",
          "x-real-ip": "203.0.113.42",
        },
      })
    ).toBe("203.0.113.42");

    expect(
      getClientIp({
        headers: {
          "x-forwarded-for": "198.51.100.55",
        },
      })
    ).toBe("127.0.0.1");
  });

  it("fails closed (unavailable: true) in production when Upstash env vars are missing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await checkRateLimit({
      key: "203.0.113.10",
      prefix: "contact",
      limit: 5,
      windowSeconds: 900,
    });

    expect(res.allowed).toBe(false);
    expect(res.unavailable).toBe(true);
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});
