// Which dish and foods might be in a photo. Guessing is only for signed-in people.
import { query } from "./_lib/db.js";
import { fail, route } from "./_lib/http.js";
import { load, recognise, SIZE } from "./_lib/recognise.js";

export default route({
  // Loads the model ahead of the first photo. Says nothing about anyone, so it needs no sign-in.
  GET: async () => ({ ready: (await load()).labels.length }),

  POST: async (req, user) => {
    if (!user) fail(401, "signed out");
    const rgb = Buffer.from(String(req.body?.pixels ?? ""), "base64");
    if (rgb.length !== SIZE * SIZE * 3) fail(400, "That photo could not be read.");
    const guesses = await recognise(rgb);
    const keys = [...guesses.foods, ...guesses.dishes.flatMap((d) => d.parts)].map((g) => g.food);
    const rows = await query("SELECT * FROM foods WHERE ext_key = ANY($1) AND owner_id IS NULL", [keys]);
    const found = (list: { label: string; food: string }[]) => list.flatMap((g) => {
      const food = rows.find((f) => f.ext_key === g.food);
      return food ? [{ label: g.label, food }] : [];
    });
    return { dishes: guesses.dishes.map((d) => ({ dish: d.dish, parts: found(d.parts) })), foods: found(guesses.foods) };
  },
}, { open: true });
