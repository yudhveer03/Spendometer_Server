import crypto from "node:crypto";
import { getServerEnv, isProduction } from "../config/env";

const DEV_FALLBACK_FORM_SECRET = "spendometer-dev-only-form-token-secret";

export const FORM_TOKEN_MIN_AGE_MS = 3 * 1000;
export const FORM_TOKEN_MAX_AGE_MS = 2 * 60 * 60 * 1000;

interface FormTokenPayload {
  p: "contact-form";
  ts: number;
  n: string;
}

export type FormTokenCheck =
  { ok: true; ageMs: number } | { ok: false; reason: "invalid" | "too_fast" | "expired" };

function getFormSecret(): string {
  const { formTokenSecret, unsubscribeSecret } = getServerEnv();
  const chosen = formTokenSecret || unsubscribeSecret;
  if (chosen && chosen.length >= 16) {
    return chosen;
  }

  if (isProduction()) {
    throw new Error(
      "FORM_TOKEN_SECRET (or UNSUBSCRIBE_SECRET, at least 16 chars) is required in production."
    );
  }

  return DEV_FALLBACK_FORM_SECRET;
}

export function createFormToken(nowMs = Date.now()): string {
  const secret = getFormSecret();
  const payloadObj: FormTokenPayload = {
    p: "contact-form",
    ts: nowMs,
    n: crypto.randomBytes(8).toString("base64url"),
  };
  const payload = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyFormToken(
  token: string,
  options: { minAgeMs?: number; maxAgeMs?: number; nowMs?: number } = {}
): FormTokenCheck {
  const minAgeMs = options.minAgeMs ?? FORM_TOKEN_MIN_AGE_MS;
  const maxAgeMs = options.maxAgeMs ?? FORM_TOKEN_MAX_AGE_MS;
  const nowMs = options.nowMs ?? Date.now();

  const parts = token.trim().split(".");
  if (parts.length !== 2) {
    return { ok: false, reason: "invalid" };
  }

  const [payload, providedSignature] = parts;
  if (!payload || !providedSignature) {
    return { ok: false, reason: "invalid" };
  }

  try {
    const secret = getFormSecret();
    const expectedSignature = crypto
      .createHmac("sha256", secret)
      .update(payload)
      .digest("base64url");

    const actualBuf = Buffer.from(providedSignature, "utf8");
    const expectedBuf = Buffer.from(expectedSignature, "utf8");

    if (actualBuf.length !== expectedBuf.length) {
      return { ok: false, reason: "invalid" };
    }

    if (!crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      return { ok: false, reason: "invalid" };
    }

    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    ) as Partial<FormTokenPayload>;

    if (
      !parsed ||
      parsed.p !== "contact-form" ||
      typeof parsed.ts !== "number" ||
      !Number.isFinite(parsed.ts) ||
      typeof parsed.n !== "string"
    ) {
      return { ok: false, reason: "invalid" };
    }

    const ageMs = nowMs - parsed.ts;
    if (ageMs < minAgeMs) {
      return { ok: false, reason: "too_fast" };
    }
    if (ageMs > maxAgeMs) {
      return { ok: false, reason: "expired" };
    }

    return { ok: true, ageMs };
  } catch {
    return { ok: false, reason: "invalid" };
  }
}
