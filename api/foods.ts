import { query } from "./_lib/db.js";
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

export default route({
  GET: async (req) => {
    const id = Number(param(req, "id"));
    if (id) return (await query("SELECT * FROM foods WHERE id = $1", [id]))[0] ?? fail(404, "Food not found.");
    if (param(req, "mine")) {
      return query(
        "SELECT * FROM foods WHERE source IN ('custom', 'label') OR edited ORDER BY lower(name) LIMIT 500",
      );
    }
    const q = text(param(req, "q"), 80);
    if (q) return searchFoods(q, 40);
    // Nothing typed yet: show what was logged most recently.
    return query(
      `SELECT f.* FROM foods f JOIN (SELECT food_id, max(id) AS last FROM entry_items
       WHERE food_id IS NOT NULL GROUP BY food_id) r ON r.food_id = f.id ORDER BY r.last DESC LIMIT 30`,
    );
  },

  POST: async (req) => {
    const food = read(req.body ?? {});
    food.source = req.body?.source === "label" ? "label" : "custom";
    const keys = Object.keys(food);
    const [row] = await query(
      `INSERT INTO foods (${keys.join(", ")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
      keys.map((k) => food[k]),
    );
    return row;
  },

  // Editing any food, imported ones included, is how gaps in the data get filled.
  PUT: async (req) => {
    const id = Number(req.body?.id) || fail(400, "bad id");
    const food = read(req.body);
    const [row] = await query(
      `UPDATE foods SET ${FIELDS.map((k, i) => `${k} = $${i + 2}`).join(", ")}, edited = true, flags = NULL
       WHERE id = $1 RETURNING *`,
      [id, ...FIELDS.map((k) => food[k])],
    );
    return row ?? fail(404, "Food not found.");
  },

  DELETE: async (req) => {
    const id = Number(param(req, "id")) || fail(400, "bad id");
    const used = await query("SELECT 1 FROM recipe_items WHERE food_id = $1 LIMIT 1", [id]);
    if (used.length) fail(409, "This food is used in a recipe. Remove it there first.");
    await query("DELETE FROM foods WHERE id = $1 AND source IN ('custom', 'label')", [id]);
  },
});
