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

export async function signedIn(req: Req) {
  const token = req.headers["x-app-token"];
  if (typeof token !== "string" || !token) return false;
  const rows = await query("SELECT 1 FROM sessions WHERE token_hash = $1", [sha(token)]);
  return rows.length > 0;
}

type Handler = (req: Req, res: Res) => Promise<unknown>;

/** Wraps a route: JSON errors, no caching, and (unless open) a signed-in session. */
export function route(methods: Record<string, Handler>, { open = false } = {}) {
  return async (req: Req, res: Res) => {
    res.setHeader("Cache-Control", "no-store");
    try {
      const handler = methods[req.method || "GET"];
      if (!handler) return res.status(405).json({ error: "method not allowed" });
      if (!open && !(await signedIn(req))) return res.status(401).json({ error: "locked" });
      const data = await handler(req, res);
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
