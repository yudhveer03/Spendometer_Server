import { describe, expect, it } from "vitest";
import {
  CONTACT_MAX_BYTES,
  ContactSubmissionSchema,
  NewsletterSubscribeSchema,
  parseAndSanitizeJsonString,
} from "@/security/validation";

describe("API request validation and size limits", () => {
  it("rejects oversized payloads with 413", () => {
    const huge = JSON.stringify({ message: "a".repeat(20_000) });
    expect(() => parseAndSanitizeJsonString(huge, CONTACT_MAX_BYTES)).toThrow(/size limit/);

    try {
      parseAndSanitizeJsonString(huge, CONTACT_MAX_BYTES);
    } catch (err) {
      expect((err as { status: number }).status).toBe(413);
    }
  });

  it("rejects overly deep JSON nesting with 400", () => {
    let deep: Record<string, unknown> = { email: "user@example.com" };
    for (let i = 0; i < 15; i++) {
      deep = { nested: deep };
    }

    try {
      parseAndSanitizeJsonString(JSON.stringify(deep), CONTACT_MAX_BYTES);
      expect.unreachable("Expected depth error");
    } catch (err) {
      expect((err as { status: number }).status).toBe(400);
    }
  });

  it("validates contact form entries and requires server formToken", () => {
    const valid = ContactSubmissionSchema.safeParse({
      name: "Rohan",
      email: "ROHAN@Example.com ",
      subject: "Question on SIP calculator",
      message: "Can you explain how step-up SIP works each year?",
      formToken: "signed-payload-part.signed-hmac-signature",
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.email).toBe("rohan@example.com");
    }

    const missingToken = ContactSubmissionSchema.safeParse({
      name: "Rohan",
      email: "rohan@example.com",
      subject: "Question on SIP calculator",
      message: "Can you explain how step-up SIP works each year?",
    });
    expect(missingToken.success).toBe(false);
  });

  it("validates newsletter emails strictly", () => {
    expect(NewsletterSubscribeSchema.safeParse({ email: "user@domain.in" }).success).toBe(true);
    expect(NewsletterSubscribeSchema.safeParse({ email: "not-an-email" }).success).toBe(false);
  });
});
