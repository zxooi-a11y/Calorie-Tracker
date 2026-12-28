import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { query } from "./_lib/db.js";
import { fail, route, sha, signedIn } from "./_lib/http.js";

const MAX_FAILS = 8;

const hash = (passcode: string, salt = randomBytes(16).toString("hex")) =>
  `${salt}:${scryptSync(passcode, salt, 32).toString("hex")}`;

const same = (a: string, b: string) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));

async function stored() {
  const [row] = await query("SELECT value FROM app_settings WHERE key = 'passcode'");
  return row?.value as string | undefined;
}

export default route(
  {
    GET: async (req) => ({
      needsSetup: !process.env.APP_KEY && !(await stored()),
      signedIn: await signedIn(req),
    }),

    POST: async (req) => {
      const passcode = String(req.body?.passcode ?? "");
      const [lock] = await query(
        `SELECT value::json AS v FROM app_settings WHERE key = 'auth_fails'
         AND (value::json->>'at')::timestamptz > now() - interval '15 minutes'`,
      );
      const fails: number = lock?.v.count ?? 0;
      if (fails >= MAX_FAILS) fail(429, "Too many tries. Wait 15 minutes.");

      let ok: boolean;
      if (process.env.APP_KEY) {
        ok = same(passcode, process.env.APP_KEY);
      } else {
        // First visit: the passcode typed now becomes the app's passcode.
        if (!(await stored())) {
          if (passcode.length < 6) fail(400, "Use at least 6 characters.");
          await query("INSERT INTO app_settings (key, value) VALUES ('passcode', $1) ON CONFLICT (key) DO NOTHING", [
            hash(passcode),
          ]);
        }
        const value = (await stored())!;
        ok = same(hash(passcode, value.split(":")[0]), value);
      }

      if (!ok) {
        await query(
          `INSERT INTO app_settings (key, value) VALUES ('auth_fails', json_build_object('count', $1::int, 'at', now())::text)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
          [fails + 1],
        );
        fail(401, "Wrong passcode.");
      }
      await query("DELETE FROM app_settings WHERE key = 'auth_fails'");
      const token = randomBytes(32).toString("hex");
      await query("INSERT INTO sessions (token_hash) VALUES ($1)", [sha(token)]);
      return { token };
    },

    DELETE: async (req) => {
      const token = req.headers["x-app-token"];
      if (typeof token === "string") await query("DELETE FROM sessions WHERE token_hash = $1", [sha(token)]);
    },
  },
  { open: true },
);
