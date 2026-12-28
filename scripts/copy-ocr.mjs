// Puts the label reader's files in public/ocr, so the app serves them itself and no photo leaves the device.
// The PaddleOCR models come from the @gutenye/ocr-models package; Vite bundles the ONNX Runtime engine itself.
import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const models = `${root}node_modules/@gutenye/ocr-models/assets`;
const files = {
  "find.onnx": `${models}/ch_PP-OCRv4_det_infer.onnx`,
  "read.onnx": `${models}/ch_PP-OCRv4_rec_infer.onnx`,
  "keys.txt": `${models}/ppocr_keys_v1.txt`,
};

rmSync(`${root}public/ocr`, { recursive: true, force: true });
mkdirSync(`${root}public/ocr`, { recursive: true });
for (const [name, from] of Object.entries(files)) copyFileSync(from, `${root}public/ocr/${name}`);
