CREATE TABLE IF NOT EXISTS waitlist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  source TEXT NOT NULL DEFAULT 'landing',
  ble_supported INTEGER NOT NULL DEFAULT 0,
  user_agent TEXT,
  referrer TEXT,
  email_sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_waitlist_created_at ON waitlist(created_at);

CREATE TABLE IF NOT EXISTS funnel_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_name TEXT NOT NULL,
  path TEXT,
  ble_supported INTEGER NOT NULL DEFAULT 0,
  props_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_funnel_events_name_date ON funnel_events(event_name, created_at);

CREATE TABLE IF NOT EXISTS trainer_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  trainer_model TEXT,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  reply_email TEXT,
  protocol TEXT,
  device_name TEXT,
  control_ready INTEGER NOT NULL DEFAULT 0,
  ble_supported INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  user_agent TEXT,
  diagnostics_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_trainer_reports_created_at ON trainer_reports(created_at);
