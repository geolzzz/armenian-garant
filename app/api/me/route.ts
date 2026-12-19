import { connection } from "next/server";
import { mailConfigured } from "@/lib/auth/mail";
import { accountsEnabled, currentUser } from "@/lib/auth/session";

/** Who is logged in; `enabled` says whether login is offered at all on this server. */
export async function GET() {
  // answered per request: the session cookie and the server settings, never at build time
  await connection();
  const user = await currentUser();
  return Response.json(
    {
      enabled: accountsEnabled() && mailConfigured(),
      user: user ? { email: user.email, role: user.role, storeImported: user.storeImported } : null,
    },
    { headers: { "cache-control": "no-store" } },
  );
}
