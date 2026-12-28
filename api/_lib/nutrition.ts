import { query } from "./db.js";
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
  estimated: boolean;
}

/**
 * Turn what the client asked to log into stored numbers.
 * With a foodId the database is authoritative. `estimate` (per 100 g, from a meal scan) only fills
 * values the database does not have, and marks the item as estimated.
 */
export async function buildItem(input: any): Promise<Item> {
  const estimate = input.estimate ?? null;
  const grams = num(input.grams, 20000);
  const servings = num(input.servings, 100);

  if (input.foodId) {
    const [food] = await query("SELECT * FROM foods WHERE id = $1", [Number(input.foodId)]);
    if (!food) fail(400, "That food no longer exists.");
    const byServing = servings !== null && servings > 0;
    const weight = byServing ? (food.serving_g === null ? null : food.serving_g * servings!) : grams;
    if (!byServing && !weight) fail(400, `Enter an amount for ${food.name}.`);

    let estimated = false;
    let kcal: number | null = null;
    if (byServing && food.serving_kcal !== null) kcal = food.serving_kcal * servings!;
    else if (weight !== null && food.kcal_100 !== null) kcal = (food.kcal_100 * weight) / 100;
    if (kcal === null && weight !== null && num(estimate?.kcal) !== null) {
      kcal = (num(estimate.kcal)! * weight) / 100;
      estimated = true;
    }
    if (kcal === null) fail(400, `No calories for ${food.name} at that amount. Log it by serving, or edit the food.`);

    const item: any = { food_id: food.id, name: food.name, grams: weight, servings: byServing ? servings : null, kcal };
    for (const key of NUTRIENTS) {
      let per100: number | null = food[`${key}_100`];
      if (per100 === null && num(estimate?.[key]) !== null) {
        per100 = num(estimate[key]);
        estimated = true;
      }
      item[key] = per100 === null || weight === null ? null : (per100 * weight) / 100;
    }
    item.estimated = estimated;
    return item;
  }

  // No database food: either an AI estimate for a weight, or numbers typed in by hand.
  const name = text(input.name) || "Food";
  if (estimate) {
    if (!grams) fail(400, `Enter grams for ${name}.`);
    const scale = (v: unknown) => (num(v) === null ? null : (num(v)! * grams!) / 100);
    const item: any = { food_id: null, name, grams, servings: null, kcal: scale(estimate.kcal) ?? 0, estimated: true };
    for (const key of NUTRIENTS) item[key] = scale(estimate[key]);
    return item;
  }
  const kcal = num(input.kcal);
  if (kcal === null) fail(400, "Enter the calories.");
  const item: any = { food_id: null, name, grams, servings: null, kcal, estimated: false };
  for (const key of NUTRIENTS) item[key] = num(input[key]);
  return item;
}

export async function recipeItems(recipeId: number, servings: number): Promise<{ name: string; items: Item[] }> {
  const [recipe] = await query("SELECT * FROM recipes WHERE id = $1", [recipeId]);
  if (!recipe) fail(404, "Recipe not found.");
  const parts = await query("SELECT food_id, grams FROM recipe_items WHERE recipe_id = $1 ORDER BY id", [recipeId]);
  const share = servings / recipe.servings;
  const items: Item[] = [];
  for (const p of parts) items.push(await buildItem({ foodId: p.food_id, grams: p.grams * share }));
  return { name: recipe.name, items };
}

export async function insertItems(entryId: number, items: Item[]) {
  for (const i of items) {
    await query(
      `INSERT INTO entry_items (entry_id, food_id, name, grams, servings, kcal, protein, carbs, fat, fibre, sugar, sodium, estimated)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [entryId, i.food_id, i.name, i.grams, i.servings, i.kcal, i.protein, i.carbs, i.fat, i.fibre, i.sugar, i.sodium, i.estimated],
    );
  }
}
