import { useState } from "react";
import { api, type Entry, type Food, type Item } from "../api";
import { canServe, canWeigh, portion, type Mode } from "../meal";
import { round } from "../util";
import { Field, NumberInput, SwipeRow } from "../ui";
import { FoodSearch } from "./Foods";

const SHOWN = [["kcal", "Calories"], ["protein", "Protein (g)"], ["carbs", "Carbs (g)"], ["fat", "Fat (g)"]] as const;
const SCALED = ["grams", "servings", "kcal", "protein", "carbs", "fat", "fibre", "sugar", "sodium"] as const;
type Shown = (typeof SHOWN)[number][0];
type Numbers = Pick<Item, (typeof SCALED)[number]>;

/**
 * A row being edited. `saved` is a food already in the meal, or one typed by hand; its amount scales
 * `base`, the numbers that go with the amount `per`. `food` is one being added from the food list.
 */
type Row = { key: number; name: string; amount: string } & (
  | { kind: "saved"; id?: number; unit: "g" | "servings" | null; per: number; base: Numbers; typed: Partial<Record<Shown, string>>; open: boolean }
  | { kind: "food"; food: Food; mode: Mode }
);

let lastKey = 0;
const text = (v: number | null) => (v === null ? "" : String(Math.round(v * 10) / 10));

function saved(item: Item): Row {
  const unit = item.servings ? "servings" : item.grams ? "g" : null;
  const per = item.servings || item.grams || 0;
  return { key: ++lastKey, kind: "saved", id: item.id, name: item.name, unit, per, amount: unit ? text(per) : "", base: item, typed: {}, open: false };
}
const typedByHand = (): Row => ({
  key: ++lastKey, kind: "saved", name: "", unit: "g", per: 0, amount: "", typed: {}, open: true,
  base: { grams: null, servings: null, kcal: null as unknown as number, protein: null, carbs: null, fat: null, fibre: null, sugar: null, sodium: null },
});

/** What the row will save: the amount's share of the numbers, then anything typed over them. */
function numbers(row: Row & { kind: "saved" }) {
  const amount = Number(row.amount) || 0;
  const factor = row.per && amount && amount !== Number(text(row.per)) ? amount / row.per : 1;
  const out = {} as Record<(typeof SCALED)[number], number | null>;
  for (const key of SCALED) out[key] = row.base[key] === null ? null : row.base[key]! * factor;
  if (!row.per && row.unit === "g") out.grams = amount || null;
  for (const [key] of SHOWN) if (row.typed[key] !== undefined) out[key] = row.typed[key] === "" ? null : Number(row.typed[key]);
  return out;
}
const values = (row: Row) => (row.kind === "food" ? portion(row.food, row.mode, Number(row.amount) || 0) : numbers(row));
const ready = (row: Row) => {
  if (row.kind === "food") return Number(row.amount) > 0 && values(row).kcal !== null;
  return !!row.name.trim() && numbers(row).kcal !== null && !(row.per && !(Number(row.amount) > 0));
};

export default function EditMeal({ entry, onSaved }: { entry: Entry; onSaved: () => void }) {
  const [name, setName] = useState(entry.name);
  const [rows, setRows] = useState<Row[]>(() => entry.items.map(saved));
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const change = (key: number, edit: object) => setRows((list) => list.map((r) => (r.key === key ? ({ ...r, ...edit } as Row) : r)));

  // Values typed over become the numbers for the current amount, so a new amount scales them too.
  function setAmount(row: Row, amount: string) {
    const kept = row.kind === "saved" && row.per && Object.keys(row.typed).length
      ? { base: { ...numbers(row) } as Numbers, per: Number(row.amount) || row.per, typed: {} }
      : {};
    change(row.key, { ...kept, amount });
  }

  function add(food: Food) {
    const mode: Mode = canServe(food) ? "servings" : "grams";
    setRows((list) => [...list, { key: ++lastKey, kind: "food", food, mode, name: food.name, amount: mode === "servings" ? "1" : "" }]);
    setSearching(false);
  }

  async function save() {
    setBusy(true);
    setError("");
    try {
      await api("PUT", `day?id=${entry.id}`, {
        name,
        items: rows.map((r) => (r.kind === "food" ? { foodId: r.food.id, [r.mode]: r.amount } : { id: r.id, name: r.name, ...numbers(r) })),
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (searching) {
    return (
      <>
        <button onClick={() => setSearching(false)}>Cancel adding</button>
        <FoodSearch onPick={add} />
      </>
    );
  }

  const total = rows.reduce((sum, r) => sum + (values(r).kcal ?? 0), 0);
  const show = (v: number | null) => (v === null ? "–" : round(v));
  return (
    <>
      <Field label="Meal name"><input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></Field>
      <p className="muted small">Change an amount and the numbers follow. Swipe a row right to delete it.</p>
      <div className="lines">
        {rows.map((row, i) => {
          const v = values(row);
          const unit = row.kind === "food" ? (row.mode === "servings" ? "servings" : row.food.unit) : row.unit;
          // A food from the list keeps its name: to swap it, delete it and add the other one.
          const byHand = row.kind === "saved" && row.id === undefined;
          return (
            <div className="edit-row" key={row.key}>
              <SwipeRow label={`Delete ${row.name || `row ${i + 1}`}`} onDelete={() => setRows((list) => list.filter((r) => r.key !== row.key))}>
                {byHand ? <input aria-label={`Food ${i + 1}`} value={row.name} autoFocus placeholder="Food name" onChange={(e) => change(row.key, { name: e.target.value })} />
                  : <b className="fixed">{row.name}</b>}
                {unit ? (
                  <label className="amount">
                    <input aria-label={`Amount ${i + 1}`} type="number" inputMode="decimal" min="0" step="any" value={row.amount}
                      onChange={(e) => setAmount(row, e.target.value)} />
                    <small>{unit}</small>
                  </label>
                ) : <span />}
              </SwipeRow>
              <div className="row small muted">
                <span className="grow">{show(v.kcal)} kcal · P {show(v.protein)} · C {show(v.carbs)} · F {show(v.fat)}</span>
                {row.kind === "saved" && <button type="button" className="plain link" onClick={() => change(row.key, { open: !row.open })}>{row.open ? "Hide values" : "Edit values"}</button>}
                {row.kind === "food" && canServe(row.food) && canWeigh(row.food) && (
                  <button type="button" className="plain link" onClick={() => change(row.key, row.mode === "servings" ? { mode: "grams", amount: String(row.food.serving_g ?? 100) } : { mode: "servings", amount: "1" })}>
                    Use {row.mode === "servings" ? (row.food.unit === "ml" ? "ml" : "grams") : "servings"}
                  </button>
                )}
              </div>
              {row.kind === "saved" && row.open && (
                <div className="grid four">
                  {SHOWN.map(([key, label]) => (
                    <Field key={key} label={label}>
                      <NumberInput value={row.typed[key] ?? text(numbers(row)[key])} onChange={(value) => change(row.key, { typed: { ...row.typed, [key]: value } })} />
                    </Field>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <button type="button" onClick={() => setSearching(true)}>+ Add from food list</button>
      <button type="button" onClick={() => setRows((list) => [...list, typedByHand()])}>+ Add by hand</button>
      {error && <p className="error">{error}</p>}
      {!rows.length && <p className="note">A meal needs at least one food. Go back to delete the whole meal.</p>}
      <button className="primary" disabled={busy || !rows.length || !rows.every(ready)} onClick={save}>{busy ? "Saving…" : `Save changes · ${round(total)} kcal`}</button>
    </>
  );
}
