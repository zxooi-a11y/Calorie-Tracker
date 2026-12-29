// Getting in: password, PIN, new account, or a recovery code when the password is forgotten.
import { query } from "./_lib/db.js";
import { codeHash, newEmailCode, newRecoveryCode } from "./_lib/codes.js";
import { fail, route, sha } from "./_lib/http.js";
import { mailReady, sendMail } from "./_lib/mail.js";
import { checkNewPassword, hashPassword, passwordMatches } from "./_lib/password.js";
import { countTry, forgetTries, signOutEverywhere, startSession } from "./_lib/session.js";

const MAX_PIN_TRIES = 5;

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

  const recoveryCode = newRecoveryCode();
  const values = [username, hashPassword(password), codeHash(recoveryCode)];
  try {
    // One statement, so an invite is only used up if the account is created.
    const [user] = owner
      ? await query("INSERT INTO users (username, password_hash, recovery_hash, is_owner) VALUES ($1, $2, $3, true) RETURNING id", values)
      : await query(
          `WITH used AS (DELETE FROM invites WHERE code_hash = $4 AND expires_at > now() RETURNING 1)
           INSERT INTO users (username, password_hash, recovery_hash) SELECT $1, $2, $3 FROM used RETURNING id`,
          [...values, invite],
        );
    if (!user) fail(403, "That invite has been used or has expired. Ask for a new one.");
    return { ...(await startSession(user.id)), recoveryCode };
  } catch (e) {
    if ((e as { code?: string }).code === "23505") fail(409, "That username is taken.");
    throw e;
  }
}

async function unlock(device: string, pin: string) {
  const gone = "The PIN on this device is no longer set up. Sign in with your password.";
  // The try is counted before the PIN is checked.
  const [row] = await query("UPDATE devices SET fails = fails + 1 WHERE token_hash = $1 RETURNING user_id, pin_hash, fails", [
    sha(device),
  ]);
  if (!row) fail(410, gone);
  const right = row.fails <= MAX_PIN_TRIES && passwordMatches(pin, row.pin_hash);
  if (!right) {
    const left = MAX_PIN_TRIES - row.fails;
    if (left > 0) fail(401, `Wrong PIN. ${left} ${left === 1 ? "try" : "tries"} left.`);
    await query("DELETE FROM devices WHERE token_hash = $1", [sha(device)]);
    fail(410, "Too many wrong PINs. Sign in with your password.");
  }
  await query("UPDATE devices SET fails = 0 WHERE token_hash = $1", [sha(device)]);
  return startSession(row.user_id);
}

/** Always answers the same, so it does not reveal who has an account or a backup email. */
async function emailCode(username: string) {
  if (!mailReady()) fail(400, "Email recovery is not set up. Use your recovery code.");
  await countTry(`e:${username}`, 3);
  const [user] = await query("SELECT id, email FROM users WHERE username = $1 AND email IS NOT NULL", [username]);
  if (!user) return;
  const code = newEmailCode();
  await query("UPDATE users SET reset_code_hash = $2, reset_expires = now() + interval '15 minutes' WHERE id = $1", [
    user.id,
    codeHash(code),
  ]);
  try {
    await sendMail(
      user.email,
      "Your Macros password code",
      `Your code to set a new password for "${username}" is ${code}\n\nIt works for 15 minutes. If you did not ask for it, ignore this email.`,
    );
  } catch (e) {
    console.error(e);
  }
}

/** `code` is either the recovery code or one sent by email. */
async function recover(username: string, code: string, password: string) {
  const problem = checkNewPassword(password);
  if (problem) fail(400, problem);
  await countTry(`r:${username}`);
  const next = newRecoveryCode();
  // A used recovery code is replaced in the same statement, so it works only once.
  const [user] = await query(
    `UPDATE users SET password_hash = $3, reset_code_hash = NULL, reset_expires = NULL,
       recovery_hash = CASE WHEN recovery_hash = $2 THEN $4 ELSE recovery_hash END
     WHERE username = $1 AND (recovery_hash = $2 OR (reset_code_hash = $2 AND reset_expires > now()))
     RETURNING id, recovery_hash = $4 AS replaced`,
    [username, codeHash(code), hashPassword(password), codeHash(next)],
  );
  if (!user) fail(400, "That username and code do not match, or the code has expired.");
  await signOutEverywhere(user.id);
  await forgetTries(`r:${username}`);
  await forgetTries(`u:${username}`);
  return { ...(await startSession(user.id)), recoveryCode: user.replaced ? next : undefined };
}

export default route(
  {
    GET: async (_req, user) => ({ user, needsOwner: !(await hasOwner()), setupKey: !!process.env.APP_KEY, mail: mailReady() }),

    POST: async (req) => {
      const b = req.body ?? {};
      if (b.action === "pin") return unlock(String(b.device ?? ""), String(b.pin ?? ""));

      const username = String(b.username ?? "").trim().toLowerCase().slice(0, 40);
      const password = String(b.password ?? "");
      const code = String(b.code ?? "").trim();
      if (b.action === "register") return register(username, password, code);
      if (b.action === "emailCode") return emailCode(username);
      if (b.action === "recover") return recover(username, code, password);

      await countTry(`u:${username}`);
      const [row] = await query("SELECT id, password_hash FROM users WHERE username = $1", [username]);
      if (!passwordMatches(password, row?.password_hash)) fail(401, "Wrong username or password.");
      await forgetTries(`u:${username}`);
      return startSession(row.id);
    },

    // Signing out ends the session; a PIN set on the device stays.
    DELETE: async (req) => {
      const token = req.headers["x-app-token"];
      if (typeof token === "string") await query("DELETE FROM sessions WHERE token_hash = $1", [sha(token)]);
    },
  },
  { open: true },
);
