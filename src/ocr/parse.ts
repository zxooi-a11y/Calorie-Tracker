// Turns the words read off a photo into label values. Readers slip in predictable ways ("g" read as "9",
// a lost decimal point), so each number is kept with its likely readings and the two printed columns are
// used to choose between them: per serving must equal per 100 g × serving size. What cannot be confirmed
// that way is left for the person to check.

/** `angle` is the direction of the printed line the word came from, given only when the line is long enough to tell. */
export interface Word { text: string; x0: number; y0: number; x1: number; y1: number; angle?: number }
export const KEYS = ["kcal", "protein", "carbs", "fat", "fibre", "sugar", "sodium_mg"] as const;
export type Key = (typeof KEYS)[number];
export type Values = Record<Key, number | null>;
export const NAMES: Record<Key, string> = { kcal: "calories", protein: "protein", carbs: "carbs", fat: "fat", fibre: "fibre", sugar: "sugar", sodium_mg: "sodium" };

export interface Label {
  unit: "g" | "ml";
  serving_size: number | null;
  per_serving: Values;
  per_100: Values;
  confirmed: Key[]; // both columns agree with the serving size
  unread: Key[]; // not found on the label
  check: Key[]; // found, but not confirmed and the columns disagree
  ingredients: string | null; // the printed list, if it was in the photo
}

// Row names in English and Malay, loose enough for a misread letter. `not` rules out sub-rows.
const ROWS: Record<Key, { is: RegExp; not?: RegExp }> = {
  kcal: { is: /energy|enerey|tenaga|calor|kalor/, not: /from fat|daripada lemak/ },
  protein: { is: /pr?[o0]t[ea][il1]n/ },
  carbs: { is: /car?bo|karbo|carton|hydrat|hidrat|ytrate/ },
  fat: { is: /fat(?!ty)|lemak/, not: /satur|tepu|trans|mono|pol[yit]|calor|kalor|asid|acid/ },
  fibre: { is: /fib(re|er)|serat|serot/ },
  sugar: { is: /suga[rt]|\bgula\b/, not: /added|tambah|alcohol|alkohol/ },
  sodium_mg: { is: /sod[il1]um|natrium|notrium/ },
};
const anyRow = (text: string) => KEYS.some((k) => ROWS[k].is.test(text));

interface Placed extends Word { x: number; y: number; h: number }
interface Guess { value: number; cost: number } // higher cost = bigger assumption about what was misread
interface Amount { x: number; unit: string; guesses: Guess[] }

const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;

/** A guess at how the printed rows run: `bend` for a curved packet, `fan` for one seen at an angle. */
interface Shape { bend: number; fan: boolean }

// The likeliest first, so it wins a tie.
const SHAPES: Shape[] = [0, -0.1, 0.1, -0.2, 0.2, -0.3, 0.3].flatMap((bend) => [{ bend, fan: true }, { bend, fan: false }]);

/** Where each word would sit if the rows were level, assuming the rows run as `shape` says. */
function level(words: Word[], height: number, shape: Shape) {
  const centre = (w: Word) => ({ x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2 });
  const width = Math.max(1, ...words.map((w) => w.x1));
  const known = words.filter((w) => w.angle !== undefined).map((w) => ({ ...centre(w), slope: Math.tan(w.angle!) }));
  // Slope gained from one side of the photo to the other, and from the top of the page downwards.
  const c = shape.bend / (2 * width);
  const changes: number[] = [];
  for (const p of known) for (const q of known) if (q.y - p.y > width * 0.1) changes.push((q.slope - p.slope) / (q.y - p.y));
  const b = shape.fan && known.length >= 4 ? Math.max(-0.3 / width, Math.min(0.3 / width, median(changes))) : 0;
  const flat = (w: Word, a: number) => {
    const { x, y } = centre(w);
    return (y - a * x - c * (x - width / 2) ** 2) / (1 + b * x);
  };

  /** How neatly the words fall into rows. */
  const sharpness = (a: number) => {
    const bins = new Map<number, number>();
    for (const w of words) {
      const at = flat(w, a) / (height * 0.4);
      // Shared between the two nearest bins, so the result does not depend on where bins start.
      const low = Math.floor(at);
      bins.set(low, (bins.get(low) ?? 0) + 1 - (at - low));
      bins.set(low + 1, (bins.get(low + 1) ?? 0) + at - low);
    }
    let sum = 0;
    for (const n of bins.values()) sum += n * n;
    return sum;
  };
  // Stay close to the slope the lines themselves show: in an evenly spaced table, a slope that is off by
  // exactly one row looks just as neat and pairs every name with its neighbour's numbers.
  const guess = known.length >= 4 ? median(known.map((p) => p.slope - b * p.y - 2 * c * (p.x - width / 2))) : 0;
  const reach = known.length >= 4 ? 8 : 50;
  let best = guess;
  for (let step = -reach; step <= reach; step++) if (sharpness(guess + step * 0.004) > sharpness(best)) best = guess + step * 0.004;
  return (w: Word) => flat(w, best);
}

