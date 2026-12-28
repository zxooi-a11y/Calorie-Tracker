# Macros

A phone-first calorie and macro diary: React and Vite, Vercel functions, Neon Postgres, Claude for photo scans.

## Settings (Vercel environment variables)

| Name | Needed for |
|---|---|
| `DATABASE_URL` | Everything. Neon connection string. |
| `ANTHROPIC_API_KEY` | Meal and label scanning. Without it the rest of the app works. |
| `ANTHROPIC_MODEL` | Optional. Defaults to `claude-opus-5-6`. |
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

## Food data

- `data/kkm.json`: Bank Kalori Makanan dan Minuman di Malaysia, Ministry of Health Malaysia. Calories and serving weights only.
- `data/ofc.json`: [Open-Food-Calories](https://github.com/chpalitom09-bot/Open-food-calories), MIT licence in `data/LICENSE-open-food-calories`.

Both are rebuilt with `scripts/extract_data.py`. Missing values stay blank. Doubtful ones carry a `flags` note.

`PLAN.md` holds the original plan and the food data findings.
