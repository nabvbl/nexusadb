import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire(import.meta.url)

export interface SqliteStatement {
  get(...params: unknown[]): unknown
  all(...params: unknown[]): unknown[]
  run(...params: unknown[]): { changes?: number | bigint; lastInsertRowid?: number | bigint }
}

export interface SqliteDatabase {
  exec(sql: string): void
  prepare(sql: string): SqliteStatement
  close(): void
}

let dbInstance: SqliteDatabase | null = null
let activeDriver: 'better-sqlite3' | 'node:sqlite' = 'better-sqlite3'

export function getActiveDbDriver(): 'better-sqlite3' | 'node:sqlite' {
  return activeDriver
}

function openSqliteConnection(dbPath: string): SqliteDatabase {
  try {
    const BetterSqlite3 = require('better-sqlite3') as new (path: string) => SqliteDatabase
    const db = new BetterSqlite3(dbPath)
    // Smoke-test to ensure native ABI matches the current runtime
    db.prepare('SELECT 1').get()
    activeDriver = 'better-sqlite3'
    return db
  } catch {
    const { DatabaseSync } = require('node:sqlite') as {
      DatabaseSync: new (path: string) => SqliteDatabase
    }
    const db = new DatabaseSync(dbPath)
    db.prepare('SELECT 1').get()
    activeDriver = 'node:sqlite'
    return db
  }
}

export function initDatabase(userDataPath: string): SqliteDatabase {
  if (dbInstance) return dbInstance

  const dbPath = userDataPath === ':memory:' ? ':memory:' : join(userDataPath, 'nexus-adb.sqlite')
  const db = openSqliteConnection(dbPath)

  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  const version = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
  if (version > 2) { db.close(); throw new Error('Database belongs to a newer NexusADB version') }
  db.exec('BEGIN IMMEDIATE')
  try {
  db.exec(`

    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      connection_type TEXT NOT NULL CHECK (connection_type IN ('usb', 'tcpip')),
      host TEXT,
      port INTEGER DEFAULT 5555,
      model TEXT,
      android_version TEXT,
      sdk_version INTEGER,
      last_connected_at TEXT
    );

    CREATE TABLE IF NOT EXISTS scrcpy_presets (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      max_size INTEGER,
      bit_rate TEXT,
      max_fps INTEGER,
      turn_screen_off INTEGER DEFAULT 0,
      stay_awake INTEGER DEFAULT 1,
      extra_flags TEXT
    );

    CREATE TABLE IF NOT EXISTS package_catalog (
      package_id TEXT PRIMARY KEY,
      list_category TEXT,
      description TEXT,
      dependencies_json TEXT,
      needed_by_json TEXT,
      removal_tier TEXT,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS snapshots (
      id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      packages_state_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS macros (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      command TEXT NOT NULL,
      category TEXT DEFAULT 'general',
      hotkey TEXT
    );

    CREATE TABLE IF NOT EXISTS action_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT,
      command TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('ok', 'error')),
      output TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `)

  db.exec(`
    CREATE TABLE IF NOT EXISTS operation_ledger (
      id TEXT PRIMARY KEY, device_id TEXT NOT NULL, kind TEXT NOT NULL,
      started_at TEXT NOT NULL, ended_at TEXT, outcome TEXT NOT NULL,
      detail TEXT
    );
    UPDATE operation_ledger SET outcome = 'unknown', ended_at = datetime('now')
      WHERE outcome = 'running';

  `)
  if (version < 2) db.exec('ALTER TABLE snapshots ADD COLUMN device_fingerprint TEXT;')
  db.exec('PRAGMA user_version = 2;')
  seedDefaults(db)
  db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    db.close()
    throw error
  }
  dbInstance = db
  return db
}

export function getDb(): SqliteDatabase {
  if (!dbInstance) {
    throw new Error('Database has not been initialized')
  }
  return dbInstance
}

export function closeDatabase(): void {
  if (dbInstance) {
    try {
      dbInstance.close()
    } finally {
      dbInstance = null
    }
  }
}

export function runInTransaction<T>(fn: (db: SqliteDatabase) => T): T {
  const db = getDb()
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn(db)
    db.exec('COMMIT')
    return result
  } catch (err) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // ignore rollback errors
    }
    throw err
  }
}

function seedDefaults(db: SqliteDatabase): void {
  const insertPreset = db.prepare(`
    INSERT OR IGNORE INTO scrcpy_presets (id, name, max_size, bit_rate, max_fps, turn_screen_off, stay_awake, extra_flags)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const defaultPresets: Array<[string, string, number | null, string, number, number, number, string | null]> = [
    ['preset-high-usb', 'High Quality USB', null, '12M', 60, 0, 1, null],
    ['preset-low-remote', 'Low-Latency Remote', 1024, '2M', 30, 0, 1, null],
    ['preset-stealth', 'Stealth Control', 1280, '4M', 30, 1, 1, null]
  ]

  for (const preset of defaultPresets) {
    insertPreset.run(...preset)
  }

  const insertMacro = db.prepare(`
    INSERT OR IGNORE INTO macros (id, name, command, category, hotkey)
    VALUES (?, ?, ?, ?, ?)
  `)

  const defaultMacros: Array<[string, string, string, string, string | null]> = [
    ['macro-wake', 'Wake Screen', 'input keyevent 224', 'power', null],
    ['macro-sleep', 'Sleep Screen', 'input keyevent 223', 'power', null],
    ['macro-power', 'Power Button', 'input keyevent 26', 'power', null],
    ['macro-stay-awake', 'Toggle Stay Awake', 'svc power stayon usb', 'system', null],
    [
      'macro-dev-opts',
      'Open Developer Options',
      'am start -a android.settings.APPLICATION_DEVELOPMENT_SETTINGS',
      'system',
      null
    ],
    ['macro-battery', 'Battery Info', 'dumpsys battery', 'system', null]
  ]

  for (const macro of defaultMacros) {
    insertMacro.run(...macro)
  }

  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)
  `)

  const defaultSettings: Array<[string, string]> = [
    ['adbPath', ''],
    ['scrcpyPath', ''],
    [
      'uadListUrl',
      'https://raw.githubusercontent.com/Universal-Debloater-Alliance/universal-android-debloater-next-generation/main/resources/assets/uad_lists.json'
    ],
    ['telemetryIntervalMs', '4000']
  ]

  for (const [key, value] of defaultSettings) {
    insertSetting.run(key, value)
  }
}
