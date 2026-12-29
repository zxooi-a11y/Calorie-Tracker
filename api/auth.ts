import { randomBytes } from "node:crypto";
import { query } from "./_lib/db.js";
import { fail, route, sha, type User } from "./_lib/http.js";
import { checkNewPassword, hashPassword, passwordMatches } from "./_lib/password.js";

const MAX_TRIES = 8;

/** Counted before the password is checked, so parallel guesses cannot slip past the limit. */
async function countTry(who: string) {
  const [row] = await query(
    `INSERT INTO auth_fails (who, count) VALUES ($1, 1) ON CONFLICT (who) DO UPDATE SET
       count = CASE WHEN auth_fails.since < now() - interval '15 minutes' THEN 1 ELSE auth_fails.count + 1 END,
       since = CASE WHEN auth_fails.since < now() - interval '15 minutes' THEN now() ELSE auth_fails.since END
     RETURNING count`,
    [who],
  );
  if (row.count > MAX_TRIES) fail(429, "Too many tries. Wait 15 minutes.");
}
const forgetTries = (who: string) =>
  query("DELETE FROM auth_fails WHERE who = $1 OR since < now() - interval '1 day'", [who]);

async function startSession(userId: number) {
  const token = randomBytes(32).toString("hex");
  await query("INSERT INTO sessions (token_hash, user_id) VALUES ($1, $2)", [sha(token), userId]);
  return { token };
}

const hasOwner = async () => (await query("SELECT 1 FROM users WHERE is_owner")).length > 0;

/** The first account needs no invite and becomes the owner. Every later one uses up an invite. */
async function register(username: string, password: string, code: string) {
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) fail(400, "Usernames are 3 to 30 letters, numbers, dots, dashes or underscores.");
  const problem = checkNewPassword(password);
  if (problem) fail(400, problem);

  const owner = !(await hasOwner());
  const invite = sha(code.toLowerCase().replace(/[\s-]/g, ""));
  if (owner && process.env.APP_KEY) {
    await countTry("setup");
    if (sha(code) !== sha(process.env.APP_KEY)) fail(403, "Wrong setup key.");
  }
  if (!owner && !(await query("SELECT 1 FROM invites WHERE code_hash = $1 AND expires_at > now()", [invite])).length) {
    fail(403, "That invite has been used or has expired. Ask for a new one.");
  }

  try {
    // One statement, so an invite is only used up if the account is created.
    const [user] = owner
      ? await query("INSERT INTO users (username, password_hash, is_owner) VALUES ($1, $2, true) RETURNING id", [
          username,
          hashPassword(password),
        ])
      : await query(
          `WITH used AS (DELETE FROM invites WHERE code_hash = $3 AND expires_at > now() RETURNING 1)
           INSERT INTO users (username, password_hash) SELECT $1, $2 FROM used RETURNING id`,
          [username, hashPassword(password), invite],
        );
    if (!user) fail(403, "That invite has been used or has expired. Ask for a new one.");
    return startSession(user.id);
  } catch (e) {
    if ((e as { code?: string }).code === "23505") fail(409, "That username is taken.");
    throw e;
  }
}

async function changePassword(user: User, current: string, next: string) {
  const problem = checkNewPassword(next);
  if (problem) fail(400, problem);
  const who = `u:${user.username}`;
  await countTry(who);
  const [row] = await query("SELECT password_hash FROM users WHERE id = $1", [user.id]);
  if (!passwordMatches(current, row?.password_hash)) fail(400, "Your current password is wrong.");
  await forgetTries(who);
  await query("UPDATE users SET password_hash = $2 WHERE id = $1", [user.id, hashPassword(next)]);
  // Other devices must sign in again.
  await query("DELETE FROM sessions WHERE user_id = $1", [user.id]);
  return startSession(user.id);
}

export default route(
  {
    GET: async (_req, user) => ({ user, needsOwner: !(await hasOwner()), setupKey: !!process.env.APP_KEY }),

    POST: async (req, user) => {
      const b = req.body ?? {};
      const password = String(b.password ?? "");
      if (b.action === "password") {
        if (!user) fail(401, "Sign in first.");
        return changePassword(user, String(b.current ?? ""), password);
      }
      const username = String(b.username ?? "").trim().toLowerCase().slice(0, 40);
      if (b.action === "register") return register(username, password, String(b.code ?? "").trim());

      await countTry(`u:${username}`);
      const [row] = await query("SELECT id, password_hash FROM users WHERE username = $1", [username]);
      if (!passwordMatches(password, row?.password_hash)) fail(401, "Wrong username or password.");
      await forgetTries(`u:${username}`);
      return startSession(row.id);
    },

    DELETE: async (req) => {
      const token = req.headers["x-app-token"];
      if (typeof token === "string") await query("DELETE FROM sessions WHERE token_hash = $1", [sha(token)]);
    },
  },
  { open: true },
);
