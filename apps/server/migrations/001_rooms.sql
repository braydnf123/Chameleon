CREATE TABLE rooms (
  id uuid PRIMARY KEY,
  code text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE players (
  id uuid PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  name text NOT NULL,
  name_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_id, name_key)
);

CREATE INDEX players_room_id_idx ON players (room_id);

CREATE TABLE sessions (
  id uuid PRIMARY KEY,
  room_id uuid NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  player_id uuid REFERENCES players (id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('host', 'player')),
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (role = 'host' AND player_id IS NULL)
    OR (role = 'player' AND player_id IS NOT NULL)
  )
);

CREATE INDEX sessions_room_id_idx ON sessions (room_id);

CREATE TABLE games (
  id uuid PRIMARY KEY,
  room_id uuid NOT NULL UNIQUE REFERENCES rooms (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status = 'pending'),
  created_at timestamptz NOT NULL DEFAULT now()
);
