import { randomBytes } from "node:crypto";
import { query } from "./db.js";
import { fail, IDLE_DAYS, sha } from "./http.js";
import { passwordMatches } from "./password.js";

const MAX_TRIES = 8;

export const newToken = () => randomBytes(32).toString("hex");

export async function startSession(userId: number) {
  const token = newToken();
  await query("DELETE FROM sessions WHERE last_used_at < now() - make_interval(days => $1)", [IDLE_DAYS]);
  await query("INSERT INTO sessions (token_hash, user_id) VALUES ($1, $2)", [sha(token), userId]);
  return { token };
}

/** Ends every session and PIN, except on the device whose PIN token is `keepDevice`. */
export async function signOutEverywhere(userId: number, keepDevice = "") {
  await query("DELETE FROM sessions WHERE user_id = $1", [userId]);
  await query("DELETE FROM devices WHERE user_id = $1 AND token_hash <> $2", [userId, sha(keepDevice)]);
}

/** Counted before anything is checked, so parallel guesses cannot slip past the limit. */
export async function countTry(who: string, max = MAX_TRIES) {
  const [row] = await query(
    `INSERT INTO auth_fails (who, count) VALUES ($1, 1) ON CONFLICT (who) DO UPDATE SET
       count = CASE WHEN auth_fails.since < now() - interval '15 minutes' THEN 1 ELSE auth_fails.count + 1 END,
       since = CASE WHEN auth_fails.since < now() - interval '15 minutes' THEN now() ELSE auth_fails.since END
     RETURNING count`,
    [who],
  );
  if (row.count > max) fail(429, "Too many tries. Wait 15 minutes.");
}
export const forgetTries = (who: string) =>
  query("DELETE FROM auth_fails WHERE who = $1 OR since < now() - interval '1 day'", [who]);

/** Asked again before anything that would let someone keep access to the account. */
export async function confirmPassword(user: { id: number; username: string }, password: string) {
  const who = `u:${user.username}`;
  await countTry(who);
  const [row] = await query("SELECT password_hash FROM users WHERE id = $1", [user.id]);
  if (!passwordMatches(password, row?.password_hash)) fail(400, "Your password is wrong.");
  await forgetTries(who);
}
