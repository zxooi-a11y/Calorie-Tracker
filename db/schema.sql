CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  username text NOT NULL UNIQUE,   -- lower case
  password_hash text NOT NULL,
  is_owner boolean NOT NULL DEFAULT false,   -- the first account: invites and manages the others
  calories integer NOT NULL DEFAULT 2200,
  protein integer NOT NULL DEFAULT 150,
  carbs integer NOT NULL DEFAULT 250,
  fat integer NOT NULL DEFAULT 70,
  profile text,                    -- the calculator's last inputs, as JSON
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_one_owner ON users (is_owner) WHERE is_owner;
CREATE TABLE IF NOT EXISTS sessions (token_hash text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_id integer REFERENCES users (id) ON DELETE CASCADE;
-- A session ends after 7 days without use.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_used_at timestamptz NOT NULL DEFAULT now();
-- Ways back in without the password. Only hashes of codes are kept.
ALTER TABLE users ADD COLUMN IF NOT EXISTS recovery_hash text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email text;             -- backup email, confirmed by a code
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_pending text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_code_hash text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_code_expires timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_code_hash text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS reset_expires timestamptz;
-- A device that may sign in with a 6-digit PIN. It is forgotten after too many wrong PINs.
CREATE TABLE IF NOT EXISTS devices (
  token_hash text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  pin_hash text NOT NULL,
  fails integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Each invite works once. Only a hash of the code is kept.
CREATE TABLE IF NOT EXISTS invites (code_hash text PRIMARY KEY, expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS auth_fails (who text PRIMARY KEY, count integer NOT NULL, since timestamptz NOT NULL DEFAULT now());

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
  source text NOT NULL,         -- kkm | ofc | cofid | subway | label | custom
  source_ref text,
  flags text,
  edited boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- owner_id NULL is a built-in food that everyone sees. A person's own foods carry their id.
-- Editing a built-in food makes their own copy, and base_id says which food it stands in for.
ALTER TABLE foods ADD COLUMN IF NOT EXISTS owner_id integer REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE foods ADD COLUMN IF NOT EXISTS base_id integer REFERENCES foods (id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS foods_override ON foods (owner_id, base_id) WHERE base_id IS NOT NULL;

-- Read off a scanned label and kept with the food. The app does not show it.
ALTER TABLE foods ADD COLUMN IF NOT EXISTS ingredients text;

CREATE TABLE IF NOT EXISTS entries (
  id serial PRIMARY KEY,
  day date NOT NULL,
  name text NOT NULL,
  photo text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE entries ADD COLUMN IF NOT EXISTS user_id integer REFERENCES users (id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS entries_user_day ON entries (user_id, day);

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
ALTER TABLE recipes ADD COLUMN IF NOT EXISTS user_id integer REFERENCES users (id) ON DELETE CASCADE;
CREATE TABLE IF NOT EXISTS recipe_items (
  id serial PRIMARY KEY,
  recipe_id integer NOT NULL REFERENCES recipes (id) ON DELETE CASCADE,
  food_id integer NOT NULL REFERENCES foods (id),
  grams real NOT NULL
);
