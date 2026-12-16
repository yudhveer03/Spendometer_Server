import { getServerEnv, isProduction } from "../config/env";

interface TurnstileVerifyResponse {
  success: boolean;
}

export interface TurnstileVerificationResult {
  ok: boolean;
  misconfigured?: boolean;
}

/**
 * Verifies a Cloudflare Turnstile token.
 * - Production (`NODE_ENV === "production"`): MANDATORY and fails closed (`misconfigured: true`)
 *   if TURNSTILE_SECRET_KEY is missing.
 * - Development/test: optional when key is omitted; enforced if configured.
 */
export async function verifyTurnstile(
  token: string,
  remoteIp?: string
): Promise<TurnstileVerificationResult> {
  const { turnstileSecretKey } = getServerEnv();

  if (!turnstileSecretKey) {
    if (isProduction()) {
      console.error("Turnstile misconfigured: TURNSTILE_SECRET_KEY is required in production.");
      return { ok: false, misconfigured: true };
    }
    return { ok: true };
  }

  if (!token || !token.trim()) {
    return { ok: false, misconfigured: false };
  }

  try {
    const formData = new URLSearchParams({
      secret: turnstileSecretKey,
      response: token.trim(),
      ...(remoteIp ? { remoteip: remoteIp } : {}),
    });

    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData.toString(),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      return { ok: false, misconfigured: false };
    }

    const data = (await response.json()) as TurnstileVerifyResponse;
    return { ok: data.success === true, misconfigured: false };
  } catch {
    return { ok: false, misconfigured: false };
  }
}