/** Level the photo, then group words that sit on the same printed row. */
function rows(all: Word[], shape: Shape) {
  const words = all.filter((w) => w.text.trim());
  const size = median(words.map((w) => w.y1 - w.y0)) || 20;
  const flat = level(words, size, shape);
  const placed: Placed[] = words.map((w) => ({ ...w, x: (w.x0 + w.x1) / 2, y: flat(w), h: w.y1 - w.y0 }));
  const height = median(placed.map((w) => w.h)) || 20;
  const found: Placed[][] = [];
  for (const word of placed.sort((a, b) => a.y - b.y)) {
    const row = found[found.length - 1];
    if (row && word.y - row.reduce((s, w) => s + w.y, 0) / row.length < height * 0.6) row.push(word);
    else found.push([word]);
  }
  for (const row of found) row.sort((a, b) => a.x - b.x);
  return { rows: found, height };
}

const tidy = (text: string) =>
  text
    .toLowerCase()
    .replace(/(\d)\s*¢/g, "$1g")
    .replace(/k\s?[ce]a([l1i|]|(?![a-z]))/g, "kcal")
    .replace(/(\d)\s*[,·]\s*(\d{1,2})(?!\d)/g, "$1.$2")
    .replace(/(\d),(\d{3})/g, "$1$2")
    .replace(/(^|[^a-z])o(?=[.]\d|m?g\b)/g, "$10")
    .replace(/(\d)o/g, "$10");

/** The ways a printed number could have been meant. */
function guesses(digits: string, unit: string, decimals: boolean): Guess[] {
  const list: Guess[] = [{ value: Number(digits), cost: 0 }];
  const whole = !digits.includes(".");
  // A lost decimal point. Near certain when the rest of the label prints decimals.
  if (whole && digits.length >= 2) list.push({ value: Number(digits) / 10, cost: decimals && digits !== "100" ? -0.5 : 2 });
  if (!unit && digits.length >= 2 && digits.endsWith("9")) {
    const cut = digits.slice(0, -1); // the "g" was read as "9"
    list.push({ value: Number(cut), cost: digits.includes(".") || cut === "0" ? -1 : 1 });
    if (!cut.includes(".") && cut.length >= 2) list.push({ value: Number(cut) / 10, cost: 1.5 });
  }
  // "7.9g" read as "7.98": labels rarely print a second decimal without a unit after it.
  if (!unit && /\.\d8$/.test(digits)) list.push({ value: Number(digits.slice(0, -1)), cost: -1 });
  return list;
}

/** Every number on a row, with its unit and position. Percentages and µg are not nutrients we keep. */
function amounts(row: Placed[], after = 0, decimals = false) {
  const list: Amount[] = [];
  row.forEach((word, i) => {
    if (word.x <= after) return;
    const text = tidy(word.text);
    for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(kcal|kj|mcg|µg|ug|mg|ml|g|%)?/g)) {
      let unit = m[2] ?? "";
      const last = m.index! + m[0].length >= text.length;
      if (!unit && last) unit = tidy(row[i + 1]?.text ?? "").match(/^\W*(kcal|kj|mg|g|ml|%)\W*$/)?.[1] ?? "";
      if (/%|mcg|µg|ug/.test(unit)) continue;
      list.push({ x: word.x, unit, guesses: guesses(m[1], unit, decimals && unit !== "kcal" && unit !== "kj" && unit !== "mg") });
    }
  });
  return list;
}

