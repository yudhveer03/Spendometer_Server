import crypto from "node:crypto";
import { Router } from "express";
import { getServerEnv, isProduction } from "../config/env";
import { NewsletterSubscriber } from "../db/models/NewsletterSubscriber";
import { connectToDatabase, DatabaseConfigError } from "../db/mongoose";
import { sendNewsletterConfirmationEmail, sendNewsletterWelcomeEmail } from "../email/notify";
import { methodNotAllowed, requireJsonBody } from "../middleware/body-limit";
import { checkRateLimit, getClientIp } from "../security/rate-limit";
import {
  createNewsletterConfirmToken,
  createUnsubscribeToken,
  verifyNewsletterConfirmToken,
  verifyUnsubscribeToken,
} from "../security/tokens";
import { verifyTurnstile } from "../security/turnstile";
import {
  NEWSLETTER_MAX_BYTES,
  NewsletterSubscribeSchema,
  NewsletterTokenSchema,
} from "../security/validation";

const GENERIC_SUCCESS_MESSAGE =
  "If your email address is valid, please check your inbox for a confirmation link.";

export const newsletterRouter = Router();

newsletterRouter.post("/newsletter", requireJsonBody(NEWSLETTER_MAX_BYTES), async (req, res) => {
  const clientIp = getClientIp(req);

  const ipRate = await checkRateLimit({
    key: clientIp,
    prefix: "newsletter-ip",
    limit: 10,
    windowSeconds: 900,
  });

  if (ipRate.unavailable) {
    res.status(503).json({ ok: false, error: "Newsletter signups are temporarily unavailable." });
    return;
  }

  if (!ipRate.allowed) {
    res.setHeader("Retry-After", String(ipRate.retryAfterSeconds));
    res
      .status(429)
      .json({ ok: false, error: "Too many requests. Please wait a few minutes and try again." });
    return;
  }

  const parsed = NewsletterSubscribeSchema.safeParse(res.locals.sanitizedBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || "Enter a valid email address.";
    res.status(400).json({ ok: false, error: firstIssue });
    return;
  }

  const { email, website, turnstileToken } = parsed.data;

  if (website.trim().length > 0) {
    res.status(400).json({ ok: false, error: "Subscription rejected." });
    return;
  }

  const turnstile = await verifyTurnstile(turnstileToken, clientIp);
  if (!turnstile.ok) {
    if (turnstile.misconfigured) {
      res.status(503).json({ ok: false, error: "Newsletter signups are temporarily unavailable." });
      return;
    }
    res.status(400).json({ ok: false, error: "Security verification failed. Please retry." });
    return;
  }

  // Fail closed in production if email delivery is unconfigured so signups never
  // enter `pending` without sending the required confirmation link.
  const { publicSiteUrl, resendApiKey } = getServerEnv();
  if (isProduction() && !resendApiKey) {
    console.error("Newsletter misconfigured: RESEND_API_KEY is required in production.");
    res.status(503).json({ ok: false, error: "Newsletter signups are temporarily unavailable." });
    return;
  }

  const emailHash = crypto.createHash("sha256").update(email).digest("hex");
  const emailRate = await checkRateLimit({
    key: emailHash,
    prefix: "newsletter-email",
    limit: 3,
    windowSeconds: 3600,
  });

  if (emailRate.unavailable) {
    res.status(503).json({ ok: false, error: "Newsletter signups are temporarily unavailable." });
    return;
  }

  if (!emailRate.allowed) {
    res.setHeader("Retry-After", String(emailRate.retryAfterSeconds));
    res
      .status(429)
      .json({ ok: false, error: "Too many attempts for this email. Please try again later." });
    return;
  }

  try {
    await connectToDatabase();

    const existing = await NewsletterSubscriber.findOne({ email }).select("status").lean();

    if (!existing) {
      await NewsletterSubscriber.create({
        email,
        status: "pending",
        pendingAt: new Date(),
      });
    } else if (existing.status === "pending") {
      await NewsletterSubscriber.updateOne({ email }, { $set: { pendingAt: new Date() } });
    }

    if (!existing || existing.status === "pending" || existing.status === "unsubscribed") {
      const confirmToken = createNewsletterConfirmToken(email);
      const confirmUrl = `${publicSiteUrl}/newsletter/confirm?token=${encodeURIComponent(
        confirmToken
      )}`;
      await sendNewsletterConfirmationEmail(email, confirmUrl);
    }

    res.status(200).json({ ok: true, message: GENERIC_SUCCESS_MESSAGE });
  } catch (err) {
    if (err instanceof DatabaseConfigError) {
      res.status(503).json({ ok: false, error: "Newsletter signups are temporarily unavailable." });
      return;
    }
    console.error("Newsletter subscription error");
    res.status(500).json({
      ok: false,
      error: "Unable to process subscription right now. Please try again later.",
    });
  }
});

newsletterRouter.all("/newsletter", methodNotAllowed("POST"));

