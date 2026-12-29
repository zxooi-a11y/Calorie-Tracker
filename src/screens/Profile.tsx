import { useEffect, useState } from "react";
import { api, setToken, type Food, type Goals, type Recipe, type User } from "../api";
import { ACTIVITY, calculate, DEFAULT_PROFILE, GOALS, PRESETS, type Profile as ProfileData } from "../calc";
import { isoDay, round } from "../util";
import { Field, Icon, NumberInput, Sheet } from "../ui";
import { People, Security } from "./Account";
import { FoodForm, FoodSearch } from "./Foods";

type Open = "" | "goals" | "calculator" | "foods" | "recipes" | "security" | "people";

export default function Profile({ user, changed }: { user: User; changed: () => void }) {
  const [open, setOpen] = useState<Open>("");
  const [saved, setSaved] = useState<{ goals: Goals; profile: ProfileData | null }>();
  const [error, setError] = useState("");

  const load = () => api("GET", "profile").then(setSaved).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const done = () => { setOpen(""); load(); changed(); };

  async function exportData() {
    try {
      const data = await api("GET", "profile?export=1");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
      link.download = `macros-${isoDay()}.json`;
      link.click();
      URL.revokeObjectURL(link.href);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function signOut() {
    await api("DELETE", "auth").catch(() => {});
    setToken(null);
    location.reload();
  }

  const g = saved?.goals;
  return (
    <>
      <header className="top"><h1>Profile</h1><span className="muted">{user.username}</span></header>
      {error && <p className="error">{error}</p>}
      {g && (
        <section className="card summary">
          <h3>Daily goals</h3>
          <p>{round(g.calories)} kcal · P {g.protein} g · C {g.carbs} g · F {g.fat} g</p>
        </section>
      )}
      <div className="card rows">
        <button onClick={() => setOpen("calculator")}>Calorie &amp; macro calculator<Icon name="right" size={18} /></button>
        <button onClick={() => setOpen("goals")}>Edit daily goals<Icon name="right" size={18} /></button>
        <button onClick={() => setOpen("foods")}>My foods<Icon name="right" size={18} /></button>
        <button onClick={() => setOpen("recipes")}>Recipes<Icon name="right" size={18} /></button>
        <button onClick={exportData}>Export my data<Icon name="right" size={18} /></button>
        {user.is_owner && <button onClick={() => setOpen("people")}>People<Icon name="right" size={18} /></button>}
        <button onClick={() => setOpen("security")}>Sign-in &amp; security<Icon name="right" size={18} /></button>
        <button onClick={signOut}>Sign out<Icon name="right" size={18} /></button>
      </div>
      <p className="muted small">Food data: Bank Kalori Makanan dan Minuman, Ministry of Health Malaysia; Open-Food-Calories (MIT); McCance and Widdowson’s Composition of Foods Integrated Dataset 2021, containing public sector information licensed under the Open Government Licence v3.0.</p>

      {open === "goals" && g && <GoalSheet goals={g} onClose={() => setOpen("")} onSaved={done} />}
      {open === "calculator" && saved && <Calculator profile={saved.profile} onClose={() => setOpen("")} onSaved={done} />}
      {open === "foods" && <MyFoods onClose={() => { setOpen(""); changed(); }} />}
      {open === "recipes" && <Recipes onClose={() => setOpen("")} />}
      {open === "security" && <Security username={user.username} onClose={() => setOpen("")} />}
      {open === "people" && <People onClose={() => setOpen("")} />}
    </>
  );
}

function GoalSheet({ goals, onClose, onSaved }: { goals: Goals; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<Record<keyof Goals, string>>({
    calories: String(goals.calories), protein: String(goals.protein), carbs: String(goals.carbs), fat: String(goals.fat),
  });
  const [error, setError] = useState("");
  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api("PUT", "profile", { goals: form });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <Sheet title="Daily goals" onClose={onClose}>
      <form onSubmit={save}>
        {(["calories", "protein", "carbs", "fat"] as const).map((key) => (
          <Field key={key} label={key === "calories" ? "Calories (kcal)" : `${key[0].toUpperCase()}${key.slice(1)} (g)`}>
            <NumberInput value={form[key]} onChange={(v) => setForm((f) => ({ ...f, [key]: v }))} />
          </Field>
        ))}
        {error && <p className="error">{error}</p>}
        <button className="primary">Save goals</button>
      </form>
    </Sheet>
  );
}

function Calculator({ profile, onClose, onSaved }: { profile: ProfileData | null; onClose: () => void; onSaved: () => void }) {
  const [p, setP] = useState<ProfileData>({ ...DEFAULT_PROFILE, ...profile });
  const [error, setError] = useState("");
  const set = <K extends keyof ProfileData>(key: K, value: ProfileData[K]) => setP((old) => ({ ...old, [key]: value }));
  const number = (key: "age" | "cm" | "kg" | "feet" | "inches" | "lb" | "bodyFat") => (
    <NumberInput value={p[key]} onChange={(v) => set(key, v === "" ? "" : Number(v))} />
  );
  const customTotal = p.custom.reduce((a, b) => a + b, 0);
  const result = calculate(p);
  const valid = result && (p.preset !== "custom" || Math.abs(customTotal - 100) < 0.5);

  async function use() {
    try {
      await api("PUT", "profile", { profile: p, goals: result });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Sheet title="Calculator" onClose={onClose}>
      <div className="segmented">
        <button className={p.units === "metric" ? "on" : ""} onClick={() => set("units", "metric")}>Metric</button>
        <button className={p.units === "us" ? "on" : ""} onClick={() => set("units", "us")}>US</button>
      </div>
      <div className="grid">
        <Field label="Sex">
          <select value={p.sex} onChange={(e) => set("sex", e.target.value as "male" | "female")}>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>
        </Field>
        <Field label="Age (18–80)">{number("age")}</Field>
        {p.units === "metric" ? (
          <>
            <Field label="Height (cm)">{number("cm")}</Field>
            <Field label="Weight (kg)">{number("kg")}</Field>
          </>
        ) : (
          <>
            <Field label="Height (feet)">{number("feet")}</Field>
            <Field label="Height (inches)">{number("inches")}</Field>
            <Field label="Weight (lb)">{number("lb")}</Field>
          </>
        )}
      </div>
      <Field label="Activity">
        <select value={p.activity} onChange={(e) => set("activity", Number(e.target.value))}>
          {ACTIVITY.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      </Field>
      <Field label="Goal">
        <select value={p.goal} onChange={(e) => set("goal", Number(e.target.value))}>
          {GOALS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
        </select>
      </Field>
      <div className="grid">
        <Field label="Formula">
          <select value={p.formula} onChange={(e) => set("formula", e.target.value as "mifflin" | "katch")}>
            <option value="mifflin">Mifflin-St Jeor</option>
            <option value="katch">Katch-McArdle</option>
          </select>
        </Field>
        {p.formula === "katch" && <Field label="Body fat %">{number("bodyFat")}</Field>}
      </div>
      <Field label="Diet">
        <select value={p.preset} onChange={(e) => set("preset", e.target.value)}>
          {Object.entries(PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          <option value="custom">Create your own</option>
        </select>
      </Field>
      {p.preset === "custom" && (
        <>
          <div className="grid three">
            {["Protein %", "Carbs %", "Fat %"].map((label, i) => (
              <Field key={label} label={label}>
                <NumberInput value={p.custom[i]} onChange={(v) => set("custom", p.custom.map((x, j) => (j === i ? Number(v) : x)) as ProfileData["custom"])} />
              </Field>
            ))}
          </div>
          {Math.abs(customTotal - 100) >= 0.5 && <p className="error">These add up to {customTotal}%, not 100%.</p>}
        </>
      )}
      {result ? (
        <div className="card result">
          <div className="preview">
            <span><b>{round(result.calories)}</b>kcal a day</span>
            <span><b>{result.protein} g</b>protein</span>
            <span><b>{result.carbs} g</b>carbs</span>
            <span><b>{result.fat} g</b>fat</span>
          </div>
          <p className="muted small">Resting energy {round(result.bmr)} kcal · daily burn {round(result.burn)} kcal. Estimates only, not medical advice.</p>
          {result.warnings.map((w) => <p className="note" key={w}>{w}</p>)}
        </div>
      ) : <p className="muted">Fill in your details to see your numbers.</p>}
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={!valid} onClick={use}>Use as my goals</button>
    </Sheet>
  );
}

function MyFoods({ onClose }: { onClose: () => void }) {
  const [editing, setEditing] = useState<Food | "new">();
  return (
    <Sheet title={editing === "new" ? "New food" : editing ? "Edit food" : "My foods"} onClose={onClose} onBack={editing ? () => setEditing(undefined) : undefined}>
      {editing ? (
        <FoodForm initial={editing === "new" ? undefined : { ...editing }} onSaved={() => setEditing(undefined)} onDeleted={() => setEditing(undefined)} />
      ) : (
        <>
          <button className="primary" onClick={() => setEditing("new")}><Icon name="plus" /> New food</button>
          <p className="muted small">Foods you create, scan or edit. Only you see them. Edit any other food from search to fill its gaps.</p>
          <FoodSearch mineOnly onPick={setEditing} />
        </>
      )}
    </Sheet>
  );
}

interface Draft { id?: number; name: string; servings: string; items: { food_id: number; name: string; grams: string; kcal_100: number }[] }

function Recipes({ onClose }: { onClose: () => void }) {
  const [recipes, setRecipes] = useState<Recipe[]>();
  const [draft, setDraft] = useState<Draft>();
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");

  const load = () => api<Recipe[]>("GET", "recipes").then(setRecipes).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const edit = (r?: Recipe) => {
    setError("");
    setDraft(r
      ? { id: r.id, name: r.name, servings: String(r.servings), items: r.items.map((i) => ({ ...i, grams: String(i.grams) })) }
      : { name: "", servings: "1", items: [] });
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api("POST", "recipes", draft);
      setDraft(undefined);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove() {
    if (!confirm("Delete this recipe?")) return;
    try {
      await api("DELETE", `recipes?id=${draft!.id}`);
      setDraft(undefined);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function add(food: Food) {
    if (food.kcal_100 === null) return setError(`${food.name} has no calories per 100 g, so it cannot be used.`);
    setError("");
    setDraft((d) => d && { ...d, items: [...d.items, { food_id: food.id, name: food.name, grams: String(food.serving_g ?? 100), kcal_100: food.kcal_100! }] });
    setPicking(false);
  }

  const kcal = draft?.items.reduce((s, i) => s + (i.kcal_100 * (Number(i.grams) || 0)) / 100, 0) ?? 0;

  return (
    <Sheet title={picking ? "Add ingredient" : draft ? "Recipe" : "Recipes"} onClose={onClose}
      onBack={picking ? () => setPicking(false) : draft ? () => setDraft(undefined) : undefined}>
      {error && <p className="error">{error}</p>}
      {picking ? <FoodSearch onPick={add} /> : draft ? (
        <form onSubmit={save}>
          <Field label="Name"><input value={draft.name} required onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
          <Field label="Makes how many servings?"><NumberInput value={draft.servings} onChange={(v) => setDraft({ ...draft, servings: v })} /></Field>
          <ul className="list">
            {draft.items.map((item, i) => (
              <li key={i}>
                <span><b>{item.name}</b></span>
                <input className="grams" type="number" inputMode="decimal" min="0" step="any" value={item.grams} aria-label={`Grams of ${item.name}`}
                  onChange={(e) => setDraft({ ...draft, items: draft.items.map((x, j) => (j === i ? { ...x, grams: e.target.value } : x)) })} />
                <small>g</small>
                <button type="button" className="plain" aria-label={`Remove ${item.name}`} onClick={() => setDraft({ ...draft, items: draft.items.filter((_, j) => j !== i) })}><Icon name="trash" size={18} /></button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setPicking(true)}><Icon name="plus" /> Add ingredient</button>
          {kcal > 0 && <p className="line">{round(kcal)} kcal in total · {round(kcal / (Number(draft.servings) || 1))} kcal per serving</p>}
          <button className="primary" disabled={!draft.items.length}>Save recipe</button>
          {draft.id && <button type="button" className="danger" onClick={remove}>Delete recipe</button>}
        </form>
      ) : (
        <>
          <button className="primary" onClick={() => edit()}><Icon name="plus" /> New recipe</button>
          {recipes && !recipes.length && <p className="empty">No recipes yet.</p>}
          <ul className="list">
            {recipes?.map((r) => (
              <li key={r.id}><button onClick={() => edit(r)}><span><b>{r.name}</b><small>{r.items.length} ingredients · {r.servings} servings</small></span></button></li>
            ))}
          </ul>
        </>
      )}
    </Sheet>
  );
}
