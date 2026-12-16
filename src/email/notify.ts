import { getServerEnv } from "../config/env";

interface ContactNotificationPayload {
  name: string;
  email: string;
  subject: string;
  message: string;
}

export async function sendContactNotificationEmail(
  payload: ContactNotificationPayload
): Promise<void> {
  const { resendApiKey, contactNotifyEmail, contactFromEmail } = getServerEnv();
  if (!resendApiKey || !contactNotifyEmail) {
    return;
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: contactFromEmail,
        to: [contactNotifyEmail],
        reply_to: payload.email,
        subject: `[Spendometer Contact] ${payload.subject}`,
        text: [
          `From: ${payload.name} <${payload.email}>`,
          `Subject: ${payload.subject}`,
          "",
          payload.message,
        ].join("\n"),
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      console.error("Contact notification delivery failed with status:", response.status);
    }
  } catch {
    console.error("Contact notification delivery failed.");
  }
}

export async function sendNewsletterConfirmationEmail(
  email: string,
  confirmUrl: string
): Promise<void> {
  const { resendApiKey, contactFromEmail } = getServerEnv();
  if (!resendApiKey) {
    return;
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: contactFromEmail,
        to: [email],
        subject: "Confirm your Spendometer newsletter subscription",
        text: [
          "Please confirm your subscription to Spendometer — Finance & Automobile Guides for India.",
          "",
          `Confirm your subscription (link expires in 48 hours): ${confirmUrl}`,
          "",
          "If you did not request this, you can safely ignore this email.",
        ].join("\n"),
      }),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      console.error("Newsletter confirmation email failed with status:", response.status);
    }
  } catch {
    console.error("Newsletter confirmation email delivery failed.");
  }
}

export async function sendNewsletterWelcomeEmail(
  email: string,
  unsubscribeUrl: string
): Promise<void> {
  const { resendApiKey, contactFromEmail } = getServerEnv();
  if (!resendApiKey) {
    return;
  }

  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: contactFromEmail,
        to: [email],
        subject: "You're subscribed to Spendometer updates",
        text: [
          "Your Spendometer newsletter subscription is confirmed.",
          "",
          `You can unsubscribe at any time using this link: ${unsubscribeUrl}`,
        ].join("\n"),
      }),
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    console.error("Newsletter welcome email delivery failed.");
  }
}
