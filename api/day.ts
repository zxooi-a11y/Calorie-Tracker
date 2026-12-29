import { query } from "./_lib/db.js";
import { day, fail, num, param, photo, route, text } from "./_lib/http.js";
import { buildItem, insertItems, NUTRIENTS, recipeItems, replaceEntry, type Item } from "./_lib/nutrition.js";

const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);

/** Every day with something logged, newest first, and whether it stayed within the calorie goal. */
const loggedDays = (until: string, userId: number) =>
  query<{ d: string; met: boolean }>(
    `SELECT to_char(e.day, 'YYYY-MM-DD') AS d, round(sum(i.kcal)::numeric) <= u.calories AS met
     FROM entries e JOIN entry_items i ON i.entry_id = e.id JOIN users u ON u.id = e.user_id
     WHERE e.day <= $1::date AND e.user_id = $2 GROUP BY e.day, u.calories ORDER BY e.day DESC LIMIT 1000`,
    [until, userId],
  );

/** Days in a row within the goal, counting back from today (or yesterday, if today is still empty). */
function streak(today: string, days: { d: string; met: boolean }[]) {
  const met = new Map(days.map((r) => [r.d, r.met]));
  let cursor = met.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (met.get(cursor)) {
    n++;
    cursor = addDays(cursor, -1);
  }
  return n;
}

export default route({
  GET: async (req, user) => {
    const d = day(param(req, "day"));
    const today = day(param(req, "today") ?? d);
    const start = addDays(d, -new Date(d).getUTCDay()); // Sunday
    const [entries, items, goals, days] = await Promise.all([
      query("SELECT id, name, photo, created_at FROM entries WHERE day = $1 AND user_id = $2 ORDER BY created_at, id", [d, user.id]),
      query(
        `SELECT i.* FROM entry_items i JOIN entries e ON e.id = i.entry_id WHERE e.day = $1 AND e.user_id = $2 ORDER BY i.id`,
        [d, user.id],
      ),
      query("SELECT calories, protein, carbs, fat FROM users WHERE id = $1", [user.id]),
      loggedDays(today, user.id),
    ]);
    const week = days.filter((r) => r.d >= start && r.d <= addDays(start, 6));
    return {
      entries: entries.map((e) => ({ ...e, items: items.filter((i) => i.entry_id === e.id) })),
      goals: goals[0],
      logged: week.map((w) => w.d),
      met: week.filter((w) => w.met).map((w) => w.d),
      streak: streak(today, days),
    };
  },

  POST: async (req, user) => {
    const b = req.body ?? {};
    const d = day(b.day);
    let name = text(b.name);
    let items: Item[] = [];
    if (b.recipeId) {
      const servings = num(b.servings, 100) || fail(400, "Enter how many servings.");
      const recipe = await recipeItems(Number(b.recipeId), servings, user.id);
      items = recipe.items;
      name ||= recipe.name;
    } else {
      if (!Array.isArray(b.items) || !b.items.length || b.items.length > 30) fail(400, "Nothing to save.");
      for (const input of b.items) items.push(await buildItem(input, user.id));
    }
    if (!items.length) fail(400, "Nothing to save.");
    name ||= items.length === 1 ? items[0].name : `${items[0].name} +${items.length - 1}`;
    const [entry] = await query("INSERT INTO entries (user_id, day, name, photo) VALUES ($1, $2, $3, $4) RETURNING id", [
      user.id,
      d,
      name.slice(0, 120),
      photo(b.photo),
    ]);
    await insertItems(entry.id, items);
    return { id: entry.id };
  },

  // Saves an edited meal. Rows with an id are foods already in it; any left out are removed.
  PUT: async (req, user) => {
    const id = Number(param(req, "id")) || fail(400, "bad id");
    const b = req.body ?? {};
    const [entry] = await query("SELECT id FROM entries WHERE id = $1 AND user_id = $2", [id, user.id]);
    if (!entry) fail(404, "That meal no longer exists.");
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 30) fail(400, "A meal needs 1 to 30 foods.");
    const old = await query("SELECT id, food_id FROM entry_items WHERE entry_id = $1", [id]);
    const items: Item[] = [];
    for (const input of b.items) {
      if (!input.id) {
        items.push(await buildItem(input, user.id));
        continue;
      }
      const before = old.find((o) => o.id === Number(input.id)) ?? fail(409, "This meal changed elsewhere. Close it and try again.");
      const item: any = {
        food_id: before.food_id,
        name: text(input.name) || "Food",
        grams: num(input.grams, 20000),
        servings: num(input.servings, 100),
        kcal: num(input.kcal) ?? fail(400, "Enter the calories."),
      };
      for (const key of NUTRIENTS) item[key] = num(input[key]);
      items.push(item);
    }
    await replaceEntry(id, (text(b.name) || items[0].name).slice(0, 120), items);
  },

  DELETE: async (req, user) => {
    const id = Number(param(req, "id")) || fail(400, "bad id");
    await query("DELETE FROM entries WHERE id = $1 AND user_id = $2", [id, user.id]);
  },
});
