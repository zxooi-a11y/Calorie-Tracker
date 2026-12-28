import { useEffect, useState } from "react";
import { api, type Food, type Recipe } from "../api";
import { round } from "../util";
import { Field, Icon, NumberInput, Sheet } from "../ui";
import { FoodForm, FoodSearch } from "./Foods";
import Amount from "./Amount";
import { ScanLabel, ScanMeal } from "./Scan";

type Step =
  | { name: "menu" }
  | { name: "meal" }
  | { name: "label" }
  | { name: "search" }
  | { name: "amount"; food: Food }
  | { name: "edit"; food: Food }
  | { name: "recipes" }
  | { name: "manual" };

const TITLES = { menu: "Add food", meal: "Scan a meal", label: "Scan a label", search: "Search foods", amount: "How much?", edit: "Edit food", recipes: "Recipes", manual: "Enter manually" };

export default function Add({ day, onClose, onSaved }: { day: string; onClose: () => void; onSaved: () => void }) {
  const [step, setStep] = useState<Step>({ name: "menu" });
  const back = step.name === "menu" ? undefined
    : () => setStep(step.name === "amount" ? { name: "search" } : step.name === "edit" ? { name: "amount", food: step.food } : { name: "menu" });

  return (
    <Sheet title={TITLES[step.name]} onClose={onClose} onBack={back}>
      {step.name === "menu" && (
        <div className="menu">
          <button onClick={() => setStep({ name: "meal" })}><Icon name="camera" size={28} />Scan a meal</button>
          <button onClick={() => setStep({ name: "label" })}><Icon name="label" size={28} />Scan a label</button>
          <button onClick={() => setStep({ name: "search" })}><Icon name="search" size={28} />Search foods</button>
          <button onClick={() => setStep({ name: "recipes" })}><Icon name="book" size={28} />Recipes</button>
          <button onClick={() => setStep({ name: "manual" })}><Icon name="pen" size={28} />Enter manually</button>
        </div>
      )}
      {step.name === "meal" && <ScanMeal day={day} onSaved={onSaved} />}
      {step.name === "label" && <ScanLabel onSaved={(food) => setStep({ name: "amount", food })} />}
      {step.name === "search" && <FoodSearch onPick={(food) => setStep({ name: "amount", food })} />}
      {step.name === "amount" && <Amount food={step.food} day={day} onSaved={onSaved} onEdit={() => setStep({ name: "edit", food: step.food })} />}
      {step.name === "edit" && <FoodForm initial={{ ...step.food }} onSaved={(food) => setStep({ name: "amount", food })} />}
      {step.name === "recipes" && <LogRecipe day={day} onSaved={onSaved} />}
      {step.name === "manual" && <Manual day={day} onSaved={onSaved} />}
    </Sheet>
  );
}

function LogRecipe({ day, onSaved }: { day: string; onSaved: () => void }) {
  const [recipes, setRecipes] = useState<Recipe[]>();
  const [servings, setServings] = useState("1");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<Recipe[]>("GET", "recipes").then(setRecipes).catch((e) => setError(e.message)); }, []);

  async function log(recipe: Recipe) {
    setBusy(true);
    setError("");
    try {
      await api("POST", "day", { day, recipeId: recipe.id, servings });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <Field label="Servings eaten"><NumberInput value={servings} onChange={setServings} /></Field>
      {error && <p className="error">{error}</p>}
      {recipes && !recipes.length && <p className="empty">No recipes yet. Create one under Profile.</p>}
      <ul className="list">
        {recipes?.map((r) => (
          <li key={r.id}>
            <button disabled={busy} onClick={() => log(r)}>
              <span><b>{r.name}</b><small>{round(r.items.reduce((s, i) => s + (i.kcal_100 * i.grams) / 100, 0) / r.servings)} kcal per serving</small></span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

function Manual({ day, onSaved }: { day: string; onSaved: () => void }) {
  const [food, setFood] = useState({ name: "", kcal: "", protein: "", carbs: "", fat: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof food) => (value: string) => setFood((f) => ({ ...f, [key]: value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("POST", "day", { day, items: [food] });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save}>
      <Field label="Name"><input value={food.name} required onChange={(e) => set("name")(e.target.value)} /></Field>
      <Field label="Calories (kcal)"><NumberInput value={food.kcal} onChange={set("kcal")} /></Field>
      <div className="grid three">
        <Field label="Protein (g)"><NumberInput value={food.protein} onChange={set("protein")} /></Field>
        <Field label="Carbs (g)"><NumberInput value={food.carbs} onChange={set("carbs")} /></Field>
        <Field label="Fat (g)"><NumberInput value={food.fat} onChange={set("fat")} /></Field>
      </div>
      {error && <p className="error">{error}</p>}
      <button className="primary" disabled={busy || food.kcal === ""}>Add to diary</button>
    </form>
  );
}
