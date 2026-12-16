import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONFIRM_TOKEN_TTL_MS,
  createNewsletterConfirmToken,
  createUnsubscribeToken,
  verifyNewsletterConfirmToken,
  verifyUnsubscribeToken,
} from "@/security/tokens";

describe("HMAC newsletter confirmation and unsubscribe tokens", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("creates and verifies unsubscribe tokens in constant time", () => {
    vi.stubEnv("UNSUBSCRIBE_SECRET", "test-secret-with-at-least-16-chars");
    const token = createUnsubscribeToken("Subscriber@Example.IN ");

    expect(verifyUnsubscribeToken(token)).toBe("subscriber@example.in");
  });

  it("creates and verifies double opt-in confirmation tokens with 48h expiry", () => {
    vi.stubEnv("UNSUBSCRIBE_SECRET", "test-secret-with-at-least-16-chars");
    const issuedAt = 1_700_000_000_000;
    const confirmToken = createNewsletterConfirmToken("Reader@Example.IN", issuedAt);

    expect(verifyNewsletterConfirmToken(confirmToken, issuedAt + 60_000)).toBe("reader@example.in");
    expect(
      verifyNewsletterConfirmToken(confirmToken, issuedAt + CONFIRM_TOKEN_TTL_MS + 1)
    ).toBeNull();
  });

  it("rejects cross-purpose replay and tampered tokens", () => {
    vi.stubEnv("UNSUBSCRIBE_SECRET", "test-secret-with-at-least-16-chars");
    const confirmToken = createNewsletterConfirmToken("user@example.com");
    const unsubToken = createUnsubscribeToken("user@example.com");

    expect(verifyUnsubscribeToken(confirmToken)).toBeNull();
    expect(verifyNewsletterConfirmToken(unsubToken)).toBeNull();

    const [payload, sig] = unsubToken.split(".");
    const flippedChar = sig.endsWith("a") ? "b" : "a";
    expect(verifyUnsubscribeToken(`${payload}.${sig.slice(0, -1)}${flippedChar}`)).toBeNull();
    expect(verifyUnsubscribeToken("invalid-token-format")).toBeNull();
  });

  it("requires UNSUBSCRIBE_SECRET in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("UNSUBSCRIBE_SECRET", "");

    expect(() => createUnsubscribeToken("user@example.com")).toThrow(/UNSUBSCRIBE_SECRET/);
    expect(() => createNewsletterConfirmToken("user@example.com")).toThrow(/UNSUBSCRIBE_SECRET/);
  });
});
