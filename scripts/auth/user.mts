/**
 * Accounts from the command line (step 15, stage 4), for the administrator:
 *
 *   npm run user -- add editor@example.am --role editor   create (or change) an account, print a login link
 *   npm run user -- link editor@example.am                a new login link (15 minutes, one use)
 *   npm run user -- role editor@example.am admin          change the role: user | editor | admin
 *   npm run user -- disable editor@example.am             block the account and end its sessions
 *   npm run user -- enable editor@example.am
 *   npm run user -- list
 *
 * The link is printed here, not mailed: this is how the first admin gets in before a mail service
 * is set up. PUBLIC_SITE_URL (or SITE_URL) sets the address in the link (default http://localhost:3000).
 */
import { pathToFileURL } from "node:url";
import { audit, issueLoginToken, normalizeEmail, type Role } from "../../lib/auth/core.ts";
import { db } from "../../lib/db.ts";

const ROLES: Role[] = ["user", "editor", "admin"];

async function link(email: string) {
  // links asked for here do not count against the hourly limit of the login form
  await db().query("DELETE FROM login_tokens WHERE email = $1 AND used_at IS NULL", [email]);
  const token = await issueLoginToken(email, null);
  if (!token) throw new Error("no link: the account is disabled");
  const site = (process.env.PUBLIC_SITE_URL ?? process.env.SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
  console.log(`login link (15 min, one use): ${site}/hy/login/verify#${token}`);
}

async function main(argv: string[]) {
  const [cmd, rawEmail, arg] = argv.filter((a) => !a.startsWith("--"));
  const roleFlag = argv.includes("--role") ? argv[argv.indexOf("--role") + 1] : undefined;
  if (cmd === "list") {
    const { rows } = await db().query(
      `SELECT email, role, created_at::date AS created, last_login_at::date AS last_login,
              disabled_at IS NOT NULL AS disabled FROM users ORDER BY created_at`,
    );
    console.table(rows);
    return;
  }
  const email = normalizeEmail(rawEmail);
  if (!email) throw new Error("give an e-mail address");
  if (cmd === "add") {
    const role = (roleFlag ?? "user") as Role;
    if (!ROLES.includes(role)) throw new Error(`role is one of ${ROLES.join(", ")}`);
    const { rows } = await db().query<{ id: string }>(
      `INSERT INTO users (email, role) VALUES ($1, $2)
       ON CONFLICT (email) DO UPDATE SET role = EXCLUDED.role RETURNING id`,
      [email, role],
    );
    await audit(null, "user_add", `${rows[0].id} ${role}`);
    console.log(`${email}: ${role}`);
    await link(email);
  } else if (cmd === "link") {
    await link(email);
  } else if (cmd === "role") {
    const role = arg as Role;
    if (!ROLES.includes(role)) throw new Error(`role is one of ${ROLES.join(", ")}`);
    const { rows } = await db().query<{ id: string }>("UPDATE users SET role = $2 WHERE email = $1 RETURNING id", [email, role]);
    if (!rows.length) throw new Error("no such account");
    await audit(null, "user_role", `${rows[0].id} ${role}`);
    console.log(`${email}: ${role}`);
  } else if (cmd === "disable" || cmd === "enable") {
    const { rows } = await db().query<{ id: string }>(
      `UPDATE users SET disabled_at = ${cmd === "disable" ? "now()" : "NULL"} WHERE email = $1 RETURNING id`,
      [email],
    );
    if (!rows.length) throw new Error("no such account");
    if (cmd === "disable") await db().query("DELETE FROM sessions WHERE user_id = $1", [rows[0].id]);
    await audit(null, `user_${cmd}`, rows[0].id);
    console.log(`${email}: ${cmd}d`);
  } else {
    throw new Error("commands: add, link, role, disable, enable, list");
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main(process.argv.slice(2))
    .catch((err) => {
      console.error(err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(() => db().end());
}
