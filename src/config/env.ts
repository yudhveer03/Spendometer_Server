export function getServerEnv() {
  return {
    port: Number(process.env.PORT) || 4000,
    allowedOrigin: process.env.ALLOWED_ORIGIN?.trim().replace(/\/+$/, "") || "",
    publicSiteUrl: (process.env.PUBLIC_SITE_URL?.trim() || "http://localhost:3000").replace(
      /\/+$/,
      ""
    ),
    mongodbUri: process.env.MONGODB_URI?.trim() || "",
    upstashRedisRestUrl: process.env.UPSTASH_REDIS_REST_URL?.trim() || "",
    upstashRedisRestToken: process.env.UPSTASH_REDIS_REST_TOKEN?.trim() || "",
    turnstileSecretKey: process.env.TURNSTILE_SECRET_KEY?.trim() || "",
    resendApiKey: process.env.RESEND_API_KEY?.trim() || "",
    contactNotifyEmail: process.env.CONTACT_NOTIFY_EMAIL?.trim() || "",
    contactFromEmail:
      process.env.CONTACT_FROM_EMAIL?.trim() || "Spendometer <onboarding@resend.dev>",
    unsubscribeSecret: process.env.UNSUBSCRIBE_SECRET?.trim() || "",
    formTokenSecret: process.env.FORM_TOKEN_SECRET?.trim() || "",
    ipHashSecret: process.env.IP_HASH_SECRET?.trim() || "",
  };
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

export function getAllowedCorsOrigin(): string | null {
  const { allowedOrigin } = getServerEnv();
  const candidate = allowedOrigin || (!isProduction() ? "http://localhost:3000" : "");
  if (!candidate) {
    return null;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}
