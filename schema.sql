CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  name TEXT,
  service_id TEXT NOT NULL,
  start_ms INTEGER NOT NULL,
  end_ms INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('held','confirmed','cancelled','expired')),
  pay TEXT CHECK (pay IN ('salon','deposit_pending','deposit_paid')),
  hold_expires_at INTEGER,
  waitlist_id INTEGER,
  stripe_session_id TEXT,
  checkout_url TEXT,
  paid_session_id TEXT,
  confirm_sent_at INTEGER,
  reminder_sent_at INTEGER,
  created_at INTEGER NOT NULL
);

-- One row per occupied 15-minute cell. The primary key is what makes double-booking impossible.
CREATE TABLE IF NOT EXISTS slot_cells (
  cell INTEGER PRIMARY KEY,
  booking_id TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS waitlist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  name TEXT,
  service_id TEXT NOT NULL,
  date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','offered','booked','passed')),
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS waitlist_active ON waitlist (phone, service_id, date) WHERE status IN ('waiting','offered');

CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS contacts (phone TEXT PRIMARY KEY, last_inbound_ms INTEGER NOT NULL);
