import { query } from "./_lib/db.js";
import { findFood } from "./_lib/foods.js";
import { fail, num, param, route, text } from "./_lib/http.js";

async function all(userId: number) {
  const [recipes, items] = await Promise.all([
    query("SELECT id, name, servings FROM recipes WHERE user_id = $1 ORDER BY lower(name)", [userId]),
    query(
      `SELECT r.recipe_id, r.grams, f.id AS food_id, f.name, f.kcal_100, f.protein_100, f.carbs_100, f.fat_100
       FROM recipe_items r JOIN recipes p ON p.id = r.recipe_id JOIN foods f ON f.id = r.food_id
       WHERE p.user_id = $1 ORDER BY r.id`,
      [userId],
    ),
  ]);
  return recipes.map((r) => ({ ...r, items: items.filter((i) => i.recipe_id === r.id) }));
}

export default route({
  GET: (_req, user) => all(user.id),

  POST: async (req, user) => {
    const b = req.body ?? {};
    const name = text(b.name) || fail(400, "Give the recipe a name.");
    const servings = num(b.servings, 100) || fail(400, "Enter how many servings it makes.");
    const items: { food_id: number; grams: number }[] = (Array.isArray(b.items) ? b.items : [])
      .slice(0, 50)
      .map((i: any) => ({ food_id: Number(i.food_id), grams: num(i.grams, 20000) || 0 }));
    if (!items.length || items.some((i) => !i.food_id || !i.grams)) fail(400, "Every ingredient needs grams.");
    for (const i of items) {
      const food = await findFood(i.food_id, user.id);
      if (!food) fail(400, "An ingredient no longer exists.");
      if (food.kcal_100 === null) fail(400, `${food.name} has no calories per 100 g. Edit the food first.`);
      i.food_id = food.id;
    }
    let id = Number(b.id) || 0;
    if (id) {
      const [mine] = await query("UPDATE recipes SET name = $3, servings = $4 WHERE id = $1 AND user_id = $2 RETURNING id", [
        id, user.id, name, servings,
      ]);
      if (!mine) fail(404, "Recipe not found.");
      await query("DELETE FROM recipe_items WHERE recipe_id = $1", [id]);
    } else {
      [{ id }] = await query("INSERT INTO recipes (user_id, name, servings) VALUES ($1, $2, $3) RETURNING id", [user.id, name, servings]);
    }
    for (const i of items) {
      await query("INSERT INTO recipe_items (recipe_id, food_id, grams) VALUES ($1, $2, $3)", [id, i.food_id, i.grams]);
    }
    return { id };
  },

  DELETE: async (req, user) => {
    const id = Number(param(req, "id")) || fail(400, "bad id");
    await query("DELETE FROM recipes WHERE id = $1 AND user_id = $2", [id, user.id]);
  },
});
