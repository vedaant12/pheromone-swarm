-- Initial schema. Foreign keys are enforced (PRAGMA foreign_keys = ON per connection).

CREATE TABLE robots (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  data         TEXT NOT NULL,          -- full catalogue row as JSON
  retrieved_at TEXT,
  updated_at   TEXT NOT NULL
);

CREATE TABLE presets (
  id     TEXT PRIMARY KEY,             -- "arena:<name>" or "comms:<robot id>"
  kind   TEXT NOT NULL CHECK (kind IN ('arena', 'comms')),
  label  TEXT NOT NULL,
  data   TEXT NOT NULL,
  source TEXT NOT NULL
);

CREATE TABLE runs (
  id             TEXT PRIMARY KEY,
  created_at     TEXT NOT NULL,
  finished_at    TEXT,
  status         TEXT NOT NULL CHECK (status IN ('running', 'finished', 'interrupted')),
  saved          INTEGER NOT NULL DEFAULT 0,
  name           TEXT,
  preset         TEXT NOT NULL,
  seed           INTEGER NOT NULL,
  robots         INTEGER NOT NULL,
  platform_id    TEXT REFERENCES robots (id),
  overrides      TEXT NOT NULL,        -- JSON, same shape as sim_params.json
  params_sha256  TEXT NOT NULL,
  params_version INTEGER NOT NULL,
  session_id     TEXT,
  ticks          INTEGER NOT NULL DEFAULT 0,
  summary        TEXT                  -- JSON: last metrics row
);
CREATE INDEX idx_runs_created_at ON runs (created_at);

CREATE TABLE run_metrics (
  run_id        TEXT NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
  tick          INTEGER NOT NULL,
  tx_bytes      INTEGER NOT NULL,
  rx_bytes      INTEGER NOT NULL,
  dropped_bytes INTEGER NOT NULL,
  msgs          INTEGER NOT NULL,
  collected     INTEGER NOT NULL,
  coverage      REAL NOT NULL,
  mean_degree   REAL NOT NULL,
  recruited     INTEGER NOT NULL,
  PRIMARY KEY (run_id, tick)
) WITHOUT ROWID;
CREATE INDEX idx_run_metrics_run_id ON run_metrics (run_id);

CREATE TABLE run_keyframes (
  run_id    TEXT NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
  tick      INTEGER NOT NULL,
  state_crc INTEGER NOT NULL,
  collected INTEGER NOT NULL,
  PRIMARY KEY (run_id, tick)
) WITHOUT ROWID;
CREATE INDEX idx_run_keyframes_run_id ON run_keyframes (run_id);

CREATE TABLE run_events (
  run_id  TEXT NOT NULL REFERENCES runs (id) ON DELETE CASCADE,
  seq     INTEGER NOT NULL,
  tick    INTEGER NOT NULL,
  kind    TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (run_id, seq)
) WITHOUT ROWID;
CREATE INDEX idx_run_events_run_id ON run_events (run_id);

CREATE TABLE sweeps (
  id            TEXT PRIMARY KEY,
  created_at    TEXT NOT NULL,
  finished_at   TEXT,
  status        TEXT NOT NULL CHECK (status IN ('queued', 'running', 'finished', 'cancelled', 'failed', 'interrupted')),
  request       TEXT NOT NULL,         -- JSON SweepCreate
  params_sha256 TEXT NOT NULL,
  total         INTEGER NOT NULL,
  done          INTEGER NOT NULL DEFAULT 0,
  error         TEXT
);
CREATE INDEX idx_sweeps_created_at ON sweeps (created_at);

CREATE TABLE sweep_runs (
  sweep_id    TEXT NOT NULL REFERENCES sweeps (id) ON DELETE CASCADE,
  idx         INTEGER NOT NULL,
  robots      INTEGER NOT NULL,
  seed        INTEGER NOT NULL,
  bit_depth   INTEGER NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('pending', 'finished', 'failed', 'cancelled')),
  metrics     TEXT,
  duration_ms REAL,
  PRIMARY KEY (sweep_id, idx)
) WITHOUT ROWID;
CREATE INDEX idx_sweep_runs_sweep_id ON sweep_runs (sweep_id);