const rowText = (row: Placed[]) => tidy(row.map((w) => w.text).join(" "));

function servingSize(texts: string[]): { size: number | null; unit: "g" | "ml" } {
  const patterns = [
    /(?:s[ae]rv[il1]ng\s*s[il1]ze|saiz\s*(?:hidangan|sajian))\D{0,30}?(\d{1,4}(?:\.\d)?)\s*(ml|g|9|\))/,
    /(?:per\s*serving|serving|hidangan|sajian)\s*\(?\s*(\d{1,4}(?:\.\d)?)\s*(ml|g|9|\))/,
    /(?:pieces?|pcs|keping|biscuits?|biskut|slices?|sachets?|paket|pek|cup|tbsp)\s*\(\s*(\d{1,4}(?:\.\d)?)\s*(ml|g|9)/,
    /(?:s[ae]rv[il1]ng\s*s[il1]ze|saiz\s*(?:hidangan|sajian))\D{0,30}?(\d{1,4})()/,
  ];
  for (const pattern of patterns) {
    for (const text of texts) {
      const m = text.match(pattern);
      const size = m ? Number(m[1]) : 0;
      if (size >= 5 && size <= 2000) return { size, unit: m![2] === "ml" || /\d\s*ml/.test(text) ? "ml" : "g" };
    }
  }
  return { size: null, unit: "g" };
}

const tolerance = (key: Key, value: number) => Math.max(key === "kcal" ? 6 : key === "sodium_mg" ? 8 : 0.3, value * 0.07);
const limit = (key: Key, grams: number) => (key === "kcal" ? grams * 9.2 : key === "sodium_mg" ? grams * 400 : grams * 1.05);

/** Cheapest pair of readings where per serving matches per 100 × size. */
function agree(key: Key, serving: Amount, hundred: Amount, size: number) {
  let best: { s: number; h: number; cost: number } | undefined;
  for (const s of serving.guesses) {
    for (const h of hundred.guesses) {
      if (s.value > limit(key, size) || h.value > limit(key, 100)) continue;
      const cost = s.cost + h.cost;
      if (Math.abs(s.value - (h.value * size) / 100) <= tolerance(key, s.value) && (!best || cost < best.cost)) best = { s: s.value, h: h.value, cost };
    }
  }
  return best;
}

/** Most likely single reading: the plain one, unless it is impossible. */
function single(key: Key, amount: Amount, grams: number) {
  const ok = amount.guesses.filter((g) => g.value <= limit(key, grams)).sort((a, b) => a.cost - b.cost);
  return ok[0]?.value ?? null;
}

/**
 * How believable a layout is. Pairing a name with the next row's numbers still leaves the two columns
 * agreeing, but it rarely leaves the calories matching the protein, carbs and fat.
 */
function plausibility(label: Omit<Label, "ingredients">) {
  let points = 0;
  for (const values of [label.per_serving, label.per_100]) {
    points += KEYS.filter((k) => values[k] !== null).length;
    const { kcal, protein, carbs, fat } = values;
    if (kcal === null || protein === null || carbs === null || fat === null) continue;
    const expected = 4 * protein + 4 * carbs + 9 * fat;
    if (Math.abs(kcal - expected) <= Math.max(12, expected * 0.18)) points += 10;
  }
  return points + label.confirmed.length * 3;
}

export function parseLabel(words: Word[]): Label {
  let best: { label: Omit<Label, "ingredients">; table: ReturnType<typeof rows> } | undefined;
  for (const shape of SHAPES) {
    const table = rows(words, shape);
    const label = parseRows(table);
    if (!best || plausibility(label) > plausibility(best.label)) best = { label, table };
  }
  return { ...best!.label, ingredients: ingredientList(best!.table) };
}

const HEADING = /ingred[il1]ents?|ramuan/i;
// What tends to be printed after the list.
const AFTER = /nutrition|pemakanan|servings?\b|hidangan|energy|tenaga|manufactured|dikilangkan|distributed|diedarkan|best before|expiry|tarikh|net\s*w|berat bersih|storage|store in|simpan/i;

