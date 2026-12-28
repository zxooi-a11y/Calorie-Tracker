// Turns "200 g white rice, 2 roti canai" into foods and amounts, and works out what a portion holds.
import type { Food } from "./api";

export interface Part { text: string; name: string; grams: number | null; servings: number }
export type Mode = "servings" | "grams";
export type Match = "exact" | "close" | "weak";

const COUNTS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5, satu: 1, dua: 2, tiga: 3, setengah: 0.5 };
const WEIGHT = /(\d+(?:\.\d+)?)\s*(kg|kilograms?|grams?|gm?|ml|millilit(?:re|er)s?|l|lit(?:re|er)s?)\b/i;
const COUNT = new RegExp(`^(\\d+(?:\\.\\d+)?|${Object.keys(COUNTS).join("|")})(?:\\s*x)?\\s+`, "i");
// "2 pieces of", "a plate of". A bare "cup" stays, since "cup noodles" is a food.
const MEASURE = /^(?:(?:pcs?|pieces?|keping|biji|servings?|portions?)\b\s*(?:of\s+)?|(?:plates?|pinggan|bowls?|mangkuk|cups?|cawan|glass(?:es)?|gelas|slices?|tbsp|tsp)\s+of\s+|of\s+)/i;

export function parseMeal(input: string): Part[] {
  const pieces: string[] = [];
  for (const raw of input.split(/[\n;+]|,(?!\d)/)) {
    const piece = raw.trim();
    if (!piece) continue;
    // "fried chicken, 120 g": an amount on its own belongs to the food before it.
    if (pieces.length && !/[a-z]/i.test(piece.replace(WEIGHT, ""))) pieces[pieces.length - 1] += " " + piece;
    else pieces.push(piece);
  }
  return pieces.map((text) => {
    let rest = text;
    let grams: number | null = null;
    const weight = rest.match(WEIGHT);
    if (weight) {
      grams = Number(weight[1]) * (/^(k|l)/i.test(weight[2]) ? 1000 : 1);
      rest = rest.replace(weight[0], " ");
    }
    rest = rest.replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
    let servings = 1;
    const count = rest.match(COUNT) ?? rest.match(/\s+x\s*(\d+)$/i);
    if (count) {
      servings = COUNTS[count[1].toLowerCase()] ?? Number(count[1]);
      rest = rest.replace(count[0], "");
    }
    const name = rest.replace(MEASURE, "").replace(/^[\s\-,.:]+|[\s\-,.:]+$/g, "");
    return { text, name, grams, servings };
  }).filter((p) => p.name);
}

/**
 * Search for a food, giving up words when nothing has them all. A match is `exact` with every word,
 * `close` with all but one and at least two left, and `weak` otherwise.
 */
export async function findFoods(name: string, search: (q: string) => Promise<Food[]>) {
  const words = name.toLowerCase().split(/\s+/);
  const singular = words.map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));
  const exact = [words.join(" "), singular.join(" ")];
  const close: string[] = [];
  if (words.length > 1) {
    for (let i = words.length - 1; i >= 0; i--) close.push(singular.filter((_, j) => j !== i).join(" "));
  }
  const single = [...singular].sort((a, b) => b.length - a.length).slice(0, 2);
  const tries = [...exact, ...close, ...single];
  for (const q of new Set(tries)) {
    const foods = await search(q);
    if (!foods.length) continue;
    const match: Match = exact.includes(q) ? "exact" : q.includes(" ") ? "close" : "weak";
    return { foods: foods.slice(0, 8), match };
  }
  return { foods: [] as Food[], match: "weak" as Match };
}

export const canServe = (f: Food) => f.serving_kcal !== null || (f.serving_g !== null && f.kcal_100 !== null);
export const canWeigh = (f: Food) => f.kcal_100 !== null;

/** Same arithmetic as the server, for showing a portion before it is saved. */
export function portion(food: Food, mode: Mode, n: number) {
  const grams = mode === "grams" ? n : food.serving_g !== null ? food.serving_g * n : null;
  const kcal = mode === "servings" && food.serving_kcal !== null ? food.serving_kcal * n : grams !== null && food.kcal_100 !== null ? (food.kcal_100 * grams) / 100 : null;
  const of = (per100: number | null) => (per100 === null || grams === null ? null : (per100 * grams) / 100);
  return { kcal, protein: of(food.protein_100), carbs: of(food.carbs_100), fat: of(food.fat_100) };
}
