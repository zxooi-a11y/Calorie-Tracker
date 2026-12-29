// The signed-in person's own ways in: password, PIN, recovery code and backup email.
import { query } from "./_lib/db.js";
import { codeHash, newEmailCode, newRecoveryCode } from "./_lib/codes.js";
import { fail, route, sha } from "./_lib/http.js";
import { mailReady, sendMail } from "./_lib/mail.js";
import { checkNewPassword, hashPassword } from "./_lib/password.js";
import { confirmPassword, countTry, forgetTries, newToken, signOutEverywhere, startSession } from "./_lib/session.js";

export default route({
  GET: async (_req, user) => {
    const [row] = await query(
      "SELECT email, email_pending, recovery_hash IS NOT NULL AS has_recovery FROM users WHERE id = $1",
      [user.id],
    );
    return { email: row.email, pending: row.email_pending, hasRecovery: row.has_recovery, mail: mailReady() };
  },

  POST: async (req, user) => {
    const b = req.body ?? {};
    const password = String(b.password ?? "");
    const device = String(b.device ?? "");

    if (b.action === "removePin") {
      await query("DELETE FROM devices WHERE token_hash = $1 AND user_id = $2", [sha(device), user.id]);
      return;
    }

    // Confirms the code sent to a new backup address, which proves it was typed correctly.
    if (b.action === "verifyEmail") {
      await countTry(`v:${user.username}`);
      const [ok] = await query(
        `UPDATE users SET email = email_pending, email_pending = NULL, email_code_hash = NULL, email_code_expires = NULL
         WHERE id = $1 AND email_code_hash = $2 AND email_code_expires > now() RETURNING id`,
        [user.id, codeHash(String(b.code ?? ""))],
      );
      if (!ok) fail(400, "That code is wrong or has expired.");
      await forgetTries(`v:${user.username}`);
      return;
    }

    if (b.action === "password") {
      const next = String(b.next ?? "");
      const problem = checkNewPassword(next);
      if (problem) fail(400, problem);
      await confirmPassword(user, password);
      await query("UPDATE users SET password_hash = $2, reset_code_hash = NULL, reset_expires = NULL WHERE id = $1", [
        user.id,
        hashPassword(next),
      ]);
      // Other devices must sign in again, and lose their PIN.
      await signOutEverywhere(user.id, device);
      return startSession(user.id);
    }

    await confirmPassword(user, password);

    if (b.action === "setPin") {
      const pin = String(b.pin ?? "");
      if (!/^\d{6}$/.test(pin)) fail(400, "A PIN is exactly 6 digits.");
      if (/^(\d)\1{5}$/.test(pin) || "01234567890".includes(pin) || "09876543210".includes(pin)) {
        fail(400, "That PIN is too easy to guess.");
      }
      const token = newToken();
      await query("DELETE FROM devices WHERE token_hash = $1", [sha(device)]);
      await query("INSERT INTO devices (token_hash, user_id, pin_hash) VALUES ($1, $2, $3)", [sha(token), user.id, hashPassword(pin)]);
      return { device: token };
    }

    if (b.action === "recoveryCode") {
      const code = newRecoveryCode();
      await query("UPDATE users SET recovery_hash = $2 WHERE id = $1", [user.id, codeHash(code)]);
      return { recoveryCode: code };
    }

    if (b.action === "email") {
      const email = String(b.email ?? "").trim().slice(0, 200);
      if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email)) fail(400, "Enter an email address.");
      if (!mailReady()) fail(400, "Email is not set up on this app yet.");
      await countTry(`m:${user.username}`, 3);
      const code = newEmailCode();
      await query(
        "UPDATE users SET email_pending = $2, email_code_hash = $3, email_code_expires = now() + interval '15 minutes' WHERE id = $1",
        [user.id, email, codeHash(code)],
      );
      try {
        await sendMail(email, "Confirm your backup email", `Your Macros code is ${code}\n\nEnter it in the app within 15 minutes.`);
      } catch (e) {
        console.error(e);
        fail(502, "The email could not be sent. Check the mail settings.");
      }
      return;
    }

    if (b.action === "removeEmail") {
      await query("UPDATE users SET email = NULL, email_pending = NULL, reset_code_hash = NULL, reset_expires = NULL WHERE id = $1", [
        user.id,
      ]);
      return;
    }

    fail(400, "Unknown action.");
  },
});
