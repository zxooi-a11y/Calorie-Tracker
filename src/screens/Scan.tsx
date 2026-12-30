import { useState } from "react";
import { api, type Food } from "../api";
import { canServe, canWeigh, findFoods, parseMeal, portion, type Match, type Mode, type Part } from "../meal";
import { KEYS, type Label } from "../ocr/parse";
import { readLabel } from "../ocr/read";
import { round, shrink, squarePixels } from "../util";
import { Field, Icon, NumberInput, PhotoButtons, SwipeRow } from "../ui";
import { FoodForm, SOURCE, type Basis, type Draft } from "./Foods";

interface Guess { label: string; food: Food }
interface Guesses { dishes: { dish: string; parts: Guess[] }[]; foods: Guess[] }
/** `auto` marks a row the photo filled in, which choosing another dish may replace. */
interface Line { id: number; name: string; grams: string; auto?: boolean }

const MAX_LINES = 15;
let lastId = 0;
const newLine = (name = "", auto = false): Line => ({ id: ++lastId, name, grams: "", auto });

/** One typed row. A count in the name ("2 roti canai") still works when the grams are left empty. */
function toPart(line: Line): Part | undefined {
  const part = parseMeal(line.name.replace(/[\n;+,]/g, " "))[0];
  if (!part) return;
  const grams = Number(line.grams) || part.grams;
  return { ...part, grams, text: line.grams ? `${line.name.trim()}, ${line.grams} g` : part.text };
}

interface Row { part: Part; foods: Food[]; match: Match; foodId: number | null; mode: Mode; amount: string; kcal: string; protein: string; carbs: string; fat: string }

/** The amount to start from for a food: the weight typed, else the number of servings. */
function start(part: Part, food: Food | undefined): { mode: Mode; amount: string } {
  if (!food) return { mode: "grams", amount: part.grams ? String(part.grams) : "" };
  if (part.grams && canWeigh(food)) return { mode: "grams", amount: String(part.grams) };
  if (canServe(food)) return { mode: "servings", amount: String(part.servings) };
  return { mode: "grams", amount: "" };
}

const rowPortion = (row: Row) => {
  const food = row.foods.find((f) => f.id === row.foodId);
  if (food) return portion(food, row.mode, Number(row.amount) || 0);
  const typed = (v: string) => (v === "" ? null : Number(v));
  return { kcal: typed(row.kcal), protein: typed(row.protein), carbs: typed(row.carbs), fat: typed(row.fat) };
};
const ready = (row: Row) => (row.foodId ? Number(row.amount) > 0 && rowPortion(row).kcal !== null : row.kcal !== "");
const grams = (v: number | null) => (v === null ? "–" : `${round(v)} g`);

