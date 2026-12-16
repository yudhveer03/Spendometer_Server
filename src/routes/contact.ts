import { Router } from "express";
import { ContactSubmission } from "../db/models/ContactSubmission";
import { connectToDatabase, DatabaseConfigError } from "../db/mongoose";
import { sendContactNotificationEmail } from "../email/notify";
import { methodNotAllowed, requireJsonBody } from "../middleware/body-limit";
import { createFormToken, verifyFormToken } from "../security/form-token";
import { hashClientIp } from "../security/ip-hash";
import { checkRateLimit, getClientIp } from "../security/rate-limit";
import { verifyTurnstile } from "../security/turnstile";
import { CONTACT_MAX_BYTES, ContactSubmissionSchema } from "../security/validation";

export const contactRouter = Router();

contactRouter.get("/contact/token", async (req, res) => {
  const clientIp = getClientIp(req);

  const rate = await checkRateLimit({
    key: clientIp,
    prefix: "contact-token",
    limit: 30,
    windowSeconds: 900,
  });

  res.setHeader("Cache-Control", "no-store, max-age=0");

  if (rate.unavailable) {
    res.status(503).json({ ok: false, error: "Service temporarily unavailable." });
    return;
  }

  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfterSeconds));
    res.status(429).json({ ok: false, error: "Too many requests. Please try again shortly." });
    return;
  }

  try {
    const formToken = createFormToken();
    res.status(200).json({ ok: true, formToken });
  } catch {
    console.error("Failed to issue contact form token.");
    res.status(503).json({ ok: false, error: "Service temporarily unavailable." });
  }
});

contactRouter.all("/contact/token", methodNotAllowed("GET"));

contactRouter.post("/contact", requireJsonBody(CONTACT_MAX_BYTES), async (req, res) => {
  const clientIp = getClientIp(req);

  const rate = await checkRateLimit({
    key: clientIp,
    prefix: "contact",
    limit: 5,
    windowSeconds: 900,
  });

  if (rate.unavailable) {
    res.status(503).json({ ok: false, error: "Contact submissions are temporarily unavailable." });
    return;
  }

  if (!rate.allowed) {
    res.setHeader("Retry-After", String(rate.retryAfterSeconds));
    res
      .status(429)
      .json({ ok: false, error: "Too many messages sent. Please try again in a few minutes." });
    return;
  }

  const parsed = ContactSubmissionSchema.safeParse(res.locals.sanitizedBody);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || "Please check your form entries.";
    res.status(400).json({ ok: false, error: firstIssue });
    return;
  }

  const data = parsed.data;

  if (data.website.trim().length > 0) {
    res.status(400).json({ ok: false, error: "Submission rejected." });
    return;
  }

  let tokenCheck;
  try {
    tokenCheck = verifyFormToken(data.formToken);
  } catch {
    res.status(503).json({ ok: false, error: "Contact submissions are temporarily unavailable." });
    return;
  }

  if (!tokenCheck.ok) {
    const msg =
      tokenCheck.reason === "too_fast"
        ? "Please wait a moment before submitting the form."
        : "Your form session expired. Please refresh and try again.";
    res.status(400).json({ ok: false, error: msg });
    return;
  }

  const turnstile = await verifyTurnstile(data.turnstileToken, clientIp);
  if (!turnstile.ok) {
    if (turnstile.misconfigured) {
      res
        .status(503)
        .json({ ok: false, error: "Contact submissions are temporarily unavailable." });
      return;
    }
    res.status(400).json({ ok: false, error: "Security verification failed. Please retry." });
    return;
  }

  try {
    await connectToDatabase();

    const ipHash = hashClientIp(clientIp);
    await ContactSubmission.create({
      name: data.name,
      email: data.email,
      subject: data.subject,
      message: data.message,
      ...(ipHash ? { ipHash } : {}),
    });

    await sendContactNotificationEmail({
      name: data.name,
      email: data.email,
      subject: data.subject,
      message: data.message,
    });

    res.status(201).json({ ok: true, message: "Thank you. Your message has been received." });
  } catch (err) {
    if (err instanceof DatabaseConfigError) {
      res
        .status(503)
        .json({ ok: false, error: "Contact submissions are temporarily unavailable." });
      return;
    }
    console.error("Contact submission error");
    res
      .status(500)
      .json({ ok: false, error: "Unable to save your message right now. Please try again later." });
  }
});

contactRouter.all("/contact", methodNotAllowed("POST"));
