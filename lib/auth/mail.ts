import "server-only";

import nodemailer from "nodemailer";

// Login links go out by SMTP (SMTP_URL, e.g. smtps://user:pass@mail.example.am:465, and
// MAIL_FROM). Until a mail service is chosen (docs/backend-plan.md) there is none: then the link is
// written to the server log only when AUTH_DEV_LINKS=1 (a local machine), and an administrator
// gives links with scripts/auth/user.mts.
export function mailConfigured(): boolean {
  return Boolean(process.env.SMTP_URL) || process.env.AUTH_DEV_LINKS === "1";
}

export async function sendLoginLink(
  to: string,
  link: string,
  text: { subject: string; body: string },
): Promise<boolean> {
  if (process.env.SMTP_URL) {
    try {
      await nodemailer.createTransport(process.env.SMTP_URL).sendMail({
        from: process.env.MAIL_FROM ?? "no-reply@localhost",
        to,
        subject: text.subject,
        text: `${text.body}\n\n${link}\n`,
      });
      return true;
    } catch (err) {
      console.error("[auth] mail not sent:", err instanceof Error ? err.message : err);
      return false;
    }
  }
  if (process.env.AUTH_DEV_LINKS === "1") {
    console.log(`[auth] login link for ${to}: ${link}`);
    return true;
  }
  console.error("[auth] no mail service: set SMTP_URL (or AUTH_DEV_LINKS=1 on a local machine)");
  return false;
}
