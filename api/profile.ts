import { query } from "./_lib/db.js";
import { fail, num, param, route } from "./_lib/http.js";

async function read() {
  const [[goals], [profile], [ai]] = await Promise.all([
    query("SELECT calories, protein, carbs, fat FROM goals WHERE id = 1"),
    query("SELECT value FROM app_settings WHERE key = 'profile'"),
    Promise.resolve([Boolean(process.env.ANTHROPIC_API_KEY)]),
  ]);
  return { goals, profile: profile ? JSON.parse(profile.value) : null, ai };
}

export default route({
  GET: async (req) => {
    if (!param(req, "export")) return read();
    const [settings, entries, items, foods, recipes, recipeItems] = await Promise.all([
      read(),
      query("SELECT id, to_char(day, 'YYYY-MM-DD') AS day, name, photo, created_at FROM entries ORDER BY day, id"),
      query("SELECT * FROM entry_items ORDER BY id"),
      query("SELECT * FROM foods WHERE source IN ('custom', 'label') OR edited ORDER BY id"),
      query("SELECT * FROM recipes ORDER BY id"),
      query("SELECT * FROM recipe_items ORDER BY id"),
    ]);
    return { ...settings, entries, items, foods, recipes, recipeItems };
  },

  PUT: async (req) => {
    const b = req.body ?? {};
    if (b.goals) {
      const g = ["calories", "protein", "carbs", "fat"].map((k) => Math.round(num(b.goals[k], 20000) ?? fail(400, "Fill in every goal.")));
      await query("UPDATE goals SET calories = $1, protein = $2, carbs = $3, fat = $4 WHERE id = 1", g);
    }
    if (b.profile) {
      const value = JSON.stringify(b.profile);
      if (value.length > 2000) fail(400, "bad profile");
      await query(
        "INSERT INTO app_settings (key, value) VALUES ('profile', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
        [value],
      );
    }
  },
});
