import { query } from "./_lib/db.js";
import { fail, num, param, route, text } from "./_lib/http.js";

async function all() {
  const [recipes, items] = await Promise.all([
    query("SELECT id, name, servings FROM recipes ORDER BY lower(name)"),
    query(
      `SELECT r.recipe_id, r.grams, f.id AS food_id, f.name, f.kcal_100, f.protein_100, f.carbs_100, f.fat_100
       FROM recipe_items r JOIN foods f ON f.id = r.food_id ORDER BY r.id`,
    ),
  ]);
  return recipes.map((r) => ({ ...r, items: items.filter((i) => i.recipe_id === r.id) }));
}

export default route({
  GET: all,

  POST: async (req) => {
    const b = req.body ?? {};
    const name = text(b.name) || fail(400, "Give the recipe a name.");
    const servings = num(b.servings, 100) || fail(400, "Enter how many servings it makes.");
    const items: { food_id: number; grams: number }[] = (Array.isArray(b.items) ? b.items : [])
      .slice(0, 50)
      .map((i: any) => ({ food_id: Number(i.food_id), grams: num(i.grams, 20000) || 0 }));
    if (!items.length || items.some((i) => !i.food_id || !i.grams)) fail(400, "Every ingredient needs grams.");
    for (const i of items) {
      const [food] = await query("SELECT name, kcal_100 FROM foods WHERE id = $1", [i.food_id]);
      if (!food) fail(400, "An ingredient no longer exists.");
      if (food.kcal_100 === null) fail(400, `${food.name} has no calories per 100 g. Edit the food first.`);
    }
    let id = Number(b.id) || 0;
    if (id) {
      await query("UPDATE recipes SET name = $2, servings = $3 WHERE id = $1", [id, name, servings]);
      await query("DELETE FROM recipe_items WHERE recipe_id = $1", [id]);
    } else {
      [{ id }] = await query("INSERT INTO recipes (name, servings) VALUES ($1, $2) RETURNING id", [name, servings]);
    }
    for (const i of items) {
      await query("INSERT INTO recipe_items (recipe_id, food_id, grams) VALUES ($1, $2, $3)", [id, i.food_id, i.grams]);
    }
    return { id };
  },

  DELETE: async (req) => {
    const id = Number(param(req, "id")) || fail(400, "bad id");
    await query("DELETE FROM recipes WHERE id = $1", [id]);
  },
});