/** The printed ingredients, from their heading to the next gap or unrelated block. Kept as read. */
function ingredientList({ rows: table, height }: ReturnType<typeof rows>): string | null {
  const heads = table.flatMap((row, r) => row.flatMap((w, i) => (HEADING.test(w.text) ? [{ r, i, first: i === 0, colon: /:/.test(w.text + (row[i + 1]?.text ?? "")) }] : [])));
  // A heading has a colon or starts its line, unlike "no artificial ingredients".
  const head = heads.find((h) => h.colon) ?? heads.find((h) => h.first);
  if (!head) return null;
  // The list starts at the first heading word of the line, as in "Ingredients / Ramuan:".
  const from = table[head.r].findIndex((w) => HEADING.test(w.text));
  const start = table[head.r][from];
  const left = start.x0 - height * 3;
  const lines = [table[head.r].slice(from).map((w) => w.text).join(" ")];
  let last = start.y;
  for (const row of table.slice(head.r + 1)) {
    const near = row.filter((w) => w.x0 >= left);
    if (!near.length) continue;
    const text = near.map((w) => w.text).join(" ");
    if (near[0].y - last > height * 2.5 || AFTER.test(text)) break;
    lines.push(text);
    last = near[0].y;
  }
  const list = lines.join(" ").replace(/^(?:[\s:/|.,()-]*(?:ingred[il1]ents?|ramuan))+[\s:/|.,)-]*/i, "").trim();
  return list.length > 3 ? list.slice(0, 2000) : null;
}

