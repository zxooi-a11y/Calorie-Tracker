// Runs before every build: creates missing tables and imports the food data.
// Safe to re-run. Existing rows, including your edits, are never overwritten.
import { readFileSync } from "node:fs";
import { connect } from "../api/_lib/connect.mjs";

if (!process.env.DATABASE_URL) {
  console.log("db-setup: no DATABASE_URL, skipping");
  process.exit(0);
}

const db = await connect(process.env.DATABASE_URL);
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

const schema = read("../db/schema.sql").replace(/--.*$/gm, "");
for (const statement of schema.split(";").map((s) => s.trim()).filter(Boolean)) {
  await db.query(statement);
}

const columns = {
  ext_key: "text", name: "text", name_alt: "text", serving_label: "text", serving_g: "real",
  serving_kcal: "real", unit: "text", kcal_100: "real", protein_100: "real", carbs_100: "real",
  fat_100: "real", fibre_100: "real", sugar_100: "real", sodium_100: "real", source: "text",
  source_ref: "text", flags: "text",
};
const names = Object.keys(columns).join(", ");
const types = Object.entries(columns).map(([k, v]) => `${k} ${v}`).join(", ");

for (const file of ["../data/kkm.json", "../data/ofc.json", "../data/cofid.json", "../data/extra.json", "../data/subway.json"]) {
  const rows = JSON.parse(read(file));
  for (let i = 0; i < rows.length; i += 1000) {
    await db.query(
      `INSERT INTO foods (${names}) SELECT ${names} FROM jsonb_to_recordset($1::jsonb) AS t(${types})
       ON CONFLICT (ext_key) DO NOTHING`,
      [JSON.stringify(rows.slice(i, i + 1000))],
    );
  }
}

// Foods with no macros borrow the protein/carbs/fat split of the matching CoFID food,
// scaled so their own calorie figure is unchanged. Only empty built-in rows are filled.
await db.query(
  `UPDATE foods f SET
     protein_100 = round((c.protein_100 * f.kcal_100 / c.kcal_100)::numeric, 1),
     carbs_100 = round((c.carbs_100 * f.kcal_100 / c.kcal_100)::numeric, 1),
     fat_100 = round((c.fat_100 * f.kcal_100 / c.kcal_100)::numeric, 1),
     flags = concat_ws('; ', f.flags, 'protein, carbs and fat are estimated from a similar food in CoFID 2021: ' || c.name)
   FROM jsonb_to_recordset($1::jsonb) AS m(food text, cofid text), foods c
   WHERE f.ext_key = m.food AND c.ext_key = m.cofid AND c.owner_id IS NULL AND c.kcal_100 > 0
     -- more than this per 100 g is impossible, so the food's own calories or weight must be off
     AND (c.protein_100 + c.carbs_100 + c.fat_100) * f.kcal_100 / c.kcal_100 <= 105
     AND f.owner_id IS NULL AND NOT f.edited
     AND f.protein_100 IS NULL AND f.carbs_100 IS NULL AND f.fat_100 IS NULL`,
  [read("../data/cofid-matches.json")],
);

const [count] = await db.query("SELECT count(*)::int AS n FROM foods");
console.log(`db-setup: ready, ${count.n} foods`);
await db.end();
