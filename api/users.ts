// The owner's view of who has an account: invite, reset a password, remove.
import { randomBytes } from "node:crypto";
import { query } from "./_lib/db.js";
import { fail, param, route, sha } from "./_lib/http.js";
import { hashPassword } from "./_lib/password.js";
import { signOutEverywhere } from "./_lib/session.js";

const INVITE_DAYS = 7;

export default route(
  {
    GET: () => query("SELECT id, username, is_owner FROM users ORDER BY id"),

    POST: async (req) => {
      if (req.body?.action === "invite") {
        const code = randomBytes(8).toString("hex");
        await query("DELETE FROM invites WHERE expires_at < now()");
        await query("INSERT INTO invites (code_hash, expires_at) VALUES ($1, now() + make_interval(days => $2))", [
          sha(code),
          INVITE_DAYS,
        ]);
        return { code, days: INVITE_DAYS };
      }
      // There is no email to reset by, so the owner hands over a temporary password.
      const password = randomBytes(6).toString("hex");
      const [user] = await query(
        `UPDATE users SET password_hash = $2, reset_code_hash = NULL, reset_expires = NULL
         WHERE id = $1 AND NOT is_owner RETURNING id, username`,
        [Number(req.body?.id) || 0, hashPassword(password)],
      );
      if (!user) fail(404, "No such account.");
      await signOutEverywhere(user.id);
      await query("DELETE FROM auth_fails WHERE who = $1", [`u:${user.username}`]);
      return { password };
    },

    // Their diary, recipes and foods go with them.
    DELETE: async (req) => {
      const id = Number(param(req, "id")) || 0;
      // Recipes go first: their ingredients would otherwise block deleting the person's own foods.
      await query("DELETE FROM recipes WHERE user_id = (SELECT id FROM users WHERE id = $1 AND NOT is_owner)", [id]);
      const [user] = await query("DELETE FROM users WHERE id = $1 AND NOT is_owner RETURNING id", [id]);
      if (!user) fail(404, "No such account.");
    },
  },
  { ownerOnly: true },
);
