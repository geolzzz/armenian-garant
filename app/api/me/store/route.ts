import type { NextRequest } from "next/server";
import { readStore, storeProblem, writeStore } from "@/lib/auth/core";
import { currentUser, sameOrigin } from "@/lib/auth/session";

const NO_STORE = { "cache-control": "no-store" };

/** The account's copy of the browser stores (bookmarks, journal, follows, profile, marks). */
export async function GET() {
  const user = await currentUser();
  if (!user) return Response.json({ error: "login required" }, { status: 401, headers: NO_STORE });
  return Response.json({ values: await readStore(user.id), imported: user.storeImported }, { headers: NO_STORE });
}

/** Saves changed keys: {values: {key: value | null}}. */
export async function PUT(request: NextRequest) {
  if (!sameOrigin(request)) return Response.json({ ok: false }, { status: 403 });
  const user = await currentUser();
  if (!user) return Response.json({ error: "login required" }, { status: 401 });
  let values: unknown;
  try {
    values = (await request.json()).values;
  } catch {
    return Response.json({ ok: false }, { status: 400 });
  }
  const problem = storeProblem(values);
  if (problem) return Response.json({ ok: false, error: problem }, { status: 400 });
  try {
    await writeStore(user.id, values as Record<string, unknown>);
  } catch {
    return Response.json({ ok: false, error: "limit" }, { status: 413 });
  }
  return Response.json({ ok: true });
}
