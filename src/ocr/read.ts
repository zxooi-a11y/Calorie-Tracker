// Reads a nutrition label on the person's own device: the photo is never uploaded.
import { parseLabel, type Label, type Word } from "./parse";

export type { Label } from "./parse";

type Reply = { id: number; done?: number; of?: number; words?: Word[]; error?: "load" | "read" };

const MESSAGES = {
  load: "The label reader could not be loaded. Check your connection and try again.",
  read: "That photo could not be read on this device. Try another photo, or update your browser.",
};

let worker: Worker | undefined;
let jobs = 0;

export function readLabel(photo: Blob, onProgress?: (done: number, of: number) => void): Promise<Label> {
  worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  const current = worker;
  const id = ++jobs;
  return new Promise((resolve, reject) => {
    const stop = () => {
      current.removeEventListener("message", reply);
      current.removeEventListener("error", crash);
    };
    const reply = ({ data }: MessageEvent<Reply>) => {
      if (data.id !== id) return;
      if (data.done !== undefined) return onProgress?.(data.done, data.of!);
      stop();
      if (data.error) reject(new Error(MESSAGES[data.error]));
      else resolve(parseLabel(data.words!));
    };
    const crash = () => {
      stop();
      current.terminate();
      worker = undefined;
      reject(new Error(MESSAGES.load));
    };
    current.addEventListener("message", reply);
    current.addEventListener("error", crash);
    current.postMessage({ id, photo });
  });
}
