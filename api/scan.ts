import Anthropic from "@anthropic-ai/sdk";
import { fail, num, route, text } from "./_lib/http.js";
import { searchFoods } from "./_lib/search.js";

const MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5-6";

const object = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const list = (items: unknown) => ({ type: "array", items });
const str = { type: "string" };
const n = { type: "number" };
const maybe = { anyOf: [{ type: "number" }, { type: "null" }] };

const MEAL = object({
  meal_name: str,
  items: list(
    object({
      name: str,
      search_terms: list(str),
      grams: n,
      kcal_100: n,
      protein_100: n,
      carbs_100: n,
      fat_100: n,
      fibre_100: n,
      sugar_100: n,
      sodium_mg_100: n,
    }),
  ),
});

const PICK = object({ choices: list(object({ item: { type: "integer" }, food_id: { anyOf: [{ type: "integer" }, { type: "null" }] } })) });

const nutrients = object({ kcal: maybe, protein: maybe, carbs: maybe, fat: maybe, fibre: maybe, sugar: maybe, sodium_mg: maybe });
const LABEL = object({
  readable: { type: "boolean" },
  name: str,
  brand: str,
  unit: { type: "string", enum: ["g", "ml"] },
  serving_size: maybe,
  per_serving: nutrients,
  per_100: nutrients,
});

async function ask(schema: object, content: Anthropic.Beta.BetaContentBlockParam[]): Promise<any> {
  const client = new Anthropic();
  let response;
  try {
    response = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: schema as Record<string, unknown> } },
      messages: [{ role: "user", content }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) fail(502, "The Anthropic API key was rejected.");
    if (e instanceof Anthropic.RateLimitError) fail(429, "The AI is busy. Try again in a moment.");
    if (e instanceof Anthropic.APIError) {
      console.error(e);
      fail(502, "The AI request failed. Try again.");
    }
    throw e;
  }
  if (response!.stop_reason !== "end_turn") fail(502, "The AI could not read that. Try another photo.");
  const out = response!.content.find((b) => b.type === "text");
  try {
    return JSON.parse(out && out.type === "text" ? out.text : "");
  } catch {
    return fail(502, "The AI could not read that. Try another photo.");
  }
}

function image(data: unknown): Anthropic.Beta.BetaImageBlockParam {
  const m = typeof data === "string" && data.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/);
  if (!m || (data as string).length > 4_000_000) fail(400, "Send a photo.");
  return { type: "image", source: { type: "base64", media_type: "image/jpeg", data: (m as RegExpMatchArray)[1] } };
}

async function meal(photo: unknown, description: string, grams: number | null) {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (photo) content.push(image(photo));
  else if (!description) fail(400, "Add a photo or a description.");
  content.push({
    type: "text",
    text: `List the foods in this meal for a calorie diary. The meals are usually Malaysian.
One item per food or drink as it would appear in a food table: keep a named dish (nasi lemak, char kuey teow) as one item unless its parts are clearly separate servings.
For each item give: the name in English; 1 to 3 short search_terms for a food database, including the Malay name where there is one; the edible weight in grams (ml for drinks); and your estimate of its nutrients per 100 g.
Weights and details stated by the person are correct; use them over what the photo suggests.
If there is no food, return an empty list.
Person's description: ${description || "(none)"}
Person's total weight in grams: ${grams ?? "(not given)"}`,
  });
  const seen = await ask(MEAL, content);
  const items = await Promise.all(
    seen.items.slice(0, 12).map(async (it: any) => {
      const found = new Map<number, any>();
      for (const term of [it.name, ...it.search_terms].slice(0, 4)) {
        for (const food of await searchFoods(text(term, 80), 6)) found.set(food.id, food);
      }
      return { ...it, candidates: [...found.values()].slice(0, 12) };
    }),
  );

  let choices: any[] = [];
  if (items.some((i) => i.candidates.length)) {
    const listing = items
      .map(
        (i, index) =>
          `Item ${index}: ${i.name} (about ${Math.round(i.grams)} g, about ${Math.round(i.kcal_100)} kcal per 100 g)\n` +
          i.candidates.map((c: any) => `  id ${c.id}: ${c.name}${c.name_alt ? ` / ${c.name_alt}` : ""}, ${c.kcal_100 === null ? "?" : Math.round(c.kcal_100)} kcal per 100 g`).join("\n"),
      )
      .join("\n\n");
    choices = (
      await ask(PICK, [
        {
          type: "text",
          text: `For each item, pick the database food that is the same food prepared the same way. A wrong match is worse than none: use null when no candidate is really the same food.\n\n${listing}`,
        },
      ])
    ).choices;
  }

  return {
    name: seen.meal_name,
    items: items.map((i, index) => {
      const pick = choices.find((c) => c.item === index)?.food_id;
      return {
        name: i.name,
        grams: Math.round(i.grams),
        estimate: {
          kcal: i.kcal_100, protein: i.protein_100, carbs: i.carbs_100, fat: i.fat_100,
          fibre: i.fibre_100, sugar: i.sugar_100, sodium: i.sodium_mg_100,
        },
        candidates: i.candidates,
        foodId: i.candidates.some((c: any) => c.id === pick) ? pick : null,
      };
    }),
  };
}

async function label(photo: unknown) {
  const out = await ask(LABEL, [
    image(photo),
    {
      type: "text",
      text: `Read the nutrition information label in this photo.
Report only what is printed. Use null for anything missing, cut off or unreadable; never work a value out from another column or guess it.
per_serving and per_100 are the label's own columns (per 100 g or 100 ml). Energy in kcal; if only kJ is printed, divide by 4.184. Sodium in mg.
name and brand: from the packaging if visible, otherwise an empty string.
Set readable to false if there is no nutrition label.`,
    },
  ]);
  if (!out.readable) fail(422, "No readable nutrition label found. Try a closer, sharper photo.");
  return out;
}

export default route({
  POST: async (req) => {
    if (!process.env.ANTHROPIC_API_KEY) fail(503, "Camera scanning needs an Anthropic API key in Vercel (ANTHROPIC_API_KEY).");
    const b = req.body ?? {};
    if (b.kind === "label") return label(b.photo);
    return meal(b.photo, text(b.description, 500), num(b.grams, 20000));
  },
});
