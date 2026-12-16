# Spendometer API Server (`Spendometer_Server`)

Standalone Node.js + Express 5 + TypeScript backend API for **Spendometer**. Handles contact form submissions, double opt-in newsletter signups, confirmations, and unsubscribes while keeping `Spendometer_Client` purely static/frontend-only.

---

## Endpoints

| Method | Path                          | Purpose                                                                        |
| ------ | ----------------------------- | ------------------------------------------------------------------------------ |
| `GET`  | `/api/health`                 | Health check (`200 OK { ok: true }`); does not require MongoDB                 |
| `GET`  | `/api/contact/token`          | Issues server-signed HMAC render timestamp token (`Cache-Control: no-store`)   |
| `POST` | `/api/contact`                | Validates, checks Turnstile/honeypot/token, stores in MongoDB + optional email |
| `POST` | `/api/newsletter`             | Double opt-in signup (`pending` + 48h confirmation link via Resend)            |
| `POST` | `/api/newsletter/confirm`     | Verifies 48h confirm token, promotes to `subscribed`, sends welcome email once |
| `POST` | `/api/newsletter/unsubscribe` | Verifies HMAC unsubscribe token and marks `unsubscribed`                       |

---

## Local Development Setup

```bash
npm install
cp .env.example .env
npm run dev
```

The server listens on `http://localhost:4000` by default (`PORT=4000`). Point `Spendometer_Client` `NEXT_PUBLIC_API_BASE_URL=http://localhost:4000` and set `ALLOWED_ORIGIN=http://localhost:3000`.

### Scripts

```bash
npm test            # Run Vitest unit & Express route tests
npm run typecheck   # Typecheck src/ and tests/
npm run lint        # Run ESLint
npm run format      # Format with Prettier
npm run format:check
npm run build       # Compile TypeScript to dist/
npm start           # Run compiled server (node dist/index.js)
npm run audit:deps  # Check dependency vulnerabilities regularly
```

---

## Environment Variables

Copy `.env.example` to `.env` (never commit `.env`).

| Variable                   | Required?                  | Purpose                                                                             |
| -------------------------- | -------------------------- | ----------------------------------------------------------------------------------- |
| `PORT`                     | Auto on Render             | Listening port (defaults to `4000`)                                                 |
| `ALLOWED_ORIGIN`           | **Yes (prod)**             | Exact frontend origin allowed by CORS (fails closed if missing in prod)             |
| `PUBLIC_SITE_URL`          | **Yes (prod)**             | Frontend URL used in newsletter confirmation/unsubscribe links                      |
| `MONGODB_URI`              | **Yes (forms/newsletter)** | Least-privilege MongoDB Atlas connection string (lazy on requests)                  |
| `UPSTASH_REDIS_REST_URL`   | **Yes (prod)**             | Upstash Redis REST URL (fails closed with 503 if omitted in prod)                   |
| `UPSTASH_REDIS_REST_TOKEN` | **Yes (prod)**             | Upstash Redis REST token (local dev uses in-memory fallback when unset)             |
| `TURNSTILE_SECRET_KEY`     | **Yes (prod)**             | Cloudflare Turnstile secret key (fails closed with 503 if omitted in prod)          |
| `UNSUBSCRIBE_SECRET`       | **Yes (prod)**             | 16+ char secret for HMAC-signed newsletter confirm & unsubscribe tokens             |
| `FORM_TOKEN_SECRET`        | **Yes (prod)**             | 16+ char secret for contact form render tokens (falls back to `UNSUBSCRIBE_SECRET`) |
| `IP_HASH_SECRET`           | Recommended                | 16+ char HMAC key for hashing client IPs on `contact_submissions`                   |
| `RESEND_API_KEY`           | **Yes (prod newsletter)**  | Resend API key (required in prod for double opt-in confirmation emails)             |
| `CONTACT_NOTIFY_EMAIL`     | Optional                   | Inbox receiving contact submission alerts (disabled when empty)                     |
| `CONTACT_FROM_EMAIL`       | Optional                   | Verified sender identity in Resend                                                  |

---

## Deploying on Render

1. Push `Spendometer_Server/` to its GitHub repository.
2. Create a new **Web Service** on Render and connect the repo:
   - **Runtime:** Node
   - **Build Command:** `npm ci && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
3. Add **all** required production environment variables (`NODE_ENV=production` is set by Render, and `RENDER=true` is automatically provided by Render for trusted proxy headers):
   - `ALLOWED_ORIGIN=https://your-frontend-domain.com`
   - `PUBLIC_SITE_URL=https://your-frontend-domain.com`
   - `MONGODB_URI`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`
   - `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`
   - `UNSUBSCRIBE_SECRET`, `FORM_TOKEN_SECRET`, `IP_HASH_SECRET` (each 32+ random characters)
   - Optional: `CONTACT_NOTIFY_EMAIL`, `CONTACT_FROM_EMAIL`

### MongoDB Atlas Least-Privilege & Network Access

- Create a dedicated Atlas database user with **only** the `readWrite` role restricted to your `spendometer` database.
- Because Render free/standard services use dynamic outbound IPs unless static outbound IPs are enabled, configure Atlas Network Access accordingly (use paid static outbound IP allow-listing where available, or strong 32+ char credentials + TLS) and restrict to your personal IP during local-only testing.
