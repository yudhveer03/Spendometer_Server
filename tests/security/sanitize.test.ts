import { describe, expect, it } from "vitest";
import {
  MAX_SANITIZE_DEPTH,
  PayloadDepthError,
  sanitizePlainText,
  stripUnsafeKeys,
} from "@/security/sanitize";

describe("NoSQL key sanitization and plain-text cleanup", () => {
  it("strips MongoDB operator keys, dotted keys, and prototype pollution keys", () => {
    const raw = JSON.parse(
      '{"email":"user@example.com","$gt":"","nested":{"$ne":null,"a.b":"bad","safe":"ok"},"__proto__":{"polluted":true},"constructor":{"x":1}}'
    );

    const cleaned = stripUnsafeKeys(raw) as Record<string, unknown>;
    expect(cleaned.email).toBe("user@example.com");
    expect("$gt" in cleaned).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(cleaned, "__proto__")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(cleaned, "constructor")).toBe(false);

    const nested = cleaned.nested as Record<string, unknown>;
    expect(nested.safe).toBe("ok");
    expect("$ne" in nested).toBe(false);
    expect("a.b" in nested).toBe(false);
  });

  it("throws PayloadDepthError when nesting exceeds MAX_SANITIZE_DEPTH", () => {
    let deep: Record<string, unknown> = { leaf: "ok" };
    for (let i = 0; i <= MAX_SANITIZE_DEPTH + 1; i++) {
      deep = { child: deep };
    }

    expect(() => stripUnsafeKeys(deep)).toThrow(PayloadDepthError);
  });

  it("strips control characters and normalizes whitespace", () => {
    expect(sanitizePlainText("  Hello\u0000  World\t\t!  ")).toBe("Hello World !");
    expect(sanitizePlainText("Line 1\nLine 2\u0007", { multiline: true })).toBe("Line 1\nLine 2");
  });
});
