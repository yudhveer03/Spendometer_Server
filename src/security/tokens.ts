import crypto from "node:crypto";
import { getServerEnv, isProduction } from "../config/env";

const DEV_FALLBACK_SECRET = "spendometer-dev-only-unsubscribe-secret";
export const CONFIRM_TOKEN_TTL_MS = 48 * 60 * 60 * 1000;

interface ConfirmPayload {
  p: "nl-confirm";
  e: string;
  exp: number;
}

interface UnsubscribePayload {
  p: "nl-unsub";
  e: string;
}

function isValidEmailFormat(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function getHmacSecret(): string {
  const { unsubscribeSecret } = getServerEnv();
  if (unsubscribeSecret && unsubscribeSecret.length >= 16) {
    return unsubscribeSecret;
  }

  if (isProduction()) {
    throw new Error(
      "UNSUBSCRIBE_SECRET (at least 16 characters) must be configured in production."
    );
  }

  return DEV_FALLBACK_SECRET;
}

function signPayload(payloadObject: ConfirmPayload | UnsubscribePayload): string {
  const secret = getHmacSecret();
  const payload = Buffer.from(JSON.stringify(payloadObject), "utf8").toString("base64url");
  const signature = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function verifyAndDecodePayload(token: string): unknown | null {
  const trimmed = token.trim();
  const parts = trimmed.split(".");
  if (parts.length !== 2) return null;

  const [payload, providedSignature] = parts;
  if (!payload || !providedSignature) return null;

  try {
    const secret = getHmacSecret();
    const expectedSignature = crypto
      .createHmac("sha256", secret)
      .update(payload)
      .digest("base64url");

    const actualBuf = Buffer.from(providedSignature, "utf8");
    const expectedBuf = Buffer.from(expectedSignature, "utf8");

    if (actualBuf.length !== expectedBuf.length) {
      return null;
    }

    if (!crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      return null;
    }

    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export function createNewsletterConfirmToken(email: string, nowMs = Date.now()): string {
  const normalized = email.trim().toLowerCase();
  if (!isValidEmailFormat(normalized)) {
    throw new Error("Invalid email address for confirmation token.");
  }

  return signPayload({
    p: "nl-confirm",
    e: normalized,
    exp: nowMs + CONFIRM_TOKEN_TTL_MS,
  });
}

export function verifyNewsletterConfirmToken(token: string, nowMs = Date.now()): string | null {
  const decoded = verifyAndDecodePayload(token) as Partial<ConfirmPayload> | null;
  if (!decoded || decoded.p !== "nl-confirm" || typeof decoded.e !== "string") {
    return null;
  }
  if (typeof decoded.exp !== "number" || !Number.isFinite(decoded.exp) || nowMs > decoded.exp) {
    return null;
  }

  const email = decoded.e.trim().toLowerCase();
  return isValidEmailFormat(email) ? email : null;
}

export function createUnsubscribeToken(email: string): string {
  const normalized = email.trim().toLowerCase();
  if (!isValidEmailFormat(normalized)) {
    throw new Error("Invalid email address for unsubscribe token.");
  }

  return signPayload({
    p: "nl-unsub",
    e: normalized,
  });
}

export function verifyUnsubscribeToken(token: string): string | null {
  const decoded = verifyAndDecodePayload(token) as Partial<UnsubscribePayload> | null;
  if (!decoded || decoded.p !== "nl-unsub" || typeof decoded.e !== "string") {
    return null;
  }

  const email = decoded.e.trim().toLowerCase();
  return isValidEmailFormat(email) ? email : null;
}
