import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
export const DB_PATH = path.resolve(DATA_DIR, 'database.sqlite');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function normalizeWaybillNo(raw: string): string {
  return String(raw || '').replace(/\s+/g, '').toUpperCase();
}

export function normalizeDriverCode(raw: string): string {
  return String(raw || '').replace(/\s+/g, '').toUpperCase();
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS drivers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      driver_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'DISABLED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      display_name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('ADMIN', 'REVIEWER')),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'DISABLED')),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS import_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      imported_by INTEGER NOT NULL,
      total_rows INTEGER NOT NULL DEFAULT 0,
      success_rows INTEGER NOT NULL DEFAULT 0,
      matched_expense_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (imported_by) REFERENCES admin_users(id)
    );

    CREATE TABLE IF NOT EXISTS imported_waybills (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      driver_code TEXT NOT NULL,
      waybill_no TEXT NOT NULL,
      import_batch_id INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (import_batch_id) REFERENCES import_batches(id)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_imported_waybills_driver_waybill
      ON imported_waybills(driver_code, waybill_no);

    CREATE TABLE IF NOT EXISTS expense_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      driver_id INTEGER NOT NULL,
      waybill_no TEXT NOT NULL,
      expense_type TEXT NOT NULL,
      expense_date TEXT NOT NULL,
      applied_amount REAL NOT NULL,
      approved_amount REAL,
      driver_remark TEXT NOT NULL DEFAULT '',
      image_urls TEXT NOT NULL DEFAULT '[]',
      image_purged INTEGER NOT NULL DEFAULT 0 CHECK(image_purged IN (0, 1)),
      image_purged_at TEXT,
      status TEXT NOT NULL DEFAULT 'PENDING_MATCH' CHECK(status IN ('PENDING_MATCH', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
      matched_at TEXT,
      reviewed_by INTEGER,
      reviewed_at TEXT,
      review_remark TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (driver_id) REFERENCES drivers(id),
      FOREIGN KEY (reviewed_by) REFERENCES admin_users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_expense_records_driver_status
      ON expense_records(driver_id, status);

    CREATE INDEX IF NOT EXISTS idx_expense_records_waybill_status
      ON expense_records(waybill_no, status);

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );
  `);

  db.prepare(
    `INSERT OR IGNORE INTO system_settings (key, value) VALUES ('require_waybill_match', 'false')`
  ).run();

  const adminCount = (db.prepare('SELECT COUNT(*) as count FROM admin_users').get() as { count: number }).count;
  if (adminCount === 0) {
    const insertAdmin = db.prepare(
      'INSERT INTO admin_users (display_name, username, password_hash, role, status) VALUES (?, ?, ?, ?, ?)'
    );
    const adminHash = bcrypt.hashSync('admin123', 10);
    const reviewerHash = bcrypt.hashSync('reviewer123', 10);
    insertAdmin.run('系統管理員', 'admin', adminHash, 'ADMIN', 'ACTIVE');
    insertAdmin.run('林審核', 'reviewer', reviewerHash, 'REVIEWER', 'ACTIVE');
  }

  const driverCount = (db.prepare('SELECT COUNT(*) as count FROM drivers').get() as { count: number }).count;
  if (driverCount === 0) {
    const insertDriver = db.prepare(
      'INSERT INTO drivers (driver_code, name, username, password_hash, status) VALUES (?, ?, ?, ?, ?)'
    );
    const driverHash = bcrypt.hashSync('driver123', 10);
    insertDriver.run('D001', '陳大文', 'driver1', driverHash, 'ACTIVE');
  }
}

export function isWaybillMatchRequired(): boolean {
  const row = db
    .prepare("SELECT value FROM system_settings WHERE key = 'require_waybill_match'")
    .get() as { value: string } | undefined;
  return row?.value === 'true';
}

export function setWaybillMatchRequired(required: boolean): void {
  db.prepare(
    `INSERT INTO system_settings (key, value, updated_at)
     VALUES ('require_waybill_match', ?, datetime('now', 'localtime'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now', 'localtime')`
  ).run(required ? 'true' : 'false');
}
