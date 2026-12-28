# Macros

A phone-first calorie and macro diary: React and Vite, Vercel functions, Neon Postgres. Nutrition labels are read on the device with PaddleOCR; no AI service or API key is used.

## Settings (Vercel environment variables)

| Name | Needed for |
|---|---|
| `DATABASE_URL` | Everything. Neon connection string. |
| `APP_KEY` | Optional. Fixes the passcode; otherwise you choose one on first visit. |

To reset a forgotten passcode, delete the `passcode` and `auth_fails` rows from the `app_settings` table.

## Local development

```bash
npm install
```

```bash
DATABASE_URL=postgres://localhost/macros node scripts/db-setup.mjs
```

```bash
DATABASE_URL=postgres://localhost/macros npm run dev
```

`npm run build` runs the database setup, which creates missing tables and imports new food rows without overwriting anything.

## Label reading

The photo never leaves the phone. `src/ocr/worker.ts` runs two PaddleOCR (PP-OCRv4) models with ONNX Runtime in a background thread, and `src/ocr/parse.ts` turns the text into label values (English and Malay row names). `scripts/copy-ocr.mjs` copies the models from `node_modules` into `public/ocr` at build time, and Vite bundles the engine. Together they are about 30 MB (less over the wire) and are downloaded on the first scan.

The reader makes mistakes, more on curved, tilted or blurry packets, so every value is shown for checking before it is saved. It reads text only: it cannot tell what food is in a meal photo, so meals are logged from a typed description.

Licences: PaddleOCR models, Apache 2.0; ONNX Runtime, MIT.

## Food data

- `data/kkm.json`: Bank Kalori Makanan dan Minuman di Malaysia, Ministry of Health Malaysia. Calories and serving weights only.
- `data/ofc.json`: [Open-Food-Calories](https://github.com/chpalitom09-bot/Open-food-calories), MIT licence in `data/LICENSE-open-food-calories`.

Both are rebuilt with `scripts/extract_data.py`. Missing values stay blank. Doubtful ones carry a `flags` note.

`PLAN.md` holds the original plan and the food data findings.
