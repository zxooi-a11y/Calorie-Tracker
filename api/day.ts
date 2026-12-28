import { query } from "./_lib/db.js";
import { day, fail, num, param, photo, route, text } from "./_lib/http.js";
import { buildItem, insertItems, recipeItems, type Item } from "./_lib/nutrition.js";

const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);

/** Days in a row with something logged, counting back from today (or yesterday, if today is still empty). */
async function streak(today: string) {
  const rows = await query(
    `SELECT DISTINCT to_char(day, 'YYYY-MM-DD') AS d FROM entries WHERE day <= $1::date ORDER BY d DESC LIMIT 1000`,
    [today],
  );
  const logged = new Set(rows.map((r) => r.d));
  let cursor = logged.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (logged.has(cursor)) {
    n++;
    cursor = addDays(cursor, -1);
  }
  return n;
}

export default route({
  GET: async (req) => {
    const d = day(param(req, "day"));
    const today = day(param(req, "today") ?? d);
    const start = addDays(d, -new Date(d).getUTCDay()); // Sunday
    const [entries, items, goals, week, run] = await Promise.all([
      query("SELECT id, name, photo, created_at FROM entries WHERE day = $1 ORDER BY created_at, id", [d]),
      query(
        `SELECT i.* FROM entry_items i JOIN entries e ON e.id = i.entry_id WHERE e.day = $1 ORDER BY i.id`,
        [d],
      ),
      query("SELECT calories, protein, carbs, fat FROM goals WHERE id = 1"),
      query(
        "SELECT DISTINCT to_char(day, 'YYYY-MM-DD') AS d FROM entries WHERE day BETWEEN $1::date AND $2::date",
        [start, addDays(start, 6)],
      ),
      streak(today),
    ]);
    return {
      entries: entries.map((e) => ({ ...e, items: items.filter((i) => i.entry_id === e.id) })),
      goals: goals[0],
      logged: week.map((w) => w.d),
      streak: run,
    };
  },

  POST: async (req) => {
    const b = req.body ?? {};
    const d = day(b.day);
    let name = text(b.name);
    let items: Item[] = [];
    if (b.recipeId) {
      const servings = num(b.servings, 100) || fail(400, "Enter how many servings.");
      const recipe = await recipeItems(Number(b.recipeId), servings);
      items = recipe.items;
      name ||= recipe.name;
    } else {
      if (!Array.isArray(b.items) || !b.items.length || b.items.length > 30) fail(400, "Nothing to save.");
      for (const input of b.items) items.push(await buildItem(input));
    }
    if (!items.length) fail(400, "Nothing to save.");
    name ||= items.length === 1 ? items[0].name : `${items[0].name} +${items.length - 1}`;
    const [entry] = await query("INSERT INTO entries (day, name, photo) VALUES ($1, $2, $3) RETURNING id", [
      d,
      name.slice(0, 120),
      photo(b.photo),
    ]);
    await insertItems(entry.id, items);
    return { id: entry.id };
  },

  DELETE: async (req) => {
    const id = Number(param(req, "id")) || fail(400, "bad id");
    await query("DELETE FROM entries WHERE id = $1", [id]);
  },
});
