import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';
import { parseHoldingsLedger } from './xlsx.js';
import { seedLegalCodes } from './laws.js';
import { seedGuardCodex, seedLicenseCatalog } from './guard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');
export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(ROOT, 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads', 'letters');
export const DB_PATH = path.join(DATA_DIR, 'court.db');
export const LEDGER_PATH = path.join(ROOT, 'seed', 'Riften_Holdings_Ledger.xlsx');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function nowIso() {
  return new Date().toISOString();
}

export function getSessionSecret() {
  const secretPath = path.join(DATA_DIR, 'session.secret');
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (fs.existsSync(secretPath)) return fs.readFileSync(secretPath, 'utf8').trim();
  const secret = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(secretPath, secret, { mode: 0o600 });
  return secret;
}

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      character_name TEXT DEFAULT '',
      role TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      last_login TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      sid TEXT PRIMARY KEY,
      sess TEXT NOT NULL,
      expired INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS invites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL,
      note TEXT DEFAULT '',
      created_by INTEGER,
      expires_at TEXT,
      max_uses INTEGER NOT NULL DEFAULT 1,
      uses INTEGER NOT NULL DEFAULT 0,
      revoked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS holdings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hold TEXT NOT NULL,
      district TEXT DEFAULT '',
      name TEXT NOT NULL,
      former_names TEXT DEFAULT '',
      class TEXT DEFAULT '',
      owner TEXT DEFAULT '',
      previous_owners TEXT DEFAULT '',
      safe_no TEXT DEFAULT '',
      safe_status TEXT DEFAULT '',
      rent_status TEXT DEFAULT 'Not recorded',
      rent_amount INTEGER,
      rent_last_paid TEXT DEFAULT '',
      description TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rent_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      holding_id INTEGER NOT NULL REFERENCES holdings(id) ON DELETE CASCADE,
      amount INTEGER NOT NULL,
      paid_on TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'payment',
      notes TEXT DEFAULT '',
      receipt_code TEXT NOT NULL,
      recorded_by INTEGER,
      recorded_by_name TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS people (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      notes TEXT DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS offices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tier INTEGER NOT NULL,
      tier_name TEXT NOT NULL,
      title TEXT NOT NULL,
      sort_order INTEGER NOT NULL,
      vacant INTEGER NOT NULL DEFAULT 0,
      unofficial INTEGER NOT NULL DEFAULT 0,
      public_visible INTEGER NOT NULL DEFAULT 1,
      notes TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS office_holders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      office_id INTEGER NOT NULL REFERENCES offices(id) ON DELETE CASCADE,
      person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      notes TEXT DEFAULT '',
      UNIQUE(office_id, person_id)
    );

    CREATE TABLE IF NOT EXISTS wages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      office_id INTEGER REFERENCES offices(id) ON DELETE SET NULL,
      person_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
      amount INTEGER NOT NULL DEFAULT 0,
      pay_cycle TEXT NOT NULL DEFAULT 'monthly',
      bonus INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'unpaid',
      notes TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payroll_payouts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      wage_id INTEGER REFERENCES wages(id) ON DELETE SET NULL,
      person_name TEXT NOT NULL,
      office_title TEXT DEFAULT '',
      amount INTEGER NOT NULL,
      paid_on TEXT NOT NULL,
      paid_by INTEGER,
      paid_by_name TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'units',
      location TEXT NOT NULL DEFAULT 'Riften',
      low_stock_threshold REAL NOT NULL DEFAULT 0,
      custodian TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS material_txns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      material_id INTEGER NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
      delta REAL NOT NULL,
      quantity_after REAL NOT NULL,
      reason TEXT DEFAULT '',
      user_id INTEGER,
      username TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS trade_deals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      partner TEXT NOT NULL,
      deal_type TEXT NOT NULL,
      goods_terms TEXT DEFAULT '',
      gold_terms TEXT DEFAULT '',
      gold_amount INTEGER NOT NULL DEFAULT 0,
      recurring INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Proposed',
      start_date TEXT DEFAULT '',
      end_date TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS laws (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Proposed',
      issuer TEXT DEFAULT '',
      effective_date TEXT DEFAULT '',
      body TEXT DEFAULT '',
      visibility TEXT NOT NULL DEFAULT 'public',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS legal_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      short_title TEXT NOT NULL,
      subtitle TEXT DEFAULT '',
      issuer TEXT DEFAULT '',
      established TEXT DEFAULT '',
      preamble TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS legal_sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_id INTEGER NOT NULL REFERENCES legal_codes(id) ON DELETE CASCADE,
      parent_id INTEGER REFERENCES legal_sections(id) ON DELETE SET NULL,
      article TEXT DEFAULT '',
      section_number TEXT DEFAULT '',
      title TEXT NOT NULL,
      body TEXT DEFAULT '',
      category TEXT DEFAULT '',
      classification TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      search_text TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS license_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      code_ref TEXT DEFAULT '',
      description TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS licenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      holder_name TEXT NOT NULL,
      permit_type TEXT NOT NULL,
      license_type_slug TEXT DEFAULT '',
      location TEXT DEFAULT '',
      granted_by TEXT DEFAULT '',
      granted_on TEXT DEFAULT '',
      expires_on TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Active',
      visibility TEXT NOT NULL DEFAULT 'court',
      conditions TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS guard_codex (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'awaiting_source',
      source_note TEXT DEFAULT '',
      body TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS medals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT DEFAULT '',
      rank_order INTEGER NOT NULL DEFAULT 0,
      class_name TEXT DEFAULT '',
      grade TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS medal_awards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      medal_id INTEGER NOT NULL REFERENCES medals(id) ON DELETE CASCADE,
      person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      awarded_on TEXT DEFAULT '',
      awarded_by TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      rank_at_award TEXT DEFAULT '',
      reason TEXT DEFAULT '',
      posthumous INTEGER NOT NULL DEFAULT 0,
      clasp TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS oaths (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      oath_type TEXT NOT NULL,
      sworn_on TEXT DEFAULT '',
      witness TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      oath_text_id INTEGER,
      visibility TEXT DEFAULT 'court',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS letters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      sender TEXT DEFAULT '',
      recipient TEXT DEFAULT '',
      ingame_date TEXT DEFAULT '',
      category TEXT DEFAULT '',
      tags TEXT DEFAULT '',
      visibility TEXT NOT NULL DEFAULT 'court',
      transcription TEXT DEFAULT '',
      uploaded_by INTEGER,
      uploaded_by_name TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS letter_pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      letter_id INTEGER NOT NULL REFERENCES letters(id) ON DELETE CASCADE,
      page_index INTEGER NOT NULL,
      filename TEXT NOT NULL,
      mime TEXT NOT NULL,
      original_name TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      pinned INTEGER NOT NULL DEFAULT 0,
      visibility TEXT NOT NULL DEFAULT 'public',
      holding_ref TEXT DEFAULT '',
      posted_on TEXT DEFAULT '',
      ingame_date TEXT DEFAULT '',
      created_by INTEGER,
      created_by_name TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT DEFAULT '',
      action TEXT NOT NULL,
      module TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

export function audit(user, action, module, summary, entityId = '') {
  db.prepare(`
    INSERT INTO audit_log (user_id, username, action, module, entity_id, summary, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(user?.id ?? null, user?.username ?? 'system', action, module, String(entityId ?? ''), summary, nowIso());
}

function upsertPerson(name, notes = '') {
  const existing = db.prepare('SELECT id FROM people WHERE name = ?').get(name);
  if (existing) return existing.id;
  const info = db.prepare('INSERT INTO people (name, notes) VALUES (?, ?)').run(name, notes);
  return Number(info.lastInsertRowid);
}

function seedUsers() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (count > 0) return false;

  const created = nowIso();
  const insert = db.prepare(`
    INSERT INTO users (username, password_hash, display_name, character_name, role, active, created_at)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `);

  const accounts = [
    {
      username: 'kelrune',
      password: 'KeepOath-Kelrune-2026',
      display_name: 'Head Steward Kelrune',
      character_name: 'Kelrune',
      role: 'head_steward',
    },
    {
      username: 'yulius',
      password: 'KeepOath-Yulius-2026',
      display_name: 'Jarl Yulius Fairir',
      character_name: 'Yulius Fairir',
      role: 'jarl',
    },
  ];

  for (const account of accounts) {
    insert.run(
      account.username,
      bcrypt.hashSync(account.password, 12),
      account.display_name,
      account.character_name,
      account.role,
      created,
    );
  }
  return true;
}

function seedHoldings() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM holdings').get().n;
  if (count > 0) return 0;
  if (!fs.existsSync(LEDGER_PATH)) {
    throw new Error(`Holdings ledger not found at ${LEDGER_PATH}`);
  }
  const { holdings } = parseHoldingsLedger(LEDGER_PATH);
  if (!holdings.length) throw new Error('Holdings ledger parsed, but no named properties were found');

  const insert = db.prepare(`
    INSERT INTO holdings (
      hold, district, name, former_names, class, owner, previous_owners,
      safe_no, safe_status, rent_status, rent_amount, rent_last_paid,
      description, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const ts = nowIso();
  const tx = db.transaction((rows) => {
    for (const row of rows) {
      insert.run(
        row.hold,
        row.district,
        row.name,
        row.former_names,
        row.class,
        row.owner,
        row.previous_owners,
        row.safe_no,
        row.safe_status,
        row.rent_status || 'Not recorded',
        null,
        row.rent_last_paid,
        row.description,
        row.notes,
        ts,
        ts,
      );
    }
  });
  tx(holdings);
  audit(null, 'seed', 'holdings', `Seeded ${holdings.length} holdings from Riften_Holdings_Ledger.xlsx`);
  return holdings.length;
}

function seedNotices() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM notices').get().n;
  if (count > 0) return;
  const ts = nowIso();
  db.prepare(`
    INSERT INTO notices (title, body, pinned, visibility, posted_on, created_by_name, created_at)
    VALUES (?, ?, 1, 'public', ?, 'Chancery', ?)
  `).run(
    'The Chancery ledger is open',
    'By order of the Head Steward, the Court of the Rift now keeps its holdings, oaths, and missives in this chancery. Change your seal-password after first entry.',
    ts.slice(0, 10),
    ts,
  );

  if (!fs.existsSync(LEDGER_PATH)) return;
  const { notices } = parseHoldingsLedger(LEDGER_PATH);
  const insert = db.prepare(`
    INSERT INTO notices (title, body, pinned, visibility, holding_ref, posted_on, ingame_date, created_by_name, created_at)
    VALUES (?, ?, 0, 'court', ?, ?, ?, 'Kelrune''s Ledger', ?)
  `);
  for (const notice of notices) {
    insert.run(
      notice.holding ? `Holding notice: ${notice.holding}` : 'Holding notice',
      notice.body,
      notice.holding,
      notice.posted_on,
      notice.ingame_date,
      ts,
    );
  }
}

function seedRoster() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM offices').get().n;
  if (count > 0) return;

  const roster = [
    { tier: 1, tier_name: 'I. The Jarl', title: 'Jarl', holders: ['Yulius Fairir'] },
    { tier: 2, tier_name: 'II. The High Court', title: 'Head Steward', holders: ['Kelrune'] },
    { tier: 2, tier_name: 'II. The High Court', title: 'Lady Regent', holders: ['Yavara Veloth'], notes: 'Named in The Code of the Rift as Lady Regent of the Hold. Source text styles the office “Lady Reagent”.' },
    { tier: 2, tier_name: 'II. The High Court', title: 'Housecarl', holders: ['Yavara Veloth'] },
    { tier: 2, tier_name: 'II. The High Court', title: 'Lord Commander', holders: ['Alveric Strake'] },
    { tier: 3, tier_name: 'III. Officers of the Court', title: 'Vice Commander', holders: ["Za'khar the Moonstruck"] },
    { tier: 3, tier_name: 'III. Officers of the Court', title: 'Court Spymaster', holders: ['Elorazz'], public_visible: 0 },
    { tier: 3, tier_name: 'III. Officers of the Court', title: "Thane of Riften", holders: [], vacant: 1, notes: 'Vacant / TBD' },
    { tier: 3, tier_name: 'III. Officers of the Court', title: "Thane of Shor's Stone", holders: [], vacant: 1, notes: 'Vacant / TBD' },
    { tier: 3, tier_name: 'III. Officers of the Court', title: 'Thane of Ivarstead', holders: [], vacant: 1, notes: 'Vacant / TBD' },
    { tier: 3, tier_name: 'III. Officers of the Court', title: 'Court Wizard / Enchanter', holders: ['Dagoth Vorayn'], unofficial: 1, notes: 'Unofficial appointment' },
    { tier: 3, tier_name: 'III. Officers of the Court', title: 'Keeper of Oaths', holders: [], vacant: 1, notes: 'Vacant / TBD' },
    { tier: 3, tier_name: 'III. Officers of the Court', title: 'Steward', holders: ['Tristan Penrose', 'Snuffles', 'Strips'] },
    { tier: 4, tier_name: 'IV. Masters of the Court', title: 'Master of the Forge', holders: ['Patrick Vauclair'], notes: 'Blacksmith, Prospector & Charcoal. Master: Patrick Vauclair.' },
    { tier: 4, tier_name: 'IV. Masters of the Court', title: 'Court Smith', holders: ['Torvald Nightbane'], notes: 'Serves the Forge under the Master of the Forge.' },
    { tier: 4, tier_name: 'IV. Masters of the Court', title: 'Court Alchemist', holders: ['Tristan Penrose'] },
    { tier: 4, tier_name: 'IV. Masters of the Court', title: 'Court Huntsman', holders: ['Zabrah'] },
    { tier: 4, tier_name: 'IV. Masters of the Court', title: 'Court Tailor', holders: ['Kelrune'] },
    { tier: 4, tier_name: 'IV. Masters of the Court', title: 'Court Chef', holders: [], vacant: 1, notes: 'Vacant / TBD' },
    { tier: 4, tier_name: 'IV. Masters of the Court', title: 'Court Bard', holders: [], vacant: 1, notes: 'Vacant / TBD' },
    { tier: 5, tier_name: 'V. The Guard', title: 'High Commander', holders: ['Alveric Strake'], notes: 'Official Guard rank. Court style: Lord Commander.' },
    { tier: 5, tier_name: 'V. The Guard', title: 'Vice Commander', holders: ["Za'khar the Moonstruck"], notes: 'Official Guard rank; principal deputy to the High Commander.' },
    { tier: 5, tier_name: 'V. The Guard', title: 'Captain', holders: [], vacant: 1, notes: 'Substantive Guard rank. A Captain leading a Division is Marshal-Captain; a Captain leading a Company is Warden-Captain.' },
    { tier: 5, tier_name: 'V. The Guard', title: 'Lieutenant', holders: [], vacant: 1 },
    { tier: 5, tier_name: 'V. The Guard', title: 'Sergeant-Major', holders: [], vacant: 1 },
    { tier: 5, tier_name: 'V. The Guard', title: 'Sergeant', holders: [], vacant: 1 },
    { tier: 5, tier_name: 'V. The Guard', title: 'Man-at-Arms', holders: [], vacant: 1 },
    { tier: 5, tier_name: 'V. The Guard', title: 'Guardsman', holders: [], vacant: 1 },
    { tier: 5, tier_name: 'V. The Guard', title: 'Recruit', holders: [], vacant: 1 },
    { tier: 5, tier_name: 'V. The Guard', title: 'Marshal-Captain, Judicial and Investigations Division', holders: [], vacant: 1, notes: 'Command appointment, not a separate substantive rank.' },
    { tier: 5, tier_name: 'V. The Guard', title: 'Marshal-Captain, Jarlsguard Division', holders: [], vacant: 1, notes: 'Command appointment, not a separate substantive rank.' },
    { tier: 5, tier_name: 'V. The Guard', title: 'Warden-Captain, Infantry Company', holders: [], vacant: 1, notes: 'Command appointment, not a separate substantive rank.' },
    { tier: 5, tier_name: 'V. The Guard', title: 'Warden-Captain, Archery Company', holders: [], vacant: 1, notes: 'Command appointment, not a separate substantive rank.' },
    { tier: 5, tier_name: 'V. The Guard', title: 'Warden-Captain, Battlemage Company', holders: [], vacant: 1, notes: 'Command appointment, not a separate substantive rank.' },
    { tier: 5, tier_name: 'V. The Guard', title: 'Quartermaster', holders: [], vacant: 1, notes: 'Career noncommissioned appointment, not a separate commissioned rank.' },
  ];

  const insertOffice = db.prepare(`
    INSERT INTO offices (tier, tier_name, title, sort_order, vacant, unofficial, public_visible, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertHolder = db.prepare('INSERT INTO office_holders (office_id, person_id, notes) VALUES (?, ?, ?)');
  const insertWage = db.prepare(`
    INSERT INTO wages (office_id, person_id, amount, pay_cycle, bonus, status, notes, updated_at)
    VALUES (?, ?, 0, 'monthly', 0, 'unpaid', '', ?)
  `);

  const ts = nowIso();
  const tx = db.transaction(() => {
    roster.forEach((office, index) => {
      const info = insertOffice.run(
        office.tier,
        office.tier_name,
        office.title,
        index + 1,
        office.vacant ? 1 : 0,
        office.unofficial ? 1 : 0,
        office.public_visible === 0 ? 0 : 1,
        office.notes || '',
      );
      const officeId = Number(info.lastInsertRowid);
      for (const holder of office.holders) {
        const personId = upsertPerson(holder);
        const holderNotes = office.title === 'Master of the Forge' ? 'Master' : '';
        insertHolder.run(officeId, personId, holderNotes);
        insertWage.run(officeId, personId, ts);
      }
    });
  });
  tx();
  audit(null, 'seed', 'roster', 'Seeded the Court of the Rift hierarchy');
}

export function seedIfEmpty() {
  initSchema();
  const createdUsers = seedUsers();
  const holdingCount = seedHoldings();
  seedRoster();
  seedNotices();
  seedLegalCodes(db, audit);
  seedLicenseCatalog(db);
  seedGuardCodex(db);
  if (createdUsers) {
    db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('first_run', nowIso());
  }
  return { createdUsers, holdingCount };
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    display_name: row.display_name,
    character_name: row.character_name,
    role: row.role,
    active: !!row.active,
    created_at: row.created_at,
    last_login: row.last_login,
  };
}
