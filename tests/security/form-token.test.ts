import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createFormToken,
  FORM_TOKEN_MAX_AGE_MS,
  FORM_TOKEN_MIN_AGE_MS,
  verifyFormToken,
} from "@/security/form-token";

describe("Server-signed contact form render tokens", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("enforces min age (3s) and max age (2h) bounds", () => {
    vi.stubEnv("FORM_TOKEN_SECRET", "form-token-secret-16-chars");
    const renderedAt = 1_700_000_000_000;
    const token = createFormToken(renderedAt);

    expect(verifyFormToken(token, { nowMs: renderedAt + 1000 })).toEqual({
      ok: false,
      reason: "too_fast",
    });

    const valid = verifyFormToken(token, { nowMs: renderedAt + FORM_TOKEN_MIN_AGE_MS + 500 });
    expect(valid.ok).toBe(true);

    expect(verifyFormToken(token, { nowMs: renderedAt + FORM_TOKEN_MAX_AGE_MS + 1 })).toEqual({
      ok: false,
      reason: "expired",
    });
  });

  it("rejects tampered tokens and requires secret in production", () => {
    vi.stubEnv("FORM_TOKEN_SECRET", "form-token-secret-16-chars");
    const token = createFormToken();
    const [payload, sig] = token.split(".");
    const flipped = sig.endsWith("a") ? "b" : "a";

    expect(verifyFormToken(`${payload}.${sig.slice(0, -1)}${flipped}`)).toEqual({
      ok: false,
      reason: "invalid",
    });

    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("FORM_TOKEN_SECRET", "");
    vi.stubEnv("UNSUBSCRIBE_SECRET", "");
    expect(() => createFormToken()).toThrow(/FORM_TOKEN_SECRET/);
  });
});
