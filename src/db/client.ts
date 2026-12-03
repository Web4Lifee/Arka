import { openDatabaseSync } from 'expo-sqlite';

export const db = openDatabaseSync('arka.db');

const migrations: string[] = [
  `
  CREATE TABLE people (
    id TEXT PRIMARY KEY NOT NULL,
    first_name TEXT NOT NULL,
    father_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE tickets (
    number INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT NOT NULL UNIQUE,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('annual', 'payment')),
    season INTEGER NOT NULL,
    amount_cents INTEGER NOT NULL,
    due_cents INTEGER,
    reasons TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL CHECK (status IN ('paid', 'unpaid')),
    note TEXT,
    created_at TEXT NOT NULL,
    paid_at TEXT
  );
  CREATE INDEX tickets_person ON tickets(person_id);
  CREATE INDEX tickets_season ON tickets(season);

  CREATE TABLE seasons (
    year INTEGER PRIMARY KEY NOT NULL,
    month INTEGER NOT NULL,
    started_at TEXT NOT NULL
  );

  CREATE TABLE skipped_annual (
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    season INTEGER NOT NULL,
    PRIMARY KEY (person_id, season)
  );

  CREATE TABLE settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );

  CREATE TABLE chat (
    id TEXT PRIMARY KEY NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    text TEXT NOT NULL,
    engine TEXT,
    proposals TEXT,
    created_at TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE meta (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  `,
  `ALTER TABLE chat ADD COLUMN charts TEXT;`,
  `
  CREATE TABLE expenses (
    id TEXT PRIMARY KEY NOT NULL,
    season INTEGER NOT NULL,
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    category TEXT NOT NULL,
    vendor TEXT NOT NULL DEFAULT '',
    note TEXT,
    spent_at TEXT NOT NULL,
    photo TEXT,
    source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'scan', 'assistant')),
    created_at TEXT NOT NULL
  );
  CREATE INDEX expenses_season ON expenses(season);
  `,
];

function migrate() {
  db.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = db.getFirstSync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < migrations.length) {
    const sql = migrations[version];
    db.withTransactionSync(() => db.execSync(sql));
    version += 1;
    db.execSync(`PRAGMA user_version = ${version}`);
  }
}

migrate();
