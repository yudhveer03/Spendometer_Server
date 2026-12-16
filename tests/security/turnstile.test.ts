import { afterEach, describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "@/security/turnstile";

describe("Cloudflare Turnstile verification policy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows skipping Turnstile in development when secret key is omitted", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");

    const result = await verifyTurnstile("");
    expect(result).toEqual({ ok: true });
  });

  it("fails closed in production when TURNSTILE_SECRET_KEY is missing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const result = await verifyTurnstile("any-token");
    expect(result).toEqual({ ok: false, misconfigured: true });
    expect(consoleSpy).toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});
