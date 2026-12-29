import { query } from "./db.js";
import { findFood } from "./foods.js";
import { fail, num, text } from "./http.js";

export const NUTRIENTS = ["protein", "carbs", "fat", "fibre", "sugar", "sodium"] as const;

export interface Item {
  food_id: number | null;
  name: string;
  grams: number | null;
  servings: number | null;
  kcal: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fibre: number | null;
  sugar: number | null;
  sodium: number | null;
}

/** Turn what the client asked to log into stored numbers. With a foodId the database is authoritative. */
export async function buildItem(input: any, userId: number): Promise<Item> {
  const grams = num(input.grams, 20000);
  const servings = num(input.servings, 100);

  if (input.foodId) {
    const food = await findFood(Number(input.foodId), userId);
    if (!food) fail(400, "That food no longer exists.");
    const byServing = servings !== null && servings > 0;
    const weight = byServing ? (food.serving_g === null ? null : food.serving_g * servings!) : grams;
    if (!byServing && !weight) fail(400, `Enter an amount for ${food.name}.`);

    let kcal: number | null = null;
    if (byServing && food.serving_kcal !== null) kcal = food.serving_kcal * servings!;
    else if (weight !== null && food.kcal_100 !== null) kcal = (food.kcal_100 * weight) / 100;
    if (kcal === null) fail(400, `No calories for ${food.name} at that amount. Log it by serving, or edit the food.`);

    const item: any = { food_id: food.id, name: food.name, grams: weight, servings: byServing ? servings : null, kcal };
    for (const key of NUTRIENTS) {
      const per100: number | null = food[`${key}_100`];
      item[key] = per100 === null || weight === null ? null : (per100 * weight) / 100;
    }
    return item;
  }

  // No database food: numbers typed in by hand.
  const kcal = num(input.kcal);
  if (kcal === null) fail(400, "Enter the calories.");
  const item: any = { food_id: null, name: text(input.name) || "Food", grams, servings: null, kcal };
  for (const key of NUTRIENTS) item[key] = num(input[key]);
  return item;
}

export async function recipeItems(recipeId: number, servings: number, userId: number): Promise<{ name: string; items: Item[] }> {
  const [recipe] = await query("SELECT * FROM recipes WHERE id = $1 AND user_id = $2", [recipeId, userId]);
  if (!recipe) fail(404, "Recipe not found.");
  const parts = await query("SELECT food_id, grams FROM recipe_items WHERE recipe_id = $1 ORDER BY id", [recipeId]);
  const share = servings / recipe.servings;
  const items: Item[] = [];
  for (const p of parts) items.push(await buildItem({ foodId: p.food_id, grams: p.grams * share }, userId));
  return { name: recipe.name, items };
}

export async function insertItems(entryId: number, items: Item[]) {
  for (const i of items) {
    await query(
      `INSERT INTO entry_items (entry_id, food_id, name, grams, servings, kcal, protein, carbs, fat, fibre, sugar, sodium)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [entryId, i.food_id, i.name, i.grams, i.servings, i.kcal, i.protein, i.carbs, i.fat, i.fibre, i.sugar, i.sodium],
    );
  }
}

/** Renames a meal and swaps its foods for `items`, in one statement so it cannot half happen. */
export async function replaceEntry(entryId: number, name: string, items: Item[]) {
  await query(
    `WITH renamed AS (UPDATE entries SET name = $2 WHERE id = $1),
          removed AS (DELETE FROM entry_items WHERE entry_id = $1)
     INSERT INTO entry_items (entry_id, food_id, name, grams, servings, kcal, protein, carbs, fat, fibre, sugar, sodium)
     SELECT $1, food_id, name, grams, servings, kcal, protein, carbs, fat, fibre, sugar, sodium
     FROM jsonb_to_recordset($3::jsonb) AS t(food_id int, name text, grams real, servings real, kcal real,
       protein real, carbs real, fat real, fibre real, sugar real, sodium real)`,
    [entryId, name, JSON.stringify(items)],
  );
}
