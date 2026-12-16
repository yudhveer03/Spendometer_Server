import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "@/app";
import * as mongooseDb from "@/db/mongoose";
import { NewsletterSubscriber } from "@/db/models/NewsletterSubscriber";
import * as notify from "@/email/notify";
import * as rateLimit from "@/security/rate-limit";
import { createNewsletterConfirmToken } from "@/security/tokens";
import * as turnstile from "@/security/turnstile";

let server: http.Server;
let baseUrl: string;

describe("Express API security, CORS, health, and newsletter guards", () => {
  beforeAll(async () => {
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(() => {
    rateLimit.resetInMemoryRateLimitStore();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("serves GET /api/health without database and rejects unsupported methods with 405", async () => {
    vi.stubEnv("MONGODB_URI", "");

    const getRes = await fetch(`${baseUrl}/api/health`);
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({ ok: true });

    const postRes = await fetch(`${baseUrl}/api/health`, { method: "POST" });
    expect(postRes.status).toBe(405);
    expect(postRes.headers.get("allow")).toBe("GET");
  });

  it("enforces strict ALLOWED_ORIGIN CORS and fails closed in production when unset", async () => {
    vi.stubEnv("ALLOWED_ORIGIN", "https://spendometer.in");

    const allowedRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "https://spendometer.in" },
    });
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers.get("access-control-allow-origin")).toBe("https://spendometer.in");

    const blockedRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "https://evil.example" },
    });
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.headers.get("access-control-allow-origin")).toBeNull();

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ALLOWED_ORIGIN", "");
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const prodUnsetRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: "https://spendometer.in" },
    });
    expect(prodUnsetRes.status).toBe(403);
    consoleSpy.mockRestore();
  });

  it("rejects non-JSON Content-Type (415) and oversized payloads (413)", async () => {
    const nonJson = await fetch(`${baseUrl}/api/contact`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "hello",
    });
    expect(nonJson.status).toBe(415);

    const oversized = await fetch(`${baseUrl}/api/newsletter`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "a@b.com", pad: "x".repeat(5000) }),
    });
    expect(oversized.status).toBe(413);
  });

  it("fails closed with 503 on POST /api/newsletter in production when RESEND_API_KEY is missing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("RESEND_API_KEY", "");

    vi.spyOn(rateLimit, "checkRateLimit").mockResolvedValue({
      allowed: true,
      limit: 10,
      remaining: 9,
      retryAfterSeconds: 0,
      store: "upstash",
    });
    vi.spyOn(turnstile, "verifyTurnstile").mockResolvedValue({ ok: true });
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await fetch(`${baseUrl}/api/newsletter`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "reader@example.in", turnstileToken: "ok" }),
    });

    expect(res.status).toBe(503);
    expect(consoleSpy).toHaveBeenCalled();
  });

  it("sends welcome email only on first transition to subscribed (confirm replay guard)", async () => {
    vi.stubEnv("UNSUBSCRIBE_SECRET", "test-secret-with-at-least-16-chars");

    vi.spyOn(mongooseDb, "connectToDatabase").mockResolvedValue({} as never);
    const welcomeSpy = vi.spyOn(notify, "sendNewsletterWelcomeEmail").mockResolvedValue();

    const findAndUpdateMock = vi
      .spyOn(NewsletterSubscriber, "findOneAndUpdate")
      .mockResolvedValueOnce({ status: "pending" } as never)
      .mockResolvedValueOnce(null as never);

    const findOneMock = vi.spyOn(NewsletterSubscriber, "findOne").mockReturnValue({
      select: () => ({
        lean: async () => ({ status: "subscribed" }),
      }),
    } as never);

    const confirmToken = createNewsletterConfirmToken("reader@example.in");

    // First confirm transitions pending -> subscribed and sends welcome email once.
    const first = await fetch(`${baseUrl}/api/newsletter/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: confirmToken }),
    });
    expect(first.status).toBe(200);
    expect(welcomeSpy).toHaveBeenCalledTimes(1);

    // Replay with same token when already subscribed does NOT re-send welcome email.
    const second = await fetch(`${baseUrl}/api/newsletter/confirm`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: confirmToken }),
    });
    expect(second.status).toBe(200);
    expect(welcomeSpy).toHaveBeenCalledTimes(1);
    expect(findAndUpdateMock).toHaveBeenCalledTimes(2);
    expect(findOneMock).toHaveBeenCalledTimes(1);
  });
});
