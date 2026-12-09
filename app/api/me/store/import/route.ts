import type { NextRequest } from "next/server";
import { importStore, storeProblem } from "@/lib/auth/core";
import { currentUser, sameOrigin } from "@/lib/auth/session";

/** First login: merges the browser's stores into the account once and returns the result. */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return Response.json({ ok: false }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "login required" }, { status: 401 });
  let values: unknown;
  try {
    values = (await request.json()).values ?? {};
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  const problem = storeProblem(values);
  if (problem) return Response.json({ ok: false, error: problem }, { status: 400 });
  try {
    return Response.json({ ok: true, values: await importStore(user.id, values as Record<string, unknown>) });
  } catch (err) {
    console.error("[auth] store import:", err instanceof Error ? err.message : err);
    return Response.json({ ok: false, error: "limit" }, { status: 413 });
  }
}
