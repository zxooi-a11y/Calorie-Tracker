# Calorie tracker: development plan

Status: first version built. Differences from this plan: sign-in is by username and password with invite links, foods a person adds or edits are private to them, photos stay in the database, the region is unchanged, and missing macros are left blank for now. Later change: no AI service. Labels are read on the device with PaddleOCR, and meals are logged from a typed description; the photo is only kept with the entry. See README.md.

## 1. What it does

| Need | Feature |
|---|---|
| Track the day | Calories, protein, carbs and fat against your goals |
| Log with the camera | Photo of a meal, plus an optional description and grams |
| Read nutrition labels | Photo of a label, checked by you, saved as a reusable food |
| Save foods and recipes | Your own foods, and recipes built from ingredients |
| Set goals | Maintain, build muscle or lose weight calculator |
| Food database | Malaysian calorie bank (PDF) and Open-Food-Calories |

## 2. Screens

The structure follows the reference screenshot. The name, logo and artwork are your own. Font: Inter, hosted with the app.

**Home**
1. Header: app name, and a streak counter (days in a row with a meal logged)
2. Week strip, Sunday to Saturday, to switch days
3. Large "Calories left" card with a progress ring
4. Three cards: protein (red), carbs (orange), fat (purple), each with grams left and a ring
5. Second swipe page: fibre, sugar and sodium, where known
6. Meals list: photo, name, calories and macros
7. Bottom bar: Home, a large **+**, Profile

**+ menu:** scan a meal, scan a label, search foods, pick a recipe, enter manually.

**Profile:** calculator, daily goals, my foods, my recipes, export data.

## 3. How logging works

**Meal photo**
1. Take a photo. Optionally type a description and grams ("nasi lemak, rice 200 g").
2. The AI names each item and estimates its grams. Grams you typed take priority.
3. Each item is matched against the food database.
4. You check and adjust items and grams, then save.

Where an item matches the database, its numbers are calculated as database values × grams. The AI supplies numbers only when there is no match, and those are marked as estimates. Portion size from a photo is the weakest part, so the check screen is always shown.

**Nutrition label**
1. Photograph the label.
2. The AI reads serving size, calories, protein, carbs, fat, sugar, fibre and sodium.
3. You confirm the values. Unreadable ones stay blank rather than guessed.
4. It is saved to your foods, and can be logged by grams or servings.

**Recipes:** add ingredients with grams, set the number of servings, then log by serving or by grams.

## 4. Food data

### What the two sources contain

| | Malaysian calorie bank (PDF) | Open-Food-Calories (GitHub) |
|---|---|---|
| Entries | About 2,600 | 5,037 |
| Names | Malay and English | French and English |
| Protein, carbs, fat | **None** | Only 1,131 entries |
| Extras | Serving name and weight | MIT licence |
| Problems | A few impossible values | Weak sourcing, many duplicates |

- The PDF table extracts cleanly. About 60 rows lack a plain weight in g or ml and need a manual look.
- At least 9 PDF rows exceed 9 kcal per gram, which is impossible. Example: Lidah Itik, 195 kcal for 10 g.
- In Open-Food-Calories only 121 entries cite CIQUAL or USDA, 1,010 are marked "legacy", and the rest give no source.
- 139 of its entries with macros are more than 20% off their own calories. Some of that is fibre in vegetables, but some is wrong: bacon is listed at 541 kcal while its macros add up to about 274.
- The PDF is a Ministry of Health publication. Check its reuse terms before the app is opened to the public.

### Import rules
1. PDF first: it is the source for calories of Malaysian food.
2. Open-Food-Calories second: only entries with full macros, to fill gaps. Flag the inconsistent ones.
3. Flag impossible values for review instead of importing them silently.
4. Every food records its source and whether each number is measured or estimated.

### Missing macros for Malaysian food

Recommended: have the AI estimate protein, carbs and fat once for each PDF food, keeping the official calories fixed. Show these with a "~" mark. A scanned label or your own edit replaces them.

Alternative: take measured values from the Ministry of Health's [MyFCD database](https://myfcd.moh.gov.my/). I found no licence terms for reusing it, so check before relying on it.

## 5. Calorie and macro calculator

