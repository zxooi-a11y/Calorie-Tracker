import { useEffect, useState } from "react";
import { api, type Food } from "../api";
import { round } from "../util";
import { Field, NumberInput } from "../ui";

export const SOURCE = { kkm: "Malaysian list", ofc: "Open-Food-Calories", cofid: "CoFID (UK)", subway: "Subway (Singapore)", label: "Scanned label", custom: "My food" };

export const describe = (f: Food) =>
  f.serving_kcal !== null && f.serving_label
    ? `${round(f.serving_kcal)} kcal per ${f.serving_label.replace(/^1 /, "")}${f.serving_g ? ` (${round(f.serving_g)} ${f.unit})` : ""}`
    : f.kcal_100 !== null ? `${round(f.kcal_100)} kcal per 100 ${f.unit}` : f.serving_kcal !== null ? `${round(f.serving_kcal)} kcal per serving` : "no calories";

export function FoodSearch({ onPick, mineOnly = false }: { onPick: (f: Food) => void; mineOnly?: boolean }) {
  const [q, setQ] = useState("");
  const [foods, setFoods] = useState<Food[]>();
  const [error, setError] = useState("");

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      api<Food[]>("GET", mineOnly ? "foods?mine=1" : `foods?q=${encodeURIComponent(q)}`)
        .then((list) => {
          if (!current) return;
          setError("");
          const words = q.toLowerCase();
          setFoods(mineOnly ? list.filter((f) => f.name.toLowerCase().includes(words)) : list);
        })
        .catch((e) => current && setError(e.message));
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [q, mineOnly]);

  return (
    <>
      <input type="search" placeholder="Search, e.g. nasi lemak" value={q} autoFocus onChange={(e) => setQ(e.target.value)} />
      {error && <p className="error">{error}</p>}
      {!mineOnly && !q && !!foods?.length && <p className="muted">Recently logged</p>}
      {foods && !foods.length && <p className="empty">{q ? "No match. Try another word, or enter it manually." : mineOnly ? "No foods of your own yet." : "Type to search."}</p>}
      <ul className="list">
        {foods?.map((f) => (
          <li key={f.id}>
            <button onClick={() => onPick(f)}>
              <span>
                <b>{f.name}</b>
                <small>{[f.name_alt, f.brand].filter(Boolean).join(" · ")}</small>
                <small>{describe(f)} · {SOURCE[f.source]}{f.base_id ? ", your edit" : ""}{f.protein_100 === null ? " · no macros" : f.flags?.includes("estimated from") ? " · estimated macros" : ""}</small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

const NUTRIENT_FIELDS = [
  ["protein_100", "Protein (g)"], ["carbs_100", "Carbs (g)"], ["fat_100", "Fat (g)"],
  ["fibre_100", "Fibre (g)"], ["sugar_100", "Sugar (g)"], ["sodium_100", "Sodium (mg)"],
] as const;

export type Draft = Record<string, string | number | null | undefined>;
export type Basis = "100" | "serving";

/** Values typed per serving, restated per 100 g or ml, which is how foods are stored. */
function toPer100(food: Draft): Draft {
  const size = Number(food.serving_g);
  const out: Draft = { ...food, serving_label: food.serving_label || "1 serving", serving_kcal: food.kcal_100 };
  for (const key of ["kcal_100", ...NUTRIENT_FIELDS.map(([k]) => k)]) {
    const value = food[key];
    out[key] = value === null || value === undefined || value === "" ? null : Math.round((Number(value) / size) * 10000) / 100;
  }
  return out;
}

/** Create or edit a food. `per` says what the numbers shown refer to; `doubt` lists fields to highlight. */
export function FoodForm({ initial, per: firstPer = "100", doubt = [], onSaved, onDeleted }: { initial?: Draft; per?: Basis; doubt?: string[]; onSaved: (f: Food) => void; onDeleted?: () => void }) {
  const [food, setFood] = useState<Draft>(initial ?? { unit: "g" });
  const [per, setPer] = useState<Basis>(firstPer);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key: string) => (value: string) => setFood((f) => {
    const next = { ...f, [key]: value };
    // A changed calorie or serving figure replaces the published per-serving value.
    if (per === "100" && (key === "kcal_100" || key === "serving_g")) next.serving_kcal = null;
    return next;
  });
  const v = (key: string) => food[key] ?? "";

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (per === "serving" && !(Number(food.serving_g) > 0)) return setError(`Enter the serving size in ${v("unit") || "g"}.`);
    const body = per === "serving" ? toPer100(food) : food;
    setBusy(true);
    setError("");
    try {
      onSaved(await api<Food>(food.id ? "PUT" : "POST", "foods", body));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirm("Delete this food?")) return;
    try {
      await api("DELETE", `foods?id=${food.id}`);
      onDeleted?.();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form onSubmit={save}>
      {food.flags && <p className="note">Note: {food.flags}</p>}
      <Field label="Name"><input value={v("name")} required maxLength={120} onChange={(e) => set("name")(e.target.value)} /></Field>
      <Field label="Brand (optional)"><input value={v("brand")} onChange={(e) => set("brand")(e.target.value)} /></Field>
      <div className="grid">
        <Field label="Measured in">
          <select value={v("unit") || "g"} onChange={(e) => set("unit")(e.target.value)}>
            <option value="g">grams</option>
            <option value="ml">millilitres</option>
          </select>
        </Field>
        <Field label="Serving size" doubt={doubt.includes("serving_g")}><NumberInput value={v("serving_g")} onChange={set("serving_g")} /></Field>
      </div>
      <Field label="The numbers below are">
        <select value={per} onChange={(e) => setPer(e.target.value as Basis)}>
          <option value="100">per 100 {v("unit") || "g"}</option>
          <option value="serving">per serving</option>
        </select>
      </Field>
      <p className="muted small">Leave blank what you don't know.</p>
      <div className="grid">
        <Field label="Calories (kcal)" doubt={doubt.includes("kcal_100")}><NumberInput value={v("kcal_100")} onChange={set("kcal_100")} /></Field>
        {NUTRIENT_FIELDS.map(([key, label]) => (
          <Field label={label} key={key} doubt={doubt.includes(key)}><NumberInput value={v(key)} onChange={set(key)} /></Field>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={busy}>Save food</button>
      {onDeleted && (food.source === "custom" || food.source === "label") && <button type="button" className="danger" onClick={remove}>Delete food</button>}
    </form>
  );
}
