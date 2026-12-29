import { createHash } from "node:crypto";
import { query } from "./db.js";

export interface Req {
  method?: string;
  query: Record<string, string | string[] | undefined>;
  headers: Record<string, string | string[] | undefined>;
  body?: any;
}
export interface Res {
  status(code: number): Res;
  json(data: unknown): void;
  setHeader(name: string, value: string): void;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
export const fail = (status: number, message: string): never => {
  throw new HttpError(status, message);
};

export const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export interface User { id: number; username: string; is_owner: boolean }

async function signedIn(req: Req): Promise<User | null> {
  const token = req.headers["x-app-token"];
  if (typeof token !== "string" || !token) return null;
  const [user] = await query<User>(
    "SELECT u.id, u.username, u.is_owner FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1",
    [sha(token)],
  );
  return user ?? null;
}

type Handler = (req: Req, user: User) => Promise<unknown>;

/**
 * Wraps a route: JSON errors, no caching, and a signed-in user. Every handler must limit what it reads
 * and writes to that user. An `open` route also runs signed out, where `user` is null.
 */
export function route(methods: Record<string, Handler>, { open = false, ownerOnly = false } = {}) {
  return async (req: Req, res: Res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const handler = methods[req.method || "GET"];
      if (!handler) return res.status(405).json({ error: "method not allowed" });
      const user = await signedIn(req);
      if (!open && !user) return res.status(401).json({ error: "signed out" });
      if (ownerOnly && !user?.is_owner) return res.status(403).json({ error: "Only the owner can do that." });
      const data = await handler(req, user!);
      return res.status(200).json(data ?? { ok: true });
    } catch (e) {
      if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
      console.error(e);
      return res.status(500).json({ error: "server error" });
    }
  };
}

export const param = (req: Req, key: string) => {
  const v = req.query[key];
  return Array.isArray(v) ? v[0] : v;
};

/** Optional non-negative number; blank means "unknown", not zero. */
export const num = (v: unknown, max = 100000): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : null;
};
export const text = (v: unknown, max = 120) => String(v ?? "").trim().slice(0, max);
export const day = (v: unknown) =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : fail(400, "bad date");
export const photo = (v: unknown) =>
  typeof v === "string" && v.startsWith("data:image/jpeg;base64,") && v.length < 200_000 ? v : null;
