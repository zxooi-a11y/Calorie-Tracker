import { neon } from "@neondatabase/serverless";

const sql = neon(process.env.DATABASE_URL);
const num = (v) => Math.max(0, Math.min(99999, Math.round(Number(v) || 0)));
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || "");

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  // Optional passcode: set APP_KEY in Vercel to lock the app.
  if (process.env.APP_KEY && req.headers["x-app-key"] !== process.env.APP_KEY) {
    return res.status(401).json({ error: "locked" });
  }

  try {
    if (req.method === "GET") {
      const day = req.query.day;
      if (!isDay(day)) return res.status(400).json({ error: "bad day" });
      const [meals, goals] = await Promise.all([
        sql`SELECT id, name, calories, protein, carbs, fat, photo, created_at
            FROM meals WHERE day = ${day} ORDER BY created_at`,
        sql`SELECT calories, protein, carbs, fat FROM goals WHERE id = 1`,
      ]);
      return res.json({ meals, goals: goals[0] });
    }

    if (req.method === "POST") {
      const b = req.body || {};
      if (!isDay(b.day)) return res.status(400).json({ error: "bad day" });
      const name = String(b.name || "Meal").slice(0, 80);
      const photo =
        typeof b.photo === "string" && b.photo.startsWith("data:image/") && b.photo.length < 600000
          ? b.photo
          : null;
      const rows = await sql`
        INSERT INTO meals (day, name, calories, protein, carbs, fat, photo)
        VALUES (${b.day}, ${name}, ${num(b.calories)}, ${num(b.protein)}, ${num(b.carbs)}, ${num(b.fat)}, ${photo})
        RETURNING id, name, calories, protein, carbs, fat, photo, created_at`;
      return res.status(201).json(rows[0]);
    }

    if (req.method === "PUT") {
      const b = req.body || {};
      await sql`UPDATE goals SET calories = ${num(b.calories)}, protein = ${num(b.protein)},
                carbs = ${num(b.carbs)}, fat = ${num(b.fat)} WHERE id = 1`;
      return res.json({ ok: true });
    }

    if (req.method === "DELETE") {
      const id = Number(req.query.id);
      if (!id) return res.status(400).json({ error: "bad id" });
      await sql`DELETE FROM meals WHERE id = ${id}`;
      return res.json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, PUT, DELETE");
    return res.status(405).end();
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "server error" });
  }
}