Modelled on [calculator.net's macro calculator](https://www.calculator.net/macro-calculator.html).

**Inputs:** age (18 to 80), sex, height, weight (metric or US), activity, goal, and under settings the formula and body fat %.

**Resting energy (BMR)**, with weight in kg, height in cm and age in years:
- Mifflin-St Jeor (default): `10w + 6.25h − 5a + 5` (men), `− 161` instead of `+ 5` (women)
- Katch-McArdle, when body fat is known: `370 + 21.6 × lean mass in kg`

**Daily burn:** BMR × activity

| Activity | Factor |
|---|---|
| Sedentary: little or no exercise | 1.2 |
| Light: exercise 1 to 3 times a week | 1.375 |
| Moderate: exercise 4 to 5 times a week (default) | 1.465 |
| Active: daily, or intense 3 to 4 times a week | 1.55 |
| Very active: intense 6 to 7 times a week | 1.725 |
| Extra active: very intense daily, or a physical job | 1.9 |

**Goal:** maintain, or lose or gain 0.25, 0.5 or 1 kg a week, which is 250, 500 or 1,000 kcal below or above the daily burn. Building muscle uses the gain options.

**Diet presets**, as shares of calories, plus a "create your own" option:

| Preset | Protein | Carbs | Fat |
|---|---|---|---|
| Balanced | 25% | 50% | 25% |
| Low fat | 27.5% | 52.5% | 20% |
| Low carb | 30% | 40% | 30% |
| High protein | 35% | 42.5% | 22.5% |

**One intended difference:** calculator.net converts with 4.1, 3.75 and 8.8 kcal per gram. The app uses 4, 4 and 9, as food labels do, so hitting every macro goal also hits the calorie goal. For a 2,415 kcal balanced plan that gives 151 / 302 / 67 g, against the site's 147 / 322 / 69 g.

The app warns on the 1 kg a week loss option, and below 1,500 kcal (men) or 1,200 kcal (women). These are estimates, not medical advice.

## 6. Technology

| Part | Choice |
|---|---|
| Frontend | React, Vite, TypeScript, installable on a phone home screen |
| Backend | Vercel functions (existing project) |
| Database | Neon Postgres (existing project) |
| AI | Claude API with structured JSON output, called only from the server |
| Login | One passcode to start; tables carry a user id so accounts can be added |

The current app's screens are replaced. Its Vercel and Neon setup is reused.

**Region:** the app and database are in the US. If you are in Malaysia, move both to Singapore now, while the database is empty.

**Main tables:** `users`, `profiles`, `goals`, `foods`, `recipes`, `recipe_items`, `meals`, `meal_items`. Each meal item keeps its own copy of the numbers, so editing a food later does not rewrite past days.

**Photos:** the current app stores them inside the database, which will fill the free tier. Move them to Vercel Blob.

### AI model and cost

| Model | Price per million tokens (in / out) | Rough cost per scan |
|---|---|---|
| Claude Opus 5.6 (suggested default) | $4 / $20 | US$0.02 to 0.03 |
| Claude Sonnet 5.6 | $2 / $10 | US$0.01 to 0.015 |
| Claude Haiku 5.5 | $0.10 / $0.50 | under US$0.001 |

Per-scan costs are my estimates, to be measured on your own photos. Test the cheaper models on real Malaysian meals before switching. Opus 5.6 requires Anthropic to retain API data for 30 days.

You need an Anthropic API key, added in Vercel as `ANTHROPIC_API_KEY`. Do not paste it into chat or commit it.

## 7. Build order

Each phase ends with something you can use.

| Phase | Contents | Done when |
|---|---|---|
| 0. Foundation | Passcode, new tables, Inter, screen layout | The new home screen is live and locked |
| 1. Daily tracking | Import both food sources, search, log by grams | You can log a full day without the camera |
| 2. Goals | Profile and calculator | Goals come from your own details |
| 3. Saved items | Custom foods and recipes | A home recipe can be logged in a few taps |
| 4. Camera | Label scan first, then meal photo | Scans give editable results |
| 5. Polish | Home screen install, streak, weekly trends | |

The passcode comes first because the app is currently open, and AI scans cost you money per call.

## 8. Decisions for you

1. Is this only for you, or will other people use it? (Assumed: only you.)
2. Are estimated macros for Malaysian food acceptable? (Assumed: yes, marked "~".)
3. Which AI model? (Assumed: Opus 5.6.)
4. What should the app be called?
