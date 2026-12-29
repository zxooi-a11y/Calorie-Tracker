// Suggests which dish and foods are in a photo, with the image half of OpenAI's CLIP (models/LICENSE-CLIP).
// The photo's pixels are used once and not stored.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ort from "onnxruntime-web/wasm";

export const SIZE = 224;
const MEAN = [0.48145466, 0.4578275, 0.40821073];
const STD = [0.26862954, 0.26130258, 0.27577711];

interface Label { label: string; food: string; vector: number[] }
interface Dish { label: string; parts: string[]; vector: number[] }
const read = (path: string) => readFileSync(join(process.cwd(), path));

let loading: Promise<{ session: ort.InferenceSession; labels: Label[]; dishes: Dish[] }> | undefined;
export function load() {
  ort.env.wasm.numThreads = 1;
  loading ??= (async () => ({
    session: await ort.InferenceSession.create(read("models/clip-visual-int8.onnx")),
    labels: JSON.parse(read("api/_lib/food-vectors.json").toString()) as Label[],
    dishes: JSON.parse(read("api/_lib/dish-vectors.json").toString()) as Dish[],
  }))().catch((e) => {
    loading = undefined; // try again on the next request
    throw e;
  });
  return loading;
}

/**
 * `rgb` is a SIZE x SIZE picture, three bytes a pixel. The likeliest dishes and foods come first.
 * A dish carries the foods that usually go into it, which the photo itself may not all show.
 */
export async function recognise(rgb: Uint8Array) {
  const { session, labels, dishes } = await load();
  const area = SIZE * SIZE;
  const input = new Float32Array(3 * area);
  for (let i = 0; i < area; i++) {
    for (let c = 0; c < 3; c++) input[c * area + i] = (rgb[i * 3 + c] / 255 - MEAN[c]) / STD[c];
  }
  const { embedding } = await session.run({ pixels: new ort.Tensor("float32", input, [1, 3, SIZE, SIZE]) });
  const image = embedding.data as Float32Array;
  const rank = <T extends { vector: number[] }>(list: T[]) => list
    .map((item) => ({ item, score: item.vector.reduce((s, v, i) => s + v * image[i], 0) }))
    .sort((a, b) => b.score - a.score)
    .map((r) => r.item);
  const food = new Map(labels.map((l) => [l.label, l.food]));
  return {
    dishes: rank(dishes).slice(0, 3).map((d) => ({ dish: d.label, parts: d.parts.map((label) => ({ label, food: food.get(label)! })) })),
    foods: rank(labels).slice(0, 12).map((l) => ({ label: l.label, food: l.food })),
  };
}
