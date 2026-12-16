# Security Policy & Architecture (`Spendometer_Server`)

## 1. What Is Protected

- **HTTP Security Headers & Strict CORS (`src/app.ts`):**
  - Uses `helmet()` for baseline response hardening and disables `X-Powered-By`.
  - Strict single-origin CORS allows **only** `ALLOWED_ORIGIN` and fails closed (`403 Forbidden`) on mismatched `Origin` headers or when `ALLOWED_ORIGIN` is missing in production.
- **Trusted Proxy & Anti-Spoof Client IP (`src/app.ts`, `src/security/rate-limit.ts`):**
  - Sets `app.set("trust proxy", 1)` for Render.
  - Derives client IP solely from `cf-connecting-ip` / `true-client-ip` when `RENDER=true`, else `x-real-ip` (validated via `node:net` `isIP`), ignoring spoofable arbitrary `x-forwarded-for` headers.
- **Distributed Rate Limiting (`src/security/rate-limit.ts`):**
  - Production **requires** Upstash Redis (`503` fail closed if credentials are unset or unreachable—never silently falls back to per-instance memory).
  - Enforces sliding-window limits: `/api/contact` (`5 / 15 min` per IP), `/api/contact/token` (`30 / 15 min` per IP), `/api/newsletter` (`10 / 15 min` per IP + `3 / hour` per email hash), `/api/newsletter/confirm` and `/api/newsletter/unsubscribe` (`10 / 15 min` per IP).
- **Input Validation, Size Limits & NoSQL Injection Protection (`src/middleware/body-limit.ts`, `src/security/sanitize.ts`, `src/security/validation.ts`):**
  - Enforces `application/json` (`415`), byte size limits (`16 KB` contact, `4 KB` newsletter -> `413`), and nesting depth (`<= 12`, throwing `400` if exceeded).
  - Strips keys starting with `$`, keys containing `.`, and `__proto__`/`constructor`/`prototype`, then validates strictly with Zod and picks explicit fields for Mongoose strict schemas (`strict: true`, `strictQuery: true`).
- **Bot & Replay Protection:**
  - Server-signed HMAC contact form render token (`minAge: 3s`, `maxAge: 2h`, verified via `crypto.timingSafeEqual`), hidden honeypot field, and mandatory Cloudflare Turnstile in production (`503` fail closed if secret is unset).
  - Newsletter double opt-in (`pending` -> 48-hour HMAC confirmation token -> `subscribed`), replay-safe welcome email (sent only on first transition to `subscribed`), `unsubscribed` preservation, generic anti-enumeration responses, and `503` fail closed in production when `RESEND_API_KEY` is missing.
- **Privacy & Retention (`src/security/ip-hash.ts`, `src/db/models/ContactSubmission.ts`):**
  - Client IP is keyed with `HMAC-SHA256` (`IP_HASH_SECRET`) instead of unsalted SHA-256 (omitted if secret unset).
  - `contact_submissions` enforces a 365-day MongoDB TTL index (`contact_ttl_365d`) on `createdAt`.
- **Error & Supply Chain Hygiene:**
  - Generic JSON error messages (never leaking stack traces, Mongoose internals, or secrets), `405` on unexpected HTTP methods, pinned dependencies, and `npm run audit:deps`.

## 2. What Is Not Covered

- **Volumetric Network/Transport DDoS:** Relies on Render / Cloudflare edge network mitigation before traffic reaches Node.js.
- **Authentication / User Roles / File Uploads:** Intentionally omitted in this architecture to minimize attack surface.
- **Frontend CSP & Static Assets:** Configured and verified inside `Spendometer_Client`.

## 3. Pre-Launch Security Checklist

- [ ] Set `NODE_ENV=production`, `ALLOWED_ORIGIN`, `PUBLIC_SITE_URL`, `MONGODB_URI`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, `UNSUBSCRIBE_SECRET`, `FORM_TOKEN_SECRET`, and `IP_HASH_SECRET` on Render.
- [ ] Verify `UNSUBSCRIBE_SECRET`, `FORM_TOKEN_SECRET`, and `IP_HASH_SECRET` are distinct random strings of 32+ characters.
- [ ] Verify MongoDB Atlas user has `readWrite` permissions scoped strictly to the `spendometer` database.
- [ ] Confirm `GET /api/health` returns `200 { ok: true }`, disallowed CORS origins return `403`, and `POST` without Turnstile in prod returns `400`/`503`.
- [ ] Run `npm run format:check`, `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`, and `npm run audit:deps` before every release.
