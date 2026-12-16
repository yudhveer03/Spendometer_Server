import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { getServerEnv, isProduction } from "../config/env";

export interface RateLimitOptions {
  key: string;
  prefix: string;
  limit: number;
  windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  unavailable?: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  store: "upstash" | "memory";
}

const memoryBuckets = new Map<string, number[]>();
const upstashLimiters = new Map<string, Ratelimit>();
let cachedRedisClient: Redis | null = null;
let cachedRedisConfigKey = "";

function getUpstashLimiter(prefix: string, limit: number, windowSeconds: number): Ratelimit | null {
  const { upstashRedisRestUrl, upstashRedisRestToken } = getServerEnv();
  if (!upstashRedisRestUrl || !upstashRedisRestToken) {
    return null;
  }

  const configKey = `${upstashRedisRestUrl}:${upstashRedisRestToken}`;
  if (cachedRedisConfigKey !== configKey) {
    cachedRedisClient = new Redis({
      url: upstashRedisRestUrl,
      token: upstashRedisRestToken,
    });
    cachedRedisConfigKey = configKey;
    upstashLimiters.clear();
  }

  const cacheKey = `${prefix}:${limit}:${windowSeconds}`;
  const existing = upstashLimiters.get(cacheKey);
  if (existing) {
    return existing;
  }

  if (!cachedRedisClient) {
    cachedRedisClient = new Redis({
      url: upstashRedisRestUrl,
      token: upstashRedisRestToken,
    });
  }

  const limiter = new Ratelimit({
    redis: cachedRedisClient,
    limiter: Ratelimit.slidingWindow(limit, `${windowSeconds} s`),
    prefix: `spendometer:${prefix}`,
    analytics: false,
  });

  upstashLimiters.set(cacheKey, limiter);
  return limiter;
}

function checkInMemoryRateLimit(
  bucketKey: string,
  limit: number,
  windowSeconds: number,
  nowMs = Date.now()
): RateLimitResult {
  const windowMs = windowSeconds * 1000;
  const cutoff = nowMs - windowMs;
  const timestamps = (memoryBuckets.get(bucketKey) || []).filter((ts) => ts > cutoff);

  if (timestamps.length >= limit) {
    const oldest = timestamps[0] ?? nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - nowMs) / 1000));
    memoryBuckets.set(bucketKey, timestamps);
    return {
      allowed: false,
      limit,
      remaining: 0,
      retryAfterSeconds,
      store: "memory",
    };
  }

  timestamps.push(nowMs);
  memoryBuckets.set(bucketKey, timestamps);

  if (memoryBuckets.size > 5000) {
    for (const [key, list] of memoryBuckets.entries()) {
      const fresh = list.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        memoryBuckets.delete(key);
      } else {
        memoryBuckets.set(key, fresh);
      }
    }
  }

  return {
    allowed: true,
    limit,
    remaining: Math.max(0, limit - timestamps.length),
    retryAfterSeconds: 0,
    store: "memory",
  };
}

/**
 * Enforces per-identifier sliding-window rate limits.
 * - Production (`NODE_ENV === "production"`): REQUIRES Upstash Redis and fails closed (`unavailable: true`)
 *   if credentials are missing or Upstash errors; never silently falls back to in-memory.
 * - Development/test: uses Upstash if configured, otherwise uses an in-memory sliding-window store.
 */
export async function checkRateLimit(
  options: RateLimitOptions,
  nowMs?: number
): Promise<RateLimitResult> {
  const prod = isProduction();
  const upstash = getUpstashLimiter(options.prefix, options.limit, options.windowSeconds);

  if (prod && !upstash) {
    console.error(
      "Rate limiting misconfigured: UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are required in production."
    );
    return {
      allowed: false,
      unavailable: true,
      limit: options.limit,
      remaining: 0,
      retryAfterSeconds: 60,
      store: "upstash",
    };
  }

  if (upstash) {
    try {
      const res = await upstash.limit(options.key);
      const retryAfterSeconds = res.success
        ? 0
        : Math.max(1, Math.ceil((res.reset - Date.now()) / 1000));
      return {
        allowed: res.success,
        limit: res.limit,
        remaining: Math.max(0, res.remaining),
        retryAfterSeconds,
        store: "upstash",
      };
    } catch {
      if (prod) {
        console.error("Upstash rate limit check failed in production.");
        return {
          allowed: false,
          unavailable: true,
          limit: options.limit,
          remaining: 0,
          retryAfterSeconds: 60,
          store: "upstash",
        };
      }
      return checkInMemoryRateLimit(
        `${options.prefix}:${options.key}`,
        options.limit,
        options.windowSeconds,
        nowMs
      );
    }
  }

  return checkInMemoryRateLimit(
    `${options.prefix}:${options.key}`,
    options.limit,
    options.windowSeconds,
    nowMs
  );
}

export function resetInMemoryRateLimitStore(): void {
  memoryBuckets.clear();
}

function parseValidIpHeader(rawHeader: string | string[] | undefined): string | null {
  if (!rawHeader) return null;
  const raw = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (!raw) return null;
  const candidate = raw.split(",")[0]?.trim();
  if (!candidate || candidate.length > 64) return null;
  return isIP(candidate) !== 0 ? candidate : null;
}

/**
 * Derives the client IP solely from trusted platform headers:
 * - On Render (`RENDER === "true"`), trusts `cf-connecting-ip`, then `true-client-ip`, then `x-real-ip`.
 * - Elsewhere, trusts `x-real-ip`.
 * Never trusts client-spoofable arbitrary `x-forwarded-for`.
 */
export function getClientIp(req: Pick<IncomingMessage, "headers">): string {
  if (process.env.RENDER === "true") {
    const cfIp = parseValidIpHeader(req.headers["cf-connecting-ip"]);
    if (cfIp) return cfIp;

    const trueClientIp = parseValidIpHeader(req.headers["true-client-ip"]);
    if (trueClientIp) return trueClientIp;
  }

  const realIp = parseValidIpHeader(req.headers["x-real-ip"]);
  if (realIp) return realIp;

  return "127.0.0.1";
}
