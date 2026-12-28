import { useEffect, useState } from "react";
import { api, type Food } from "../api";
import { round, shrink } from "../util";
import { Field, Icon, NumberInput, PhotoButtons } from "../ui";
import { FoodForm, SOURCE, type Draft } from "./Foods";

interface Estimate { kcal: number; protein: number; carbs: number; fat: number; fibre: number; sugar: number; sodium: number }
interface Scanned { name: string; grams: number | string; estimate: Estimate; candidates: Food[]; foodId: number | null }

/** Same rule as the server: database values first, the estimate only where the database is blank. */
function preview(item: Scanned) {
  const food = item.candidates.find((c) => c.id === item.foodId);
  const grams = Number(item.grams) || 0;
  let estimated = !food;
  const value = (own: number | null | undefined, guess: number) => {
    if (own !== null && own !== undefined) return (own * grams) / 100;
    estimated = true;
    return (guess * grams) / 100;
  };
  return {
    kcal: value(food?.kcal_100, item.estimate.kcal),
    protein: value(food?.protein_100, item.estimate.protein),
    carbs: value(food?.carbs_100, item.estimate.carbs),
    fat: value(food?.fat_100, item.estimate.fat),
    estimated,
  };
}

function useAI() {
  const [ai, setAI] = useState<boolean>();
  useEffect(() => { api<{ ai: boolean }>("GET", "profile").then((p) => setAI(p.ai)).catch(() => setAI(true)); }, []);
  return ai;
}
const NoKey = () => <p className="note">Camera scanning is switched off until an Anthropic API key is added in Vercel as <code>ANTHROPIC_API_KEY</code> and the app is redeployed. Search and manual entry work now.</p>;

export function ScanMeal({ day, onSaved }: { day: string; onSaved: () => void }) {
  const ai = useAI();
  const [photo, setPhoto] = useState<{ full: string; thumb: string }>();
  const [description, setDescription] = useState("");
  const [grams, setGrams] = useState("");
  const [result, setResult] = useState<{ name: string; items: Scanned[] }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");

  async function choose(file: File) {
    setError("");
    try {
      setPhoto({ full: await shrink(file, 1280, 0.8), thumb: await shrink(file, 420, 0.7) });
    } catch {
      setError("That photo could not be opened.");
    }
  }

  async function analyse() {
    setBusy("Looking at your meal…");
    setError("");
    try {
      const out = await api<{ name: string; items: Scanned[] }>("POST", "scan", { kind: "meal", photo: photo?.full, description, grams });
      if (!out.items.length) setError("No food found. Try another photo or add a description.");
      else setResult(out);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function save() {
    setBusy("Saving…");
    setError("");
    try {
      await api("POST", "day", {
        day,
        name: result!.name,
        photo: photo?.thumb,
        items: result!.items.map((i) => ({ foodId: i.foodId, name: i.name, grams: i.grams, estimate: i.estimate })),
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy("");
    }
  }

  const update = (index: number, change: Partial<Scanned>) =>
    setResult((r) => r && { ...r, items: r.items.map((item, i) => (i === index ? { ...item, ...change } : item)) });

  if (result) {
    const previews = result.items.map(preview);
    return (
      <>
        <p className="muted">Check the foods and weights before saving. ~ marks an AI estimate.</p>
        <Field label="Meal name"><input value={result.name} onChange={(e) => setResult({ ...result, name: e.target.value })} /></Field>
        {result.items.map((item, i) => (
          <div className="card scanned" key={i}>
            <div className="row">
              <b className="grow">{item.name}</b>
              <button className="plain" aria-label={`Remove ${item.name}`} onClick={() => setResult({ ...result, items: result.items.filter((_, j) => j !== i) })}><Icon name="trash" size={18} /></button>
            </div>
            <Field label="Weight (g or ml)"><NumberInput value={item.grams} onChange={(v) => update(i, { grams: v })} /></Field>
            <Field label="Values from">
              <select value={item.foodId ?? ""} onChange={(e) => update(i, { foodId: Number(e.target.value) || null })}>
                <option value="">~ AI estimate</option>
                {item.candidates.map((c) => (
                  <option key={c.id} value={c.id}>{c.name} ({SOURCE[c.source]}{c.protein_100 === null ? ", calories only" : ""})</option>
                ))}
              </select>
            </Field>
            <p className="line">
              {previews[i].estimated && "~ "}{round(previews[i].kcal)} kcal · P {round(previews[i].protein)} g · C {round(previews[i].carbs)} g · F {round(previews[i].fat)} g
            </p>
          </div>
        ))}
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={!!busy || !result.items.length || result.items.some((i) => !Number(i.grams))} onClick={save}>
          {busy || `Add ${round(previews.reduce((s, p) => s + p.kcal, 0))} kcal to diary`}
        </button>
        <button onClick={() => setResult(undefined)}>Start again</button>
      </>
    );
  }

  return (
    <>
      {ai === false && <NoKey />}
      {photo && <img className="full" src={photo.full} alt="Your meal" />}
      <PhotoButtons onFile={choose} />
      <Field label="Description (optional)">
        <textarea rows={2} value={description} placeholder="e.g. nasi lemak, rice 200 g, one fried chicken thigh" onChange={(e) => setDescription(e.target.value)} />
      </Field>
      <Field label="Total weight in grams (optional)"><NumberInput value={grams} onChange={setGrams} /></Field>
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={!!busy || ai === false || (!photo && !description.trim())} onClick={analyse}>{busy || "Work out calories"}</button>
    </>
  );
}

interface Values { kcal: number | null; protein: number | null; carbs: number | null; fat: number | null; fibre: number | null; sugar: number | null; sodium_mg: number | null }
interface Label { name: string; brand: string; unit: "g" | "ml"; serving_size: number | null; per_serving: Values; per_100: Values }

/** The food table stores values per 100. Use the label's own column, or scale up the serving column. */
function toDraft(label: Label): Draft {
  const per100 = (key: keyof Values) => {
    if (label.per_100[key] !== null) return label.per_100[key];
    const serving = label.per_serving[key];
    return serving !== null && label.serving_size ? Math.round((serving / label.serving_size) * 10000) / 100 : null;
  };
  return {
    source: "label",
    name: label.name,
    brand: label.brand,
    unit: label.unit,
    serving_g: label.serving_size,
    serving_label: label.serving_size ? "1 serving" : null,
    serving_kcal: label.per_serving.kcal,
    kcal_100: per100("kcal"),
    protein_100: per100("protein"),
    carbs_100: per100("carbs"),
    fat_100: per100("fat"),
    fibre_100: per100("fibre"),
    sugar_100: per100("sugar"),
    sodium_100: per100("sodium_mg"),
  };
}

export function ScanLabel({ onSaved }: { onSaved: (f: Food) => void }) {
  const ai = useAI();
  const [draft, setDraft] = useState<Draft>();
  const [photo, setPhoto] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function choose(file: File) {
    setError("");
    setBusy(true);
    try {
      const data = await shrink(file, 1600, 0.85);
      setPhoto(data);
      setDraft(toDraft(await api<Label>("POST", "scan", { kind: "label", photo: data })));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {ai === false && <NoKey />}
      {photo && <img className="full" src={photo} alt="Nutrition label" />}
      {draft ? (
        <>
          <p className="muted">Compare with the label, fix anything wrong, then save.</p>
          <FoodForm initial={draft} onSaved={onSaved} />
        </>
      ) : busy ? <p className="empty">Reading the label…</p> : ai !== false && <PhotoButtons onFile={choose} />}
      {error && <p className="error">{error}</p>}
    </>
  );
}
