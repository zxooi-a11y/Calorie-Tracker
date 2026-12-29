import { query } from "./db.js";
import { visibleTo } from "./foods.js";

const HAYSTACK = "lower(name || ' ' || coalesce(name_alt, '') || ' ' || coalesce(brand, ''))";

/** Every word must appear. Your own foods come first, then foods with macros (Malaysian list before the rest). */
export function searchFoods(q: string, limit: number, userId: number) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
  if (!words.length) return Promise.resolve([] as any[]);
  const safe = words.map((w) => w.replace(/[\\%_]/g, "\\$&"));
  const starts = words.map((w) => "\\m" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const n = words.length;
  const all = (from: number, op: string) => words.map((_, i) => `${HAYSTACK} ${op} $${from + i}`).join(" AND ");
  return query(
    `SELECT * FROM foods WHERE ${all(1, "LIKE")} AND ${visibleTo(2 * n + 2)}
     ORDER BY
       (lower(name) = $${2 * n + 1} OR lower(coalesce(name_alt, '')) = $${2 * n + 1}) DESC,
       (owner_id IS NOT NULL) DESC,
       (${all(n + 1, "~")}) DESC,
       (protein_100 IS NULL),
       (source <> 'kkm'),
       length(name), id
     LIMIT ${Math.floor(limit)}`,
    [...safe.map((w) => `%${w}%`), ...starts, q.toLowerCase().trim(), userId],
  );
}
