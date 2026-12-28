CREATE TABLE IF NOT EXISTS app_settings (key text PRIMARY KEY, value text NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (token_hash text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS foods (
  id serial PRIMARY KEY,
  ext_key text UNIQUE,          -- set for imported rows, so re-running the import skips them
  name text NOT NULL,
  name_alt text,                -- Malay (KKM) or French (Open-Food-Calories)
  brand text,
  serving_label text,
  serving_g real,
  serving_kcal real,            -- as published, where the source gives it per serving
  unit text NOT NULL DEFAULT 'g',
  kcal_100 real,
  protein_100 real,             -- NULL means "not in the source", never zero
  carbs_100 real,
  fat_100 real,
  fibre_100 real,
  sugar_100 real,
  sodium_100 real,              -- mg
  source text NOT NULL,         -- kkm | ofc | label | custom
  source_ref text,
  flags text,
  edited boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS goals (id integer PRIMARY KEY, calories integer NOT NULL, protein integer NOT NULL, carbs integer NOT NULL, fat integer NOT NULL);
INSERT INTO goals (id, calories, protein, carbs, fat)
  SELECT 1, 2200, 150, 250, 70 WHERE NOT EXISTS (SELECT 1 FROM goals WHERE id = 1);

CREATE TABLE IF NOT EXISTS entries (
  id serial PRIMARY KEY,
  day date NOT NULL,
  name text NOT NULL,
  photo text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS entries_day ON entries (day);

-- Each item keeps its own copy of the numbers, so editing a food does not rewrite past days.
CREATE TABLE IF NOT EXISTS entry_items (
  id serial PRIMARY KEY,
  entry_id integer NOT NULL REFERENCES entries (id) ON DELETE CASCADE,
  food_id integer REFERENCES foods (id) ON DELETE SET NULL,
  name text NOT NULL,
  grams real,
  servings real,
  kcal real NOT NULL,
  protein real,
  carbs real,
  fat real,
  fibre real,
  sugar real,
  sodium real,
  estimated boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS entry_items_entry ON entry_items (entry_id);

CREATE TABLE IF NOT EXISTS recipes (
  id serial PRIMARY KEY,
  name text NOT NULL,
  servings real NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS recipe_items (
  id serial PRIMARY KEY,
  recipe_id integer NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  food_id integer NOT NULL REFERENCES foods (id),
  grams real NOT NULL
);
