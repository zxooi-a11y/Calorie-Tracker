// PaddleOCR (PP-OCRv4, Apache 2.0) run by ONNX Runtime in a background thread on the person's device.
// One model finds the lines of text in a photo, the other reads each line.
import * as ort from "onnxruntime-web/wasm";
import engine from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import type { Word } from "./parse";

interface Box { cx: number; cy: number; w: number; h: number; angle: number }

const post = (message: object) => self.postMessage(message);
let loading: Promise<{ find: ort.InferenceSession; read: ort.InferenceSession; chars: string[] }> | undefined;

async function load() {
  const base = `${self.location.origin}/ocr`;
  ort.env.wasm.wasmPaths = { wasm: new URL(engine, self.location.origin).href };
  ort.env.wasm.numThreads = 1;
  const file = async (name: string) => {
    const res = await fetch(`${base}/${name}`);
    if (!res.ok) throw new Error(`${name}: ${res.status}`);
    return res;
  };
  const session = async (name: string) => ort.InferenceSession.create(new Uint8Array(await (await file(name)).arrayBuffer()), { executionProviders: ["wasm"] });
  const keys = (await (await file("keys.txt")).text()).split("\n");
  if (keys[keys.length - 1] === "") keys.pop();
  return { find: await session("find.onnx"), read: await session("read.onnx"), chars: ["", ...keys, " "] };
}

/** The picture drawn into a `w` × `h` canvas, as the model's channel-first numbers. */
function tensor(draw: (ctx: OffscreenCanvasRenderingContext2D) => void, w: number, h: number, mean: number[], std: number[]) {
  const ctx = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = "high";
  draw(ctx);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  const data = new Float32Array(3 * w * h);
  for (let c = 0; c < 3; c++) for (let i = 0; i < w * h; i++) data[c * w * h + i] = (rgba[i * 4 + c] / 255 - mean[c]) / std[c];
  return new ort.Tensor("float32", data, [1, 3, h, w]);
}

const run = async (session: ort.InferenceSession, input: ort.Tensor) => (await session.run({ [session.inputNames[0]]: input }))[session.outputNames[0]];
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;

/** Rectangles, possibly tilted, around the areas the first model marks as text. */
function boxes(prob: Float32Array, w: number, h: number) {
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const blobs: { xs: number[]; ys: number[]; angle: number; long: boolean }[] = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || prob[start] < 0.3) continue;
    const xs: number[] = [], ys: number[] = [];
    let total = 0, top = 0;
    stack[top++] = start;
    seen[start] = 1;
    while (top) {
      const at = stack[--top];
      const x = at % w, y = (at - x) / w;
      xs.push(x);
      ys.push(y);
      total += prob[at];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy, next = ny * w + nx;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || seen[next] || prob[next] < 0.3) continue;
          seen[next] = 1;
          stack[top++] = next;
        }
      }
    }
    if (xs.length < 12 || total / xs.length < 0.5) continue;
    // The direction the pixels spread furthest in is the direction of the line.
    let mx = 0, my = 0, xx = 0, yy = 0, xy = 0;
    for (let i = 0; i < xs.length; i++) { mx += xs[i]; my += ys[i]; }
    mx /= xs.length;
    my /= ys.length;
    for (let i = 0; i < xs.length; i++) { const dx = xs[i] - mx, dy = ys[i] - my; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
    const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
    const spread = Math.hypot(xx - yy, 2 * xy) / (xx + yy);
    blobs.push({ xs, ys, angle, long: spread > 0.85 && Math.abs(angle) < 0.6 });
  }
  // Short words give no reliable direction of their own, so they borrow the page's.
  const tilt = median(blobs.filter((b) => b.long).map((b) => b.angle));
  return blobs.map((blob): Box => {
    const angle = blob.long ? blob.angle : tilt;
    const cos = Math.cos(angle), sin = Math.sin(angle);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (let i = 0; i < blob.xs.length; i++) {
      const u = blob.xs[i] * cos + blob.ys[i] * sin, v = blob.ys[i] * cos - blob.xs[i] * sin;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const u = (u0 + u1) / 2, v = (v0 + v1) / 2;
    const width = u1 - u0 + 1, height = v1 - v0 + 1;
    // The model marks the middle of each line only; grow it back to the whole letters.
    const grow = (width * height * 1.6) / (2 * (width + height));
    return { cx: u * cos - v * sin, cy: u * sin + v * cos, w: width + 2 * grow, h: height + 2 * grow, angle };
  });
}

