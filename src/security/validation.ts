import { z } from "zod";
import { PayloadDepthError, sanitizePlainText, stripUnsafeKeys } from "./sanitize";

export const CONTACT_MAX_BYTES = 16 * 1024;
export const NEWSLETTER_MAX_BYTES = 4 * 1024;

export class RequestValidationError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/**
 * Validates raw JSON payload string against UTF-8 byte limits, object structure,
 * nesting depth, and NoSQL unsafe keys.
 */
export function parseAndSanitizeJsonString(rawBody: string, maxBytes: number): unknown {
  if (Buffer.byteLength(rawBody, "utf8") > maxBytes) {
    throw new RequestValidationError("Request payload exceeds size limit.", 413);
  }

  if (!rawBody.trim()) {
    throw new RequestValidationError("Request body cannot be empty.", 400);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new RequestValidationError("Invalid JSON request body.", 400);
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new RequestValidationError("JSON body must be an object.", 400);
  }

  try {
    return stripUnsafeKeys(parsed);
  } catch (err) {
    if (err instanceof PayloadDepthError) {
      throw new RequestValidationError(err.message, 400);
    }
    throw new RequestValidationError("Invalid request payload.", 400);
  }
}

const EmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(5, "Enter a valid email address.")
  .max(254, "Email address is too long.")
  .email("Enter a valid email address.");

export const ContactSubmissionSchema = z.object({
  name: z
    .string()
    .transform((v) => sanitizePlainText(v))
    .pipe(z.string().min(2, "Name must be at least 2 characters.").max(100, "Name is too long.")),
  email: EmailSchema,
  subject: z
    .string()
    .transform((v) => sanitizePlainText(v))
    .pipe(
      z.string().min(3, "Subject must be at least 3 characters.").max(150, "Subject is too long.")
    ),
  message: z
    .string()
    .transform((v) => sanitizePlainText(v, { multiline: true }))
    .pipe(
      z
        .string()
        .min(10, "Message must be at least 10 characters.")
        .max(2000, "Message cannot exceed 2000 characters.")
    ),
  website: z.string().max(200).optional().default(""),
  formToken: z.string().trim().min(16, "Missing form verification token.").max(512),
  turnstileToken: z.string().max(4096).optional().default(""),
});

export type ContactSubmissionInput = z.infer<typeof ContactSubmissionSchema>;

export const NewsletterSubscribeSchema = z.object({
  email: EmailSchema,
  website: z.string().max(200).optional().default(""),
  turnstileToken: z.string().max(4096).optional().default(""),
});

export const NewsletterTokenSchema = z.object({
  token: z.string().trim().min(16, "Invalid token.").max(1024),
});
