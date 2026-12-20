import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import { fileURLToPath } from 'node:url';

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

export function audit(user, action, module, summary, entityId = '') {
  db.prepare(`
    INSERT INTO audit_log (user_id, username, action, module, entity_id, summary, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(user?.id ?? null, user?.username ?? 'system', action, module, String(entityId ?? ''), summary, nowIso());
}