/** A meal typed in words, looked up in the food database. A photo can suggest the words. */
export function LogMeal({ day, onSaved }: { day: string; onSaved: () => void }) {
  const [photo, setPhoto] = useState("");
  const [lines, setLines] = useState<Line[]>(() => [newLine()]);
  const [added, setAdded] = useState(0); // the row to put the cursor in
  const [name, setName] = useState("");
  const [rows, setRows] = useState<Row[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [file, setFile] = useState<File>();
  const [guesses, setGuesses] = useState<Guesses>();
  const [dish, setDish] = useState("");
  const [looking, setLooking] = useState(false);

  async function choose(chosen: File) {
    setError("");
    setGuesses(undefined);
    fill("", []); // rows from the last photo go
    try {
      setPhoto(await shrink(chosen, 420, 0.7));
      setFile(chosen);
      api("GET", "recognise").catch(() => {}); // get the server's model ready while the person reads
    } catch {
      setError("That photo could not be opened.");
    }
  }

  async function suggest() {
    setLooking(true);
    setError("");
    try {
      const found = await api<Guesses>("POST", "recognise", { pixels: await squarePixels(file!) });
      setGuesses(found);
      const best = found.dishes[0];
      if (best) fill(best.dish, best.parts);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLooking(false);
    }
  }

  const named = (line: Line, label: string) => line.name.trim().toLowerCase() === label;
  const has = (label: string) => lines.some((l) => named(l, label));
  // Typing in a row makes it the person's own.
  const change = (id: number, edit: Partial<Line>) => setLines((list) => list.map((l) => (l.id === id ? { ...l, ...edit, auto: edit.name === undefined && l.auto } : l)));
  /** Puts a dish's foods into rows, in place of those from another dish. Typed rows and weights stay. */
  function fill(name: string, parts: Guess[]) {
    setDish(name);
    setLines((list) => {
      const wanted = parts.map((p) => p.label);
      const kept = list.filter((l) => l.grams || (l.auto ? wanted.some((w) => named(l, w)) : l.name.trim()));
      const extra = wanted.filter((w) => !kept.some((l) => named(l, w))).map((w) => newLine(w, true));
      const next = [...kept, ...extra].slice(0, MAX_LINES);
      return next.length ? next : [newLine()];
    });
  }
  const remove = (keep: (l: Line) => boolean) => setLines((list) => {
    const rest = list.filter(keep);
    return rest.length ? rest : [newLine()];
  });
  function toggle(label: string) {
    if (has(label)) return remove((l) => !named(l, label));
    setLines((list) => {
      if (list.length >= MAX_LINES) return list;
      const empty = list.find((l) => !l.name.trim() && !l.grams);
      return empty ? list.map((l) => (l === empty ? { ...l, name: label } : l)) : [...list, newLine(label)];
    });
  }
  function addLine() {
    const line = newLine();
    setAdded(line.id);
    setLines((list) => [...list, line]);
  }

  async function find() {
    if (lines.some((l) => l.grams && !toPart(l))) return setError("A row has grams but no food.");
    const parts = lines.flatMap((l) => toPart(l) ?? []);
    if (!parts.length) return setError("Type at least one food.");
    setBusy("Finding your foods…");
    setError("");
    try {
      const search = (q: string) => api<Food[]>("GET", `foods?q=${encodeURIComponent(q)}`);
      const found = await Promise.all(parts.map(async (part): Promise<Row> => {
        let { foods, match } = await findFoods(part.name, search);
        // A food picked from the photo suggestions is already known.
        const known = guesses ? [...guesses.dishes.flatMap((d) => d.parts), ...guesses.foods] : [];
        const picked = known.find((g) => g.label === part.name.toLowerCase())?.food;
        if (picked) {
          foods = [picked, ...foods.filter((f) => f.id !== picked.id)];
          match = "exact";
        }
        // A weak match is offered in the list but never chosen for the person.
        const best = match === "weak" ? undefined : foods[0];
        return { part, foods, match, foodId: best?.id ?? null, ...start(part, best), kcal: "", protein: "", carbs: "", fat: "" };
      }));
      setRows(found);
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
        name,
        photo: photo || undefined,
        items: rows!.map((r) => r.foodId
          ? { foodId: r.foodId, [r.mode]: r.amount }
          : { name: r.part.name, grams: r.part.grams, kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat }),
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy("");
    }
  }

  const update = (index: number, change: Partial<Row>) => setRows((list) => list?.map((r, i) => (i === index ? { ...r, ...change } : r)));

  if (rows) {
    const total = rows.reduce((s, r) => s + (rowPortion(r).kcal ?? 0), 0);
    return (
      <>
        <p className="muted">Check each food and amount before saving.</p>
        {rows.map((row, i) => {
          const food = row.foods.find((f) => f.id === row.foodId);
          const values = rowPortion(row);
          return (
            <div className="card scanned" key={i}>
              <div className="row">
                <b className="grow">{row.part.text}</b>
                <button className="plain" aria-label={`Remove ${row.part.text}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}><Icon name="trash" size={18} /></button>
              </div>
              {!row.foods.length && <p className="note">Not in the food list. Type its values, or remove it.</p>}
              {!!row.foods.length && row.match === "close" && <p className="note">No exact match. Check this is the right food.</p>}
              {!!row.foods.length && row.match === "weak" && <p className="note">No close match. Pick one from the list, or type its values.</p>}
              {!!row.foods.length && (
                <Field label="Food">
                  <select value={row.foodId ?? ""} onChange={(e) => {
                    const id = Number(e.target.value) || null;
                    update(i, { foodId: id, ...start(row.part, row.foods.find((f) => f.id === id)) });
                  }}>
                    {row.foods.map((f) => (
                      <option key={f.id} value={f.id}>{f.name} ({SOURCE[f.source]}{f.protein_100 === null ? ", calories only" : ""})</option>
                    ))}
                    <option value="">Type the values myself</option>
                  </select>
                </Field>
              )}
              {food ? (
                <>
                  <div className="grid">
                    <Field label="Count in">
                      <select value={row.mode} onChange={(e) => update(i, { mode: e.target.value as Mode, amount: e.target.value === "servings" ? "1" : String(food.serving_g ?? 100) })}>
                        {canServe(food) && <option value="servings">servings</option>}
                        {canWeigh(food) && <option value="grams">{food.unit === "ml" ? "millilitres" : "grams"}</option>}
                      </select>
                    </Field>
                    <Field label={row.mode === "servings" ? food.serving_label ?? "Servings" : `Amount (${food.unit})`}>
                      <NumberInput value={row.amount} onChange={(v) => update(i, { amount: v })} />
                    </Field>
                  </div>
                  {!!row.part.grams && !canWeigh(food) && <p className="muted small">This food is only listed per serving, so the weight you typed is not used.</p>}
                  <p className="line">{values.kcal === null ? "–" : round(values.kcal)} kcal · P {grams(values.protein)} · C {grams(values.carbs)} · F {grams(values.fat)}</p>
                </>
              ) : (
                <>
                  <Field label="Calories (kcal)"><NumberInput value={row.kcal} onChange={(v) => update(i, { kcal: v })} /></Field>
                  <div className="grid three">
                    <Field label="Protein (g)"><NumberInput value={row.protein} onChange={(v) => update(i, { protein: v })} /></Field>
                    <Field label="Carbs (g)"><NumberInput value={row.carbs} onChange={(v) => update(i, { carbs: v })} /></Field>
                    <Field label="Fat (g)"><NumberInput value={row.fat} onChange={(v) => update(i, { fat: v })} /></Field>
                  </div>
                </>
              )}
            </div>
          );
        })}
        <Field label="Meal name (optional)"><input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></Field>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={!!busy || !rows.length || !rows.every(ready)} onClick={save}>
          {busy || `Add ${round(total)} kcal to diary`}
        </button>
        <button onClick={() => setRows(undefined)}>Change foods</button>
      </>
    );
  }

  return (
    <>
      {photo && <img className="full" src={photo} alt="Your meal" />}
      <PhotoButtons onFile={choose} />
      {photo && (
        <>
          <button disabled={looking} onClick={suggest}>{looking ? "Looking… the first time can take a few seconds" : "Suggest foods from photo"}</button>
          {guesses && (
            <>
              <p className="muted small">Looks like this dish. The rows below show what usually goes into it, so delete what you did not have. Tap another name if it is wrong.</p>
              <div className="chips dishes">
                {guesses.dishes.map((d) => (
                  <button key={d.dish} type="button" className={dish === d.dish ? "chip on" : "chip"} aria-pressed={dish === d.dish}
                    onClick={() => (dish === d.dish ? fill("", []) : fill(d.dish, d.parts))}>{d.dish}</button>
                ))}
              </div>
              <p className="muted small">Something missing? Tap to add it.</p>
              <div className="chips foods">
                {guesses.foods.map((g) => (
                  <button key={g.label} type="button" className={has(g.label) ? "chip on" : "chip"} aria-pressed={has(g.label)} onClick={() => toggle(g.label)}>{g.label}</button>
                ))}
              </div>
            </>
          )}
        </>
      )}
      <p className="muted small">The photo is saved with the meal. Suggesting foods sends a small copy to your server, which does not keep it.</p>
      <div className="lines">
        <div className="line-head" aria-hidden="true"><span>Food</span><span>Grams</span></div>
        {lines.map((line, i) => (
          <SwipeRow key={line.id} label={`Delete row ${i + 1}`} onDelete={() => remove((l) => l.id !== line.id)}>
            <input aria-label={`Food ${i + 1}`} value={line.name} autoFocus={line.id === added} placeholder="e.g. white rice"
              onChange={(e) => change(line.id, { name: e.target.value })} />
            <input aria-label={`Grams ${i + 1}`} type="number" inputMode="decimal" min="0" step="any" value={line.grams} placeholder="g"
              onChange={(e) => change(line.id, { grams: e.target.value })} />
          </SwipeRow>
        ))}
      </div>
      <button type="button" disabled={lines.length >= MAX_LINES} onClick={addLine}>+ Add row</button>
      <p className="muted small">Swipe a row right to delete it. Add the grams for each food; one with a set serving can be left empty.</p>
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={!!busy || !lines.some((l) => l.name.trim())} onClick={find}>{busy || "Find foods"}</button>
    </>
  );
}

const FIELD = { kcal: "kcal_100", protein: "protein_100", carbs: "carbs_100", fat: "fat_100", fibre: "fibre_100", sugar: "sugar_100", sodium_mg: "sodium_100" } as const;
const BLANK: Draft = { source: "label", unit: "g" };

/** Fill the food form the way the packet prints it: per 100 if it has that column, else per serving. */
function toDraft(label: Label) {
  const size = label.serving_size;
  const per: Basis = KEYS.some((k) => label.per_100[k] !== null) ? "100" : "serving";
  const draft: Draft = { ...BLANK, unit: label.unit, serving_g: size, serving_label: size ? "1 serving" : null, serving_kcal: label.per_serving.kcal };
  for (const key of KEYS) {
    const serving = label.per_serving[key];
    const scaled = serving !== null && size ? Math.round((serving / size) * 10000) / 100 : null;
    draft[FIELD[key]] = per === "serving" ? serving : label.per_100[key] ?? scaled;
  }
  draft.ingredients = label.ingredients; // saved with the food, not shown
  const doubt: string[] = [...label.check, ...label.unread].map((k) => FIELD[k]);
  if (!size) doubt.push("serving_g");
  return { draft, per, doubt };
}

export function ScanLabel({ onSaved }: { onSaved: (f: Food) => void }) {
  const [read, setRead] = useState<{ draft: Draft; per: Basis; doubt: string[] }>();
  const [photo, setPhoto] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [attempt, setAttempt] = useState(0);

  async function choose(file: File) {
    setError("");
    setRead(undefined);
    setAttempt((n) => n + 1);
    setBusy("Getting the label reader ready. The first time downloads about 20 MB.");
    try {
      setPhoto(await shrink(file, 1600, 0.85));
      const label = await readLabel(file, (done, of) => setBusy(`Reading the label… ${Math.round((done / of) * 100)}%`));
      if (label.unread.length === KEYS.length) setError("No nutrition values were found. Fill the frame with the nutrition table, hold the phone square to it and try again.");
      else setRead(toDraft(label));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  return (
    <>
      {photo && <img className="full" src={photo} alt="Nutrition label" />}
      {busy ? <p className="empty" role="status">{busy}</p> : (
        <>
          {!read && <p className="muted small">Fill the frame with the nutrition table, flat and in good light. The photo is read on your phone and is not uploaded.</p>}
          <PhotoButtons onFile={choose} />
        </>
      )}
      {error && <p className="error">{error}</p>}
      {error && !read && <button onClick={() => { setError(""); setRead({ draft: BLANK, per: "100", doubt: [] }); }}>Type it in instead</button>}
      {read && (
        <>
          <p className="note">Compare every number with the packet before saving. The reader makes mistakes. Highlighted boxes are the least certain or were not found.</p>
          <FoodForm key={attempt} initial={read.draft} per={read.per} doubt={read.doubt} onSaved={onSaved} />
        </>
      )}
    </>
  );
}
