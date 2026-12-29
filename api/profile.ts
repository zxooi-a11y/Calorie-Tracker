import { query } from "./_lib/db.js";
import { fail, num, param, route } from "./_lib/http.js";

async function read(userId: number) {
  const [{ profile, ...goals }] = await query("SELECT calories, protein, carbs, fat, profile FROM users WHERE id = $1", [userId]);
  return { goals, profile: profile ? JSON.parse(profile) : null };
}

export default route({
  GET: async (req, user) => {
    if (!param(req, "export")) return read(user.id);
    const [settings, entries, items, foods, recipes, recipeItems] = await Promise.all([
      read(user.id),
      query(
        "SELECT id, to_char(day, 'YYYY-MM-DD') AS day, name, photo, created_at FROM entries WHERE user_id = $1 ORDER BY day, id",
        [user.id],
      ),
      query("SELECT i.* FROM entry_items i JOIN entries e ON e.id = i.entry_id WHERE e.user_id = $1 ORDER BY i.id", [user.id]),
      query("SELECT * FROM foods WHERE owner_id = $1 ORDER BY id", [user.id]),
      query("SELECT id, name, servings, created_at FROM recipes WHERE user_id = $1 ORDER BY id", [user.id]),
      query("SELECT i.* FROM recipe_items i JOIN recipes r ON r.id = i.recipe_id WHERE r.user_id = $1 ORDER BY i.id", [user.id]),
    ]);
    return { ...settings, entries, items, foods, recipes, recipeItems };
  },

  PUT: async (req, user) => {
    const b = req.body ?? {};
    if (b.goals) {
      const g = ["calories", "protein", "carbs", "fat"].map((k) => Math.round(num(b.goals[k], 20000) ?? fail(400, "Fill in every goal.")));
      await query("UPDATE users SET calories = $2, protein = $3, carbs = $4, fat = $5 WHERE id = $1", [user.id, ...g]);
    }
    if (b.profile) {
      const value = JSON.stringify(b.profile);
      if (value.length > 2000) fail(400, "bad profile");
      await query("UPDATE users SET profile = $2 WHERE id = $1", [user.id, value]);
    }
  },
});
