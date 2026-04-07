// database.js — SQLite schema & connection via better-sqlite3
const Database = require('better-sqlite3');
const path = require('path');
const bcrypt = require('bcryptjs');

const DB_PATH = path.join(__dirname, 'chardham.db');
const db = new Database(DB_PATH);

// Enable WAL mode for better performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ── SCHEMA ────────────────────────────────────────────────────────────────────

db.exec(`
  CREATE TABLE IF NOT EXISTS admins (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    email     TEXT UNIQUE NOT NULL,
    password  TEXT NOT NULL,
    name      TEXT DEFAULT 'Admin',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS bookings (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    ref           TEXT UNIQUE NOT NULL,
    -- pilgrim info
    name          TEXT NOT NULL,
    email         TEXT NOT NULL,
    phone         TEXT NOT NULL,
    city          TEXT,
    -- package info
    package_name  TEXT NOT NULL,
    package_price INTEGER,       -- in INR paise (×100)
    pilgrims      INTEGER DEFAULT 1,
    travel_date   TEXT,
    notes         TEXT,
    -- status flow
    status        TEXT DEFAULT 'enquiry',  -- enquiry | confirmed | paid | cancelled
    -- payment info
    razorpay_order_id   TEXT,
    razorpay_payment_id TEXT,
    payment_status      TEXT DEFAULT 'pending',  -- pending | paid | refunded
    amount_paid         INTEGER DEFAULT 0,
    -- notifications
    email_sent    INTEGER DEFAULT 0,
    sms_sent      INTEGER DEFAULT 0,
    sheets_synced INTEGER DEFAULT 0,
    -- meta
    source        TEXT DEFAULT 'website',
    created_at    DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at    DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS packages (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    slug        TEXT UNIQUE NOT NULL,
    name        TEXT NOT NULL,
    duration    TEXT,
    price       INTEGER NOT NULL,   -- base price in INR
    description TEXT,
    highlights  TEXT,               -- JSON array
    active      INTEGER DEFAULT 1,
    created_at  DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS enquiries (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    email      TEXT,
    phone      TEXT,
    message    TEXT,
    source     TEXT DEFAULT 'ai-chat',
    replied    INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS payments (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_ref         TEXT NOT NULL,
    razorpay_order_id   TEXT,
    razorpay_payment_id TEXT,
    razorpay_signature  TEXT,
    amount              INTEGER,
    currency            TEXT DEFAULT 'INR',
    status              TEXT DEFAULT 'created',  -- created | captured | failed | refunded
    method              TEXT,
    created_at          DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (booking_ref) REFERENCES bookings(ref)
  );
`);

// ── SEED DATA ──────────────────────────────────────────────────────────────────

// Seed admin if not exists
const existingAdmin = db.prepare('SELECT id FROM admins WHERE email = ?').get(
  process.env.ADMIN_EMAIL || 'admin@chardham.in'
);
if (!existingAdmin) {
  const hash = bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'Admin@CharDham2025', 10);
  db.prepare('INSERT INTO admins (email, password, name) VALUES (?, ?, ?)').run(
    process.env.ADMIN_EMAIL || 'admin@chardham.in',
    hash,
    'Char Dham Admin'
  );
  console.log('✅ Admin user seeded');
}

// Seed packages if not exists
const pkgCount = db.prepare('SELECT COUNT(*) as c FROM packages').get();
if (pkgCount.c === 0) {
  const insertPkg = db.prepare(`
    INSERT INTO packages (slug, name, duration, price, description, highlights)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  [
    ['do-dham', 'Do Dham Yatra', '7 Days / 6 Nights', 18999,
      'Kedarnath & Badrinath — the two most celebrated dhams in a compact spiritual circuit.',
      JSON.stringify(['Kedarnath darshan','Badrinath darshan','All meals','Private transport','Expert guide'])
    ],
    ['char-dham', 'Char Dham Yatra', '12 Days / 11 Nights', 32999,
      'The complete sacred circuit — all four dhams.',
      JSON.stringify(['All 4 dhams','Premium stays','All meals + prasad','Luxury transfers','Pujari service','Travel insurance'])
    ],
    ['luxury-char-dham', 'Luxury Char Dham', '14 Days / 13 Nights', 78999,
      'Experience the divine in supreme comfort — helicopter, luxury camps, VIP darshan.',
      JSON.stringify(['Helicopter to Kedarnath','Luxury resorts','Gourmet sattvic cuisine','VIP darshan','Personal advisor','Photography'])
    ],
  ].forEach(p => insertPkg.run(...p));
  console.log('✅ Packages seeded');
}

// Trigger to update updated_at
db.exec(`
  CREATE TRIGGER IF NOT EXISTS update_booking_timestamp
  AFTER UPDATE ON bookings
  FOR EACH ROW
  BEGIN
    UPDATE bookings SET updated_at = CURRENT_TIMESTAMP WHERE id = OLD.id;
  END;
`);

module.exports = db;