function parseRows({ rows: table, height }: ReturnType<typeof rows>): Omit<Label, "ingredients"> {
  const texts = table.map(rowText);
  let { size, unit } = servingSize(texts);

  // Column headings, above the first nutrient row.
  let hundredX: number | null = null;
  let servingX: number | null = null;
  const first = texts.findIndex((t) => ROWS.kcal.is.test(t) || ROWS.protein.is.test(t));
  table.slice(0, first < 0 ? table.length : first).forEach((row, i) => {
    if (/size|saiz|pack|bungkus/.test(texts[i])) return;
    for (const w of row) {
      const t = tidy(w.text);
      if (/(^|per|\(|\/)100\s*(g|ml|9)?\)?$/.test(t) || /^100(g|ml)/.test(t)) {
        hundredX = w.x;
        if (t.includes("ml")) unit = "ml";
      } else if (/serving|hidangan|sajian/.test(t)) servingX = w.x;
    }
  });

  const all = texts.join(" ");
  const withPoint = all.match(/\d\.\d/g)?.length ?? 0;
  const whole = all.match(/(^|[^.\d])[1-9]\d?\s*g\b/g)?.length ?? 0;
  // Three-digit gram figures other than 100 g or the serving size show that points are being lost.
  const lost = [...all.matchAll(/(?:^|[^.\d])(\d{3})\s*g\b/g)].some((m) => +m[1] !== 100 && +m[1] !== size);
  const decimals = lost || (withPoint >= 4 && withPoint >= whole * 2);

  // The numbers belonging to each nutrient.
  const found = new Map<Key, Amount[]>();
  for (const key of KEYS) {
    const { is, not } = ROWS[key];
    const at = texts.findIndex((t) => is.test(t) && !not?.test(t));
    if (at < 0) continue;
    const name = table[at].find((w) => is.test(tidy(w.text)))?.x ?? 0;
    // Values are sometimes a little above or below the row name (wrapped names, curved packs).
    for (const i of [at, at + 1, at - 1]) {
      const row = table[i];
      // A neighbour may only lend numbers if it has no row name of its own.
      const named = /[a-z]{4,}/.test((texts[i] ?? "").replace(/kcal/g, ""));
      if (!row || (i !== at && (named || anyRow(texts[i]) || Math.abs(row[0].y - table[at][0].y) > height * 2))) continue;
      let list = amounts(row, i === at ? name : 0, decimals && key !== "kcal" && key !== "sodium_mg");
      if (key === "kcal") {
        const kcal = list.filter((a) => a.unit === "kcal");
        if (kcal.length) list = kcal;
        else if (list.some((a) => a.unit === "kj"))
          list = list.filter((a) => a.unit === "kj").map((a) => ({ ...a, unit: "kcal", guesses: [{ value: Math.round(a.guesses[0].value / 4.184), cost: 0 }] }));
        else list = list.filter((a) => !a.unit);
      } else {
        list = list.filter((a) => a.unit !== "kcal" && a.unit !== "kj" && a.unit !== "ml");
        if (key === "sodium_mg") list = list.map((a) => (a.unit === "g" ? { ...a, guesses: a.guesses.map((g) => ({ ...g, value: g.value * 1000 })) } : a));
      }
      if (list.length) {
        found.set(key, list.slice(-2));
        break;
      }
    }
  }

  // Serving size not read: if several rows share one ratio between their columns, that is the size.
  const pairs = [...found].filter(([, list]) => list.length === 2);
  if (size === null) {
    const ratios = pairs
      .map(([, [a, b]]) => [a.guesses[0].value, b.guesses[0].value])
      .filter(([a, b]) => a > 1 && b > 1)
      .map(([a, b]) => ((servingX !== null && hundredX !== null && hundredX < servingX ? b / a : a / b) * 100));
    const close = ratios.map((r) => ratios.filter((q) => Math.abs(q - r) <= r * 0.04));
    const cluster = close.sort((a, b) => b.length - a.length)[0];
    if (cluster && cluster.length >= 3) size = Math.round(median(cluster));
  }

  // Which column is which: whichever order lets more rows agree, else the headings.
  const headingSaysHundredFirst = hundredX !== null && servingX !== null && hundredX < servingX;
  let hundredFirst = headingSaysHundredFirst;
  if (size !== null && size !== 100) {
    const count = (flip: boolean) => pairs.filter(([key, [a, b]]) => agree(key, flip ? b : a, flip ? a : b, size!)).length;
    const [normal, flipped] = [count(false), count(true)];
    if (normal !== flipped) hundredFirst = flipped > normal;
  }

  const empty = () => Object.fromEntries(KEYS.map((k) => [k, null])) as Values;
  const per_serving = empty();
  const per_100 = empty();
  const confirmed: Key[] = [];
  const check: Key[] = [];
  for (const [key, list] of found) {
    if (list.length === 2) {
      const serving = hundredFirst ? list[1] : list[0];
      const hundred = hundredFirst ? list[0] : list[1];
      const match = size ? agree(key, serving, hundred, size) : undefined;
      if (match) {
        per_serving[key] = match.s;
        per_100[key] = match.h;
        if (size !== 100) confirmed.push(key);
      } else {
        per_serving[key] = single(key, serving, size ?? 1000);
        per_100[key] = single(key, hundred, 100);
        if (size) check.push(key);
      }
    } else {
      const [only] = list;
      const isHundred = hundredX !== null && (servingX === null || Math.abs(only.x - hundredX) < Math.abs(only.x - servingX));
      if (isHundred) per_100[key] = single(key, only, 100);
      else per_serving[key] = single(key, only, size ?? 1000);
    }
  }
  const unread = KEYS.filter((k) => per_serving[k] === null && per_100[k] === null);
  for (const key of KEYS) if (!unread.includes(key) && !confirmed.includes(key) && !check.includes(key)) check.push(key);
  return sanity({ unit, serving_size: size, per_serving, per_100, confirmed, unread, check });
}

/** Protein, carbs and fat cannot outweigh the food, and should roughly account for its calories. */
function sanity(label: Omit<Label, "ingredients">) {
  const doubt = (key: Key) => {
    if (!label.check.includes(key) && !label.unread.includes(key)) label.check.push(key);
    label.confirmed = label.confirmed.filter((k) => k !== key);
  };
  for (const [values, grams] of [[label.per_serving, label.serving_size], [label.per_100, 100]] as const) {
    const { kcal, protein, carbs, fat } = values;
    if (grams && (protein ?? 0) + (carbs ?? 0) + (fat ?? 0) > grams * 1.05) ["protein", "carbs", "fat"].forEach((k) => doubt(k as Key));
    if (protein === null || carbs === null || fat === null) continue;
    const expected = 4 * protein + 4 * carbs + 9 * fat;
    if (kcal === null || Math.abs(kcal - expected) > Math.max(25, expected * 0.3)) {
      doubt("kcal");
      if (kcal !== null && kcal < expected * 0.4) values.kcal = null; // a fragment of the real number
    }
  }
  return label;
}
