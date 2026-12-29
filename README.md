# Macros

A phone-first calorie and macro diary: React and Vite, Vercel functions, Neon Postgres. Nutrition labels are read on the device with PaddleOCR; no AI service or API key is used.

## Settings (Vercel environment variables)

| Name | Needed for |
|---|---|
| `DATABASE_URL` | Everything. Neon connection string. |
| `APP_KEY` | Optional. A setup key that creating the first account then asks for. |

## Accounts

People sign in with a username and password. The first account created becomes the owner. The owner makes single-use invite links under Profile, People, and can reset a password or remove an account there. There is no email, so nothing is reset by email.

Each person has their own diary, goals, recipes and foods. The built-in food lists are shared. Editing a built-in food saves a personal copy that only the editor sees.

A session ends after 7 days without use. A 6-digit PIN can be turned on per device to get back in without the password; five wrong tries turn it off.

A forgotten password is reset with a one-time recovery code, or with a code sent to a confirmed backup email. If the owner has neither, a new hash (`salt:scrypt`, see `api/_lib/password.ts`) has to be written to their row in the `users` table. Deleting the row instead would delete their data.

### Email setup

The backup email stays off until these are set in Vercel, followed by a new deployment:

| Name | Value |
|---|---|
| `SMTP_USER` | The address that sends, such as a Gmail address |
| `SMTP_PASS` | Its app password (Google Account, 2-Step Verification, App passwords) |
| `SMTP_HOST`, `SMTP_PORT` | Optional. Default `smtp.gmail.com`, `465` |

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

## Food suggestions from a photo

On "Log a meal", the phone sends a 224 x 224 copy of the photo to `api/recognise.ts`, which compares it with the food names in `data/food-labels.json` using the image half of OpenAI's [CLIP](https://github.com/openai/CLIP) ViT-B/32 (`models/clip-visual-int8.onnx`, shrunk to 8 bits; MIT, `models/LICENSE-CLIP`). The copy is not stored. It suggests foods only: the person picks them and enters the weight. After changing the names, run `scripts/embed_labels.py`.

In a small check on ten photos of Malaysian meals, the first eight suggestions held about half of the foods that could be seen. Main foods such as rice and noodles were found more often than small sides.

## Food data

- `data/kkm.json`: Bank Kalori Makanan dan Minuman di Malaysia, Ministry of Health Malaysia. Calories and serving weights only.
- `data/ofc.json`: [Open-Food-Calories](https://github.com/chpalitom09-bot/Open-food-calories), MIT licence in `data/LICENSE-open-food-calories`.
- `data/cofid.json`: McCance and Widdowson's Composition of Foods Integrated Dataset 2021 (CoFID), built by `scripts/extract_cofid.py`. Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
- `data/cofid-matches.json`: which CoFID food stands in for a food that had no macros. The build fills protein, carbs and fat in that food's proportions, scaled to its own calories, and marks them as estimates.

The first two are rebuilt with `scripts/extract_data.py`. Missing values stay blank. Doubtful ones carry a `flags` note.

`PLAN.md` holds the original plan and the food data findings.
