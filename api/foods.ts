import { query } from "./_lib/db.js";
import { findFood } from "./_lib/foods.js";
import { fail, num, param, route, text } from "./_lib/http.js";
import { searchFoods } from "./_lib/search.js";

const FIELDS = [
  "name", "name_alt", "brand", "serving_label", "serving_g", "serving_kcal", "unit",
  "kcal_100", "protein_100", "carbs_100", "fat_100", "fibre_100", "sugar_100", "sodium_100",
] as const;

function read(body: any) {
  const food: Record<string, unknown> = {
    name: text(body.name) || fail(400, "Give the food a name."),
    name_alt: text(body.name_alt) || null,
    brand: text(body.brand) || null,
    serving_label: text(body.serving_label) || null,
    unit: body.unit === "ml" ? "ml" : "g",
    serving_g: num(body.serving_g, 20000) || null,
    serving_kcal: num(body.serving_kcal),
    kcal_100: num(body.kcal_100, 900),
  };
  for (const k of ["protein_100", "carbs_100", "fat_100", "fibre_100", "sugar_100"]) food[k] = num(body[k], 100);
  food.sodium_100 = num(body.sodium_100, 100000);
  if (food.kcal_100 === null && food.serving_kcal === null) fail(400, "Enter the calories.");
  return food;
}

const insert = (food: Record<string, unknown>, onConflict = "") => {
  const keys = Object.keys(food);
  return query(
    `INSERT INTO foods (${keys.join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")}) ${onConflict} RETURNING *`,
    keys.map((k) => food[k]),
  );
};
const assign = (from: number) => FIELDS.map((k, i) => `${k} = $${i + from}`).join(", ");

export default route({
  GET: async (req, user) => {
    const id = Number(param(req, "id"));
    if (id) return (await findFood(id, user.id)) ?? fail(404, "Food not found.");
    if (param(req, "mine")) return query("SELECT * FROM foods WHERE owner_id = $1 ORDER BY lower(name) LIMIT 500", [user.id]);
    const q = text(param(req, "q"), 80);
    if (q) return searchFoods(q, 40, user.id);
    // Nothing typed yet: show what was logged most recently.
    return query(
      `SELECT foods.* FROM foods JOIN (SELECT i.food_id, max(i.id) AS last FROM entry_items i
         JOIN entries e ON e.id = i.entry_id WHERE e.user_id = $1 AND i.food_id IS NOT NULL GROUP BY i.food_id) r
       ON r.food_id = foods.id ORDER BY r.last DESC LIMIT 30`,
      [user.id],
    );
  },

  POST: async (req, user) => {
    const food = read(req.body ?? {});
    food.source = req.body?.source === "label" ? "label" : "custom";
    // Only set when a label is first saved, so later edits leave it alone.
    if (food.source === "label") food.ingredients = text(req.body.ingredients, 2000) || null;
    food.owner_id = user.id;
    return (await insert(food))[0];
  },

  // Editing any food, built-in ones included, is how gaps in the data get filled. Only the editor sees it.
  PUT: async (req, user) => {
    const current = (await findFood(Number(req.body?.id), user.id)) ?? fail(404, "Food not found.");
    const food = read(req.body);
    const values = FIELDS.map((k) => food[k]);
    if (current.owner_id === user.id) {
      const [row] = await query(
        `UPDATE foods SET ${assign(3)}, edited = true, flags = NULL WHERE id = $1 AND owner_id = $2 RETURNING *`,
        [current.id, user.id, ...values],
      );
      return row;
    }
    // A built-in food stays as it is for everyone else: this person gets their own copy.
    const [copy] = await insert(
      { ...food, source: current.source, source_ref: current.source_ref, owner_id: user.id, base_id: current.id, edited: true },
      `ON CONFLICT (owner_id, base_id) WHERE base_id IS NOT NULL
       DO UPDATE SET ${FIELDS.map((k) => `${k} = EXCLUDED.${k}`).join(", ")}`,
    );
    // Their recipes and recent foods move over to the copy.
    await query(
      "UPDATE recipe_items SET food_id = $1 WHERE food_id = $2 AND recipe_id IN (SELECT id FROM recipes WHERE user_id = $3)",
      [copy.id, current.id, user.id],
    );
    await query(
      "UPDATE entry_items SET food_id = $1 WHERE food_id = $2 AND entry_id IN (SELECT id FROM entries WHERE user_id = $3)",
      [copy.id, current.id, user.id],
    );
    return copy;
  },

  DELETE: async (req, user) => {
    const id = Number(param(req, "id")) || fail(400, "bad id");
    const used = await query(
      "SELECT 1 FROM recipe_items i JOIN recipes r ON r.id = i.recipe_id WHERE i.food_id = $1 AND r.user_id = $2 LIMIT 1",
      [id, user.id],
    );
    if (used.length) fail(409, "This food is used in a recipe. Remove it there first.");
    await query("DELETE FROM foods WHERE id = $1 AND owner_id = $2 AND source IN ('custom', 'label')", [id, user.id]);
  },
});
