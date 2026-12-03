CREATE TABLE endless_board (
  owner_hash TEXT PRIMARY KEY NOT NULL CHECK(length(owner_hash) = 64),
  name_key TEXT NOT NULL,
  round INTEGER NOT NULL CHECK(round >= 1 AND round <= 1000),
  seconds INTEGER NOT NULL CHECK(seconds >= 0 AND seconds <= 360000),
  bosses INTEGER NOT NULL CHECK(bosses >= 0 AND bosses <= 7000),
  start INTEGER NOT NULL CHECK(start >= 1 AND start <= round),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX endless_ranking ON endless_board(round DESC, seconds DESC, updated_at ASC);
CREATE INDEX endless_name ON endless_board(name_key);