/** The words of one line, each placed by where along the line its letters were seen. */
async function words(session: ort.InferenceSession, chars: string[], bitmap: ImageBitmap, box: Box) {
  const height = 48;
  const width = Math.min(1600, Math.max(16, Math.round((height * box.w) / box.h)));
  const input = tensor((ctx) => {
    ctx.translate(width / 2, height / 2);
    ctx.scale(width / box.w, height / box.h);
    ctx.rotate(-box.angle);
    ctx.drawImage(bitmap, -box.cx, -box.cy);
  }, width, height, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]);
  const out = await run(session, input);
  const [, steps, classes] = out.dims as number[];
  const scores = out.data as Float32Array;
  const letters: { char: string; at: number }[] = [];
  let previous = 0;
  for (let t = 0; t < steps; t++) {
    let best = 0;
    for (let c = 1; c < classes; c++) if (scores[t * classes + c] > scores[t * classes + best]) best = c;
    if (best && best !== previous) letters.push({ char: chars[best] ?? "", at: (t + 0.5) / steps });
    previous = best;
  }
  const found: Word[] = [];
  let word: typeof letters = [];
  const finish = () => {
    if (!word.length) return;
    const from = word[0].at - 0.5 / steps, to = word[word.length - 1].at + 0.5 / steps;
    const along = ((from + to) / 2 - 0.5) * box.w;
    const x = box.cx + along * Math.cos(box.angle), y = box.cy + along * Math.sin(box.angle);
    const half = ((to - from) * box.w) / 2;
    const angle = box.w > box.h * 3 ? box.angle : undefined;
    found.push({ text: word.map((l) => l.char).join(""), x0: x - half, x1: x + half, y0: y - box.h * 0.4, y1: y + box.h * 0.4, angle });
    word = [];
  };
  for (const letter of letters) {
    if (letter.char.trim()) word.push(letter);
    else finish();
  }
  finish();
  return found;
}

self.onmessage = async (event: MessageEvent<{ id: number; photo: Blob }>) => {
  const { id, photo } = event.data;
  try {
    loading ??= load();
    let models;
    try {
      models = await loading;
    } catch (err) {
      loading = undefined; // so the next photo tries again
      console.error(err);
      return post({ id, error: "load" });
    }
    const bitmap = await createImageBitmap(photo);
    const long = Math.max(bitmap.width, bitmap.height);
    // Small photos are enlarged a little; large ones are shrunk to keep it quick.
    const scale = Math.min(2, Math.min(Math.max(long, 960), 1536) / long);
    const w = Math.max(32, Math.round((bitmap.width * scale) / 32) * 32);
    const h = Math.max(32, Math.round((bitmap.height * scale) / 32) * 32);
    const map = await run(models.find, tensor((ctx) => ctx.drawImage(bitmap, 0, 0, w, h), w, h, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]));
    const sx = bitmap.width / w, sy = bitmap.height / h;
    const lines = boxes(map.data as Float32Array, w, h).map((b) => ({ cx: b.cx * sx, cy: b.cy * sy, w: b.w * sx, h: b.h * sy, angle: b.angle }));
    const all: Word[] = [];
    for (let i = 0; i < lines.length; i++) {
      post({ id, done: i, of: lines.length });
      all.push(...(await words(models.read, models.chars, bitmap, lines[i])));
    }
    bitmap.close();
    post({ id, words: all });
  } catch (err) {
    console.error(err);
    post({ id, error: "read" });
  }
};
