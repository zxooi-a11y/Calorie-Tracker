export interface User {
  id: number;
  username: string;
  is_owner: boolean;
}
export interface Food {
  id: number;
  base_id: number | null; // set on your own edit of a built-in food
  name: string;
  name_alt: string | null;
  brand: string | null;
  serving_label: string | null;
  serving_g: number | null;
  serving_kcal: number | null;
  unit: "g" | "ml";
  kcal_100: number | null;
  protein_100: number | null;
  carbs_100: number | null;
  fat_100: number | null;
  fibre_100: number | null;
  sugar_100: number | null;
  sodium_100: number | null;
  source: "kkm" | "ofc" | "cofid" | "subway" | "label" | "custom";
  source_ref: string | null;
  flags: string | null;
}
export interface Item {
  id: number;
  name: string;
  grams: number | null;
  servings: number | null;
  kcal: number;
  protein: number | null;
  carbs: number | null;
  fat: number | null;
  fibre: number | null;
  sugar: number | null;
  sodium: number | null;
}
export interface Entry {
  id: number;
  name: string;
  photo: string | null;
  items: Item[];
}
export interface Goals {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}
export interface Day {
  entries: Entry[];
  goals: Goals;
  logged: string[];
  met: string[]; // days within the calorie goal, which earn a fire
  streak: number;
}
export interface Recipe {
  id: number;
  name: string;
  servings: number;
  items: { food_id: number; name: string; grams: number; kcal_100: number; protein_100: number | null; carbs_100: number | null; fat_100: number | null }[];
}

const TOKEN = "token";
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN, t) : localStorage.removeItem(TOKEN));

/** Set once a PIN is chosen on this device. */
export interface Device { token: string; username: string }
export const getDevice = (): Device | null => JSON.parse(localStorage.getItem("device") || "null");
export const setDevice = (d: Device | null) => (d ? localStorage.setItem("device", JSON.stringify(d)) : localStorage.removeItem("device"));

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export async function api<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch("/api/" + path, {
    method,
    headers: { "Content-Type": "application/json", "x-app-token": localStorage.getItem(TOKEN) || "" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && path !== "auth") window.dispatchEvent(new Event("signed-out"));
    throw new ApiError(data.error || "Something went wrong. Try again.", response.status);
  }
  return data as T;
}
