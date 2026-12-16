import crypto from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { hashClientIp } from "@/security/ip-hash";

describe("Keyed HMAC client IP hashing", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses HMAC-SHA256 when IP_HASH_SECRET is set and omits hash when unset", () => {
    vi.stubEnv("IP_HASH_SECRET", "");
    expect(hashClientIp("203.0.113.42")).toBeUndefined();

    vi.stubEnv("IP_HASH_SECRET", "ip-hash-secret-at-least-16-chars");
    const hashed = hashClientIp("203.0.113.42");
    const unsalted = crypto.createHash("sha256").update("203.0.113.42").digest("hex");

    expect(hashed).toMatch(/^[a-f0-9]{64}$/);
    expect(hashed).not.toBe(unsalted);
  });
});
