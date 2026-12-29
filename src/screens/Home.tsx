import { useEffect, useState } from "react";
import { api, type Day, type Entry, type Item } from "../api";
import { isoDay, round, shiftDay } from "../util";
import { Icon, Ring, Sheet } from "../ui";
import EditMeal from "./EditMeal";

const MACROS = [
  { key: "protein", label: "Protein", color: "#e5533d", mark: "P" },
  { key: "carbs", label: "Carbs", color: "#f39c12", mark: "C" },
  { key: "fat", label: "Fat", color: "#9b59b6", mark: "F" },
] as const;

// Fibre is a target; sugar and sodium are upper limits.
const EXTRAS = [
  { key: "fibre", label: "Fibre", color: "#27ae60", unit: "g", target: () => 30, word: "of" },
  { key: "sugar", label: "Sugar", color: "#e84393", unit: "g", target: (kcal: number) => Math.round((kcal * 0.1) / 4), word: "limit" },
  { key: "sodium", label: "Sodium", color: "#2d8cff", unit: "mg", target: () => 2000, word: "limit" },
] as const;

type Key = "protein" | "carbs" | "fat" | "fibre" | "sugar" | "sodium";

const total = (items: Item[], key: Key) => items.reduce((sum, i) => sum + (i[key] ?? 0), 0);
const unknown = (items: Item[], key: Key) => items.filter((i) => i[key] === null).length;
const kcalOf = (items: Item[]) => items.reduce((sum, i) => sum + i.kcal, 0);

