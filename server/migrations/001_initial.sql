CREATE TABLE krikbuzz.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX users_email_unique ON krikbuzz.users (lower(email));

CREATE TABLE krikbuzz.matches (
  id text PRIMARY KEY,
  home_team text NOT NULL,
  away_team text NOT NULL,
  status text NOT NULL
);

CREATE TABLE krikbuzz.balls (
  match_id text NOT NULL REFERENCES krikbuzz.matches (id),
  seq integer NOT NULL CHECK (seq > 0),
  cycle integer NOT NULL CHECK (cycle > 0),
  innings smallint NOT NULL CHECK (innings IN (1, 2)),
  over_number smallint NOT NULL CHECK (over_number BETWEEN 1 AND 20),
  delivery integer NOT NULL CHECK (delivery > 0),
  legal boolean NOT NULL,
  batter text NOT NULL,
  bowler text NOT NULL,
  bat_runs smallint NOT NULL CHECK (bat_runs >= 0),
  extra_runs smallint NOT NULL CHECK (extra_runs >= 0),
  extra_type text,
  wicket_type text,
  player_out text,
  PRIMARY KEY (match_id, seq),
  UNIQUE (match_id, cycle, innings, over_number, delivery),
  CHECK ((wicket_type IS NULL) = (player_out IS NULL))
);

CREATE TABLE krikbuzz.predictions (
  match_id text NOT NULL REFERENCES krikbuzz.matches (id),
  cycle integer NOT NULL CHECK (cycle > 0),
  innings smallint NOT NULL CHECK (innings IN (1, 2)),
  over_number smallint NOT NULL CHECK (over_number BETWEEN 1 AND 20),
  user_id uuid NOT NULL REFERENCES krikbuzz.users (id),
  bucket text NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  points smallint CHECK (points IN (0, 3, 10)),
  voided boolean NOT NULL DEFAULT false,
  PRIMARY KEY (match_id, cycle, innings, over_number, user_id),
  CHECK (NOT voided OR points IS NULL)
);

CREATE TABLE krikbuzz.chat_messages (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  match_id text NOT NULL REFERENCES krikbuzz.matches (id),
  user_id uuid NOT NULL REFERENCES krikbuzz.users (id),
  text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE krikbuzz.commentary_cache (
  match_id text NOT NULL REFERENCES krikbuzz.matches (id),
  innings smallint NOT NULL CHECK (innings IN (1, 2)),
  over_number smallint NOT NULL CHECK (over_number BETWEEN 1 AND 20),
  delivery integer NOT NULL CHECK (delivery > 0),
  line text NOT NULL,
  PRIMARY KEY (match_id, innings, over_number, delivery)
);

INSERT INTO krikbuzz.matches (id, home_team, away_team, status)
VALUES ('demo', 'Cedar City', 'Harbor Eleven', 'live');
