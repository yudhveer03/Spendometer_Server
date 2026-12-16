import crypto from "node:crypto";
import { getServerEnv } from "../config/env";

/**
 * Computes a keyed HMAC-SHA256 hash of a client IP using IP_HASH_SECRET.
 * Returns undefined if IP_HASH_SECRET is not configured, ensuring unsalted IP hashes
 * are never stored.
 */
export function hashClientIp(ip: string): string | undefined {
  const { ipHashSecret } = getServerEnv();
  if (!ipHashSecret || ipHashSecret.length < 16) {
    return undefined;
  }

  return crypto.createHmac("sha256", ipHashSecret).update(ip).digest("hex");
}