newsletterRouter.post(
  "/newsletter/confirm",
  requireJsonBody(NEWSLETTER_MAX_BYTES),
  async (req, res) => {
    const clientIp = getClientIp(req);

    const rate = await checkRateLimit({
      key: clientIp,
      prefix: "newsletter-confirm",
      limit: 10,
      windowSeconds: 900,
    });

    if (rate.unavailable) {
      res
        .status(503)
        .json({ ok: false, error: "Confirmation service is temporarily unavailable." });
      return;
    }

    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSeconds));
      res.status(429).json({ ok: false, error: "Too many requests. Please try again later." });
      return;
    }

    const parsed = NewsletterTokenSchema.safeParse(res.locals.sanitizedBody);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Invalid confirmation link." });
      return;
    }

    let verifiedEmail: string | null;
    try {
      verifiedEmail = verifyNewsletterConfirmToken(parsed.data.token);
    } catch {
      res
        .status(503)
        .json({ ok: false, error: "Confirmation service is temporarily unavailable." });
      return;
    }

    if (!verifiedEmail) {
      res.status(400).json({ ok: false, error: "Invalid or expired confirmation link." });
      return;
    }

    try {
      await connectToDatabase();

      // Only transition non-subscribed accounts so replay calls never re-send welcome emails.
      const updatedPrevious = await NewsletterSubscriber.findOneAndUpdate(
        { email: verifiedEmail, status: { $ne: "subscribed" } },
        {
          $set: {
            email: verifiedEmail,
            status: "subscribed",
            subscribedAt: new Date(),
          },
          $unset: {
            unsubscribedAt: 1,
            pendingAt: 1,
          },
        },
        { returnDocument: "before" }
      );

      let shouldSendWelcome = Boolean(updatedPrevious);

      if (!updatedPrevious) {
        const existing = await NewsletterSubscriber.findOne({ email: verifiedEmail })
          .select("status")
          .lean();

        if (!existing) {
          await NewsletterSubscriber.create({
            email: verifiedEmail,
            status: "subscribed",
            subscribedAt: new Date(),
          });
          shouldSendWelcome = true;
        }
      }

      if (shouldSendWelcome) {
        const { publicSiteUrl } = getServerEnv();
        const unsubscribeToken = createUnsubscribeToken(verifiedEmail);
        const unsubscribeUrl = `${publicSiteUrl}/newsletter/unsubscribe?token=${encodeURIComponent(
          unsubscribeToken
        )}`;
        await sendNewsletterWelcomeEmail(verifiedEmail, unsubscribeUrl);
      }

      res
        .status(200)
        .json({ ok: true, message: "Your Spendometer newsletter subscription is now confirmed." });
    } catch (err) {
      if (err instanceof DatabaseConfigError) {
        res
          .status(503)
          .json({ ok: false, error: "Confirmation service is temporarily unavailable." });
        return;
      }
      console.error("Newsletter confirmation error");
      res.status(500).json({ ok: false, error: "Unable to confirm subscription right now." });
    }
  }
);

newsletterRouter.all("/newsletter/confirm", methodNotAllowed("POST"));

newsletterRouter.post(
  "/newsletter/unsubscribe",
  requireJsonBody(NEWSLETTER_MAX_BYTES),
  async (req, res) => {
    const clientIp = getClientIp(req);

    const rate = await checkRateLimit({
      key: clientIp,
      prefix: "newsletter-unsubscribe",
      limit: 10,
      windowSeconds: 900,
    });

    if (rate.unavailable) {
      res.status(503).json({ ok: false, error: "Unsubscribe service is temporarily unavailable." });
      return;
    }

    if (!rate.allowed) {
      res.setHeader("Retry-After", String(rate.retryAfterSeconds));
      res.status(429).json({ ok: false, error: "Too many requests. Please try again later." });
      return;
    }

    const parsed = NewsletterTokenSchema.safeParse(res.locals.sanitizedBody);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Invalid unsubscribe link." });
      return;
    }

    let verifiedEmail: string | null;
    try {
      verifiedEmail = verifyUnsubscribeToken(parsed.data.token);
    } catch {
      res.status(503).json({ ok: false, error: "Unsubscribe service is temporarily unavailable." });
      return;
    }

    if (!verifiedEmail) {
      res.status(400).json({ ok: false, error: "Invalid or expired unsubscribe token." });
      return;
    }

    try {
      await connectToDatabase();

      await NewsletterSubscriber.findOneAndUpdate(
        { email: verifiedEmail },
        {
          $set: {
            status: "unsubscribed",
            unsubscribedAt: new Date(),
          },
        }
      );

      res
        .status(200)
        .json({ ok: true, message: "You have been unsubscribed from Spendometer updates." });
    } catch (err) {
      if (err instanceof DatabaseConfigError) {
        res
          .status(503)
          .json({ ok: false, error: "Unsubscribe service is temporarily unavailable." });
        return;
      }
      console.error("Newsletter unsubscribe error");
      res
        .status(500)
        .json({ ok: false, error: "Unable to complete unsubscribe request right now." });
    }
  }
);

newsletterRouter.all("/newsletter/unsubscribe", methodNotAllowed("POST"));
