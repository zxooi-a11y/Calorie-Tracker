// Follows calculator.net's macro calculator, but converts with the 4/4/9 kcal per gram used on food labels.
export interface Profile {
  units: "metric" | "us";
  sex: "male" | "female";
  age: number | "";
  cm: number | "";
  kg: number | "";
  feet: number | "";
  inches: number | "";
  lb: number | "";
  activity: number;
  goal: number; // kg a week; negative loses weight
  formula: "mifflin" | "katch";
  bodyFat: number | "";
  preset: string;
  custom: [number, number, number];
}

export const DEFAULT_PROFILE: Profile = {
  units: "metric", sex: "male", age: "", cm: "", kg: "", feet: "", inches: "", lb: "",
  activity: 1.465, goal: 0, formula: "mifflin", bodyFat: "", preset: "balanced", custom: [30, 40, 30],
};

export const ACTIVITY: [number, string][] = [
  [1.2, "Sedentary: little or no exercise"],
  [1.375, "Light: exercise 1–3 times a week"],
  [1.465, "Moderate: exercise 4–5 times a week"],
  [1.55, "Active: daily, or intense 3–4 times a week"],
  [1.725, "Very active: intense 6–7 times a week"],
  [1.9, "Extra active: very intense daily, or physical job"],
];

export const GOALS: [number, string][] = [
  [0, "Maintain weight"],
  [-0.25, "Lose 0.25 kg a week"],
  [-0.5, "Lose 0.5 kg a week"],
  [-1, "Lose 1 kg a week (extreme)"],
  [0.25, "Gain / build muscle 0.25 kg a week"],
  [0.5, "Gain / build muscle 0.5 kg a week"],
  [1, "Gain 1 kg a week (extreme)"],
];

// Protein, carbs, fat as percentages of calories.
export const PRESETS: Record<string, { label: string; split: [number, number, number] }> = {
  balanced: { label: "Balanced", split: [25, 50, 25] },
  lowfat: { label: "Low fat", split: [27.5, 52.5, 20] },
  lowcarb: { label: "Low carb", split: [30, 40, 30] },
  highprotein: { label: "High protein", split: [35, 42.5, 22.5] },
};

export function calculate(p: Profile) {
  const age = Number(p.age);
  const cm = p.units === "metric" ? Number(p.cm) : (Number(p.feet) * 12 + Number(p.inches || 0)) * 2.54;
  const kg = p.units === "metric" ? Number(p.kg) : Number(p.lb) * 0.45359237;
  if (!(age >= 18 && age <= 80) || !(cm >= 100 && cm <= 250) || !(kg >= 30 && kg <= 300)) return null;

  let bmr: number;
  if (p.formula === "katch") {
    const fat = Number(p.bodyFat);
    if (!(fat >= 3 && fat <= 70)) return null;
    bmr = 370 + 21.6 * kg * (1 - fat / 100);
  } else {
    bmr = 10 * kg + 6.25 * cm - 5 * age + (p.sex === "male" ? 5 : -161);
  }
  const burn = bmr * p.activity;
  const calories = Math.max(0, Math.round(burn + p.goal * 1000)); // 0.25 kg a week = 250 kcal a day
  const split = p.preset === "custom" ? p.custom : PRESETS[p.preset].split;
  const warnings: string[] = [];
  if (p.goal <= -1) warnings.push("Losing 1 kg a week is aggressive. Check with a doctor first.");
  if (calories < (p.sex === "male" ? 1500 : 1200)) warnings.push("This is below the usual minimum intake. Choose a slower goal or get medical advice.");
  return {
    bmr: Math.round(bmr),
    burn: Math.round(burn),
    calories,
    protein: Math.round((calories * split[0]) / 100 / 4),
    carbs: Math.round((calories * split[1]) / 100 / 4),
    fat: Math.round((calories * split[2]) / 100 / 9),
    warnings,
  };
}
