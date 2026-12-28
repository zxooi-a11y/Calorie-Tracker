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

for (const file of ["../data/kkm.json", "../data/ofc.json"]) {
  const rows = JSON.parse(read(file));
  for (let i = 0; i < rows.length; i += 1000) {
    await db.query(
      `INSERT INTO foods (${names}) SELECT ${names} FROM jsonb_to_recordset($1::jsonb) AS t(${types})
       ON CONFLICT (ext_key) DO NOTHING`,
      [JSON.stringify(rows.slice(i, i + 1000))],
    );
  }
}

const [count] = await db.query("SELECT count(*)::int AS n FROM foods");
console.log(`db-setup: ready, ${count.n} foods`);
await db.end();
