import { useState } from "react";
import { api, type Food } from "../api";
import { canServe as servable, canWeigh as weighable, portion, type Mode } from "../meal";
import { round } from "../util";
import { Field, NumberInput } from "../ui";
import { describe, SOURCE } from "./Foods";

/** How much of a food was eaten: by serving or by weight. */
export default function Amount({ food, day, onSaved, onEdit }: { food: Food; day: string; onSaved: () => void; onEdit: () => void }) {
  const canServe = servable(food);
  const canWeigh = weighable(food);
  const [mode, setMode] = useState<Mode>(canServe ? "servings" : "grams");
  const [amount, setAmount] = useState(canServe ? "1" : "100");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const n = Number(amount) || 0;
  const { kcal, protein, carbs, fat } = portion(food, mode, n);
  const macro = (value: number | null) => (value === null ? "–" : `${round(value)} g`);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("POST", "day", { day, items: [{ foodId: food.id, [mode]: n }] });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save}>
      <h3>{food.name}</h3>
      <p className="muted">{describe(food)} · {SOURCE[food.source]}</p>
      {food.flags && <p className="note">From the source: {food.flags}</p>}
      {canServe && canWeigh && (
        <div className="segmented">
          <button type="button" className={mode === "servings" ? "on" : ""} onClick={() => { setMode("servings"); setAmount("1"); }}>Servings</button>
          <button type="button" className={mode === "grams" ? "on" : ""} onClick={() => { setMode("grams"); setAmount(String(food.serving_g ?? 100)); }}>{food.unit === "ml" ? "Millilitres" : "Grams"}</button>
        </div>
      )}
      <Field label={mode === "servings" ? `Servings (${food.serving_label ?? "1 serving"})` : `Amount (${food.unit})`}>
        <NumberInput value={amount} onChange={setAmount} />
      </Field>
      <div className="preview">
        <span><b>{kcal === null ? "–" : round(kcal)}</b>kcal</span>
        <span><b>{macro(protein)}</b>protein</span>
        <span><b>{macro(carbs)}</b>carbs</span>
        <span><b>{macro(fat)}</b>fat</span>
      </div>
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={busy || n <= 0 || kcal === null}>Add to diary</button>
      <button type="button" onClick={onEdit}>{food.protein_100 === null ? "Add missing macros" : "Edit food"}</button>
    </form>
  );
}
