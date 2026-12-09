import { createTranslator } from "next-intl";
import type { NextRequest } from "next/server";
import { clientIp, limited } from "@/lib/ai/rate-limit";
import { TOKEN_MINUTES, issueLoginToken, normalizeEmail, safeNext } from "@/lib/auth/core";
import { mailConfigured, sendLoginLink } from "@/lib/auth/mail";
import { accountsEnabled, sameOrigin } from "@/lib/auth/session";
import { routing, type Locale } from "@/i18n/routing";

const PER_WINDOW = Number(process.env.LOGIN_PER_10MIN ?? 10);

/**
 * Sends a login link. The answer is the same whether or not the address has an account, so the
 * form cannot be used to find out who is registered.
 */
export async function POST(request: NextRequest) {
  if (!accountsEnabled() || !mailConfigured())
    return Response.json({ ok: false, error: "unavailable" }, { status: 503 });
  if (!sameOrigin(request)) return Response.json({ ok: false }, { status: 403 });
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  const email = normalizeEmail(body.email);
  if (!email) return Response.json({ ok: false, error: "email" }, { status: 400 });
  if (limited("login", clientIp(request.headers), PER_WINDOW))
    return Response.json({ ok: false, error: "limit" }, { status: 429 });
  const locale: Locale = routing.locales.includes(body.locale as Locale)
    ? (body.locale as Locale)
    : routing.defaultLocale;

  const token = await issueLoginToken(email, safeNext(body.next));
  if (token) {
    const site = process.env.SITE_URL?.replace(/\/$/, "") ?? request.nextUrl.origin;
    const link = `${site}/${locale}/login/verify#${token}`;
    const messages = (await import(`@/messages/${locale}.json`)).default;
    const t = createTranslator({ locale, messages, namespace: "Account" });
    await sendLoginLink(email, link, {
      subject: t("mailSubject"),
      body: t("mailBody", { minutes: TOKEN_MINUTES }),
    });
  }
  return Response.json({ ok: true });
}
