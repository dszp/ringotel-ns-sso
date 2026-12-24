-- Optional sign-in ledger (the SSO_LEDGER D1 binding): one row per user, updated on each successful sign-in.
CREATE TABLE IF NOT EXISTS sso_signin (
  ns_domain   TEXT NOT NULL,
  ext         TEXT NOT NULL,
  rt_domain   TEXT,
  first_seen  INTEGER NOT NULL,   -- epoch ms
  last_seen   INTEGER NOT NULL,
  count       INTEGER NOT NULL DEFAULT 1,
  last_action TEXT,               -- allow | heal | provision
  last_basic  TEXT,               -- current | previous
  PRIMARY KEY (ns_domain, ext)
);