export default function Home({ day, setDay, version, changed }: {
  day: string; setDay: (d: string) => void; version: number; changed: () => void;
}) {
  const [data, setData] = useState<Day & { day: string }>();
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Entry>();
  const [editing, setEditing] = useState(false);
  const [page, setPage] = useState(0);
  const today = isoDay();

  useEffect(() => {
    let current = true;
    setError("");
    api<Day>("GET", `day?day=${day}&today=${today}`)
      .then((d) => current && setData({ ...d, day }))
      .catch((e) => current && setError(e.message));
    return () => { current = false; };
  }, [day, today, version]);

  const [y, m, d] = day.split("-").map(Number);
  const sunday = shiftDay(day, -new Date(y, m - 1, d).getDay());
  const week = Array.from({ length: 7 }, (_, i) => shiftDay(sunday, i));
  const entries = data?.day === day ? data.entries : [];
  const items = entries.flatMap((e) => e.items);
  const goals = data?.goals ?? { calories: 2200, protein: 150, carbs: 250, fat: 70 };
  const eaten = kcalOf(items);
  const left = goals.calories - Math.round(eaten);
  const fire = items.length > 0 && left >= 0;
  const gaps = items.filter((i) => i.protein === null || i.carbs === null || i.fat === null).length;

  async function remove(entry: Entry) {
    if (!confirm(`Delete "${entry.name}"?`)) return;
    try {
      await api("DELETE", `day?id=${entry.id}`);
      setOpen(undefined);
      changed();
    } catch (e) {
      alert((e as Error).message);
    }
  }

  return (
    <>
      <header className="top">
        <h1 className="logo">Macros</h1>
        <span className={data?.streak ? "streak" : "streak cold"} title="Days in a row within your calorie goal">
          <span role="img" aria-label={data?.streak ? "streak" : "no streak"}>🔥</span>{!!data?.streak && data.streak}
        </span>
      </header>

      <div className="week">
        <button className="plain" onClick={() => setDay(shiftDay(day, -7))} aria-label="Previous week"><Icon name="left" size={16} /></button>
        {week.map((w, i) => (
          <button key={w} disabled={w > today} className={`day${w === day ? " on" : ""}${data?.logged.includes(w) && !data.met.includes(w) ? " logged" : ""}`} onClick={() => setDay(w)}>
            <small>{"SMTWTFS"[i]}</small>
            <b>{Number(w.slice(8))}</b>
            {data?.met.includes(w) && <span className="fire" role="img" aria-label="within goal">🔥</span>}
          </button>
        ))}
        <button className="plain" disabled={shiftDay(sunday, 7) > today} aria-label="Next week"
          onClick={() => setDay(shiftDay(day, 7) > today ? today : shiftDay(day, 7))}><Icon name="right" size={16} /></button>
      </div>

      {error && <p className="error">{error}</p>}

      <section className="card calories">
        <div>
          <strong>{round(Math.abs(left))}</strong>
          <span>{left >= 0 ? "Calories left" : "Calories over"}</span>
          <small>{round(eaten)} of {round(goals.calories)} kcal</small>
        </div>
        <Ring value={eaten / goals.calories} color="#111">{fire && <span className="fire big" role="img" aria-label="within goal">🔥</span>}</Ring>
      </section>

      <div className="pages" onScroll={(e) => setPage(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))}>
        <div className="trio">
          {MACROS.map((macro) => {
            const got = total(items, macro.key);
            const rest = goals[macro.key] - got;
            return (
              <section className="card macro" key={macro.key}>
                <strong>{round(Math.abs(rest))}g</strong>
                <span>{macro.label} <em>{rest >= 0 ? "left" : "over"}</em></span>
                <Ring value={goals[macro.key] ? got / goals[macro.key] : 0} color={macro.color}><b>{macro.mark}</b></Ring>
              </section>
            );
          })}
        </div>
        <div className="trio">
          {EXTRAS.map((extra) => {
            const got = total(items, extra.key);
            const target = extra.target(goals.calories);
            const missing = unknown(items, extra.key);
            return (
              <section className="card macro" key={extra.key}>
                <strong>{round(got)}<i>{extra.unit}</i></strong>
                <span>{extra.label} <em>{extra.word} {round(target)}{extra.unit}</em></span>
                <Ring value={got / target} color={extra.color}><b>{extra.label[0]}</b></Ring>
                {missing > 0 && <small className="muted">{missing} unknown</small>}
              </section>
            );
          })}
        </div>
      </div>
      <div className="dots"><i className={page === 0 ? "on" : ""} /><i className={page === 1 ? "on" : ""} /></div>

      {gaps > 0 && <p className="note">{gaps} logged {gaps === 1 ? "food has" : "foods have"} no macro data in the source, so protein, carbs and fat are undercounted.</p>}

      <h2 className="section">Meals</h2>
      {entries.length === 0 && <p className="empty">{data?.day === day ? "Nothing logged. Tap + to add food." : "Loading…"}</p>}
      {entries.map((entry) => (
        <button className="card meal" key={entry.id} onClick={() => { setEditing(false); setOpen(entry); }}>
          {entry.photo ? <img src={entry.photo} alt="" /> : <span className="thumb">{entry.name[0]?.toUpperCase()}</span>}
          <span className="info">
            <b>{entry.name}</b>
            <span className="kcal"><Icon name="flame" filled size={16} /> {round(kcalOf(entry.items))}</span>
            <span className="macros">
              {MACROS.map((macro) => (
                <span key={macro.key}><i style={{ background: macro.color }} />
                  {unknown(entry.items, macro.key) === entry.items.length ? "–" : `${round(total(entry.items, macro.key))}g`}
                </span>
              ))}
            </span>
          </span>
        </button>
      ))}

      {open && editing && (
        <Sheet title="Edit meal" onClose={() => setOpen(undefined)} onBack={() => setEditing(false)}>
          <EditMeal entry={open} onSaved={() => { setOpen(undefined); changed(); }} />
        </Sheet>
      )}
      {open && !editing && (
        <Sheet title={open.name} onClose={() => setOpen(undefined)}>
          {open.photo && <img className="full" src={open.photo} alt="" />}
          <ul className="list">
            {open.items.map((item) => (
              <li key={item.id}>
                <span>
                  <b>{item.name}</b>
                  <small>
                    {item.servings ? `${item.servings} serving${item.servings === 1 ? "" : "s"}` : item.grams ? `${round(item.grams)} g` : ""}
                    {" · "}P {item.protein === null ? "–" : round(item.protein)} · C {item.carbs === null ? "–" : round(item.carbs)} · F {item.fat === null ? "–" : round(item.fat)}
                  </small>
                </span>
                <b>{round(item.kcal)} kcal</b>
              </li>
            ))}
          </ul>
          <button className="primary" onClick={() => setEditing(true)}><Icon name="pen" /> Edit meal</button>
          <button className="danger" onClick={() => remove(open)}><Icon name="trash" /> Delete meal</button>
        </Sheet>
      )}
    </>
  );
}
