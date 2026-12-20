import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';
import {
  db, seedIfEmpty, publicUser, audit, nowIso, UPLOAD_DIR, ROOT,
} from './db.js';
import {
  rosterPayload, peoplePayload, flattenOffices, listCustomSections, getSiteSettings,
  createTier, updateTier, moveTier, deleteTier,
  createPosition, updatePosition, movePosition, deletePosition,
  updateSiteSettings, createCustomSection, updateCustomSection, moveCustomSection, deleteCustomSection,
} from './roster.js';
import { sessionMiddleware, loadUser, requireAuth, requireCheck } from './auth.js';
import {
  ROLES, ROLE_LABELS, PERMISSION_MATRIX, isAdmin, isStewardPlus, isCourtPlus,
  canSeeLetter, canSeeNotice, canSeeLaw,
} from './rbac.js';
import { searchLawbook } from './laws.js';
import { searchGuardCodex } from './guard.js';
import {
  asInt, asFloat, clean, toCsv, sendCsv, monthlyWage, makeInviteCode, receiptText,
} from './util.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const DIST = path.join(ROOT, 'dist');

seedIfEmpty();

const app = express();
app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false,
}));
app.use(express.json({ limit: '2mb' }));
app.use(sessionMiddleware());
app.use(loadUser);

const loginLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts. Wait a quarter hour and try again.' },
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 12 },
  fileFilter: (_req, file, cb) => {
    const ok = ['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype);
    cb(ok ? null : new Error('Letters must be PNG, JPG, or WebP screenshots'), ok);
  },
});

function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function requireAdmin(req, res, next) {
  return requireCheck((role) => isAdmin(role))(req, res, next);
}

function holdingById(id) {
  return db.prepare('SELECT * FROM holdings WHERE id = ?').get(id);
}

function letterVisible(user, letter) {
  return canSeeLetter(user.role, letter.visibility);
}

app.get('/healthz', (_req, res) => {
  res.status(200).json({ ok: true });
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, name: 'Court of the Rift' });
});

app.post('/api/auth/login', loginLimit, (req, res) => {
  const username = clean(req.body.username);
  const password = String(req.body.password || '');
  const user = db.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE').get(username);
  if (!user || !user.active || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Unknown seal or incorrect password' });
  }
  req.session.userId = user.id;
  db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(nowIso(), user.id);
  audit(user, 'login', 'auth', `${user.display_name} entered the chancery`);
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('court.sid');
    res.json({ ok: true });
  });
});

app.get('/api/auth/me', (req, res) => {
  res.json({ user: publicUser(req.user), roles: ROLE_LABELS });
});

app.post('/api/auth/register', loginLimit, (req, res) => {
  const code = clean(req.body.code).toUpperCase();
  const username = clean(req.body.username);
  const password = String(req.body.password || '');
  const displayName = clean(req.body.display_name) || username;
  const characterName = clean(req.body.character_name);
  if (!code || !username || password.length < 8) {
    return res.status(400).json({ error: 'Invite code, username, and a password of at least 8 characters are required' });
  }
  const invite = db.prepare('SELECT * FROM invites WHERE code = ?').get(code);
  if (!invite || invite.revoked) return res.status(400).json({ error: 'Invite code is not valid' });
  if (invite.expires_at && invite.expires_at < nowIso()) return res.status(400).json({ error: 'Invite code has expired' });
  if (invite.uses >= invite.max_uses) return res.status(400).json({ error: 'Invite code has already been used' });
  if (db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username)) {
    return res.status(400).json({ error: 'That username is already sworn to the court' });
  }
  const info = db.prepare(`
    INSERT INTO users (username, password_hash, display_name, character_name, role, active, created_at)
    VALUES (?, ?, ?, ?, ?, 1, ?)
  `).run(username, bcrypt.hashSync(password, 12), displayName, characterName, invite.role, nowIso());
  db.prepare('UPDATE invites SET uses = uses + 1 WHERE id = ?').run(invite.id);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  req.session.userId = user.id;
  audit(user, 'register', 'auth', `${user.display_name} joined as ${ROLE_LABELS[user.role]}`);
  res.json({ user: publicUser(user) });
});

app.post('/api/auth/password', requireAuth, (req, res) => {
  const current = String(req.body.current_password || '');
  const next = String(req.body.new_password || '');
  if (next.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
  if (!bcrypt.compareSync(current, req.user.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(next, 12), req.user.id);
  audit(req.user, 'password', 'auth', `${req.user.display_name} changed their password`);
  res.json({ ok: true });
});

app.get('/api/dashboard', requireAuth, (req, res) => {
  const role = req.user.role;
  const holdings = isCourtPlus(role) || isStewardPlus(role)
    ? db.prepare('SELECT rent_status, rent_amount FROM holdings').all()
    : [];
  const rentCollected = isStewardPlus(role)
    ? db.prepare('SELECT COALESCE(SUM(amount),0) AS n FROM rent_payments').get().n
    : 0;
  const wages = isStewardPlus(role) ? db.prepare('SELECT amount, bonus, pay_cycle FROM wages').all() : [];
  const monthlyWages = wages.reduce((sum, w) => sum + monthlyWage(w.amount, w.bonus, w.pay_cycle), 0);
  const tradeIncome = isStewardPlus(role)
    ? db.prepare(`SELECT COALESCE(SUM(gold_amount),0) AS n FROM trade_deals WHERE status = 'Active'`).get().n
    : 0;
  const recurringRent = holdings.reduce((sum, h) => sum + (Number(h.rent_amount) || 0), 0);
  const materials = isCourtPlus(role)
    ? db.prepare('SELECT * FROM materials WHERE quantity <= low_stock_threshold ORDER BY name').all()
    : [];
  const deals = isCourtPlus(role)
    ? db.prepare(`SELECT * FROM trade_deals WHERE status IN ('Proposed','Active') ORDER BY updated_at DESC LIMIT 6`).all()
    : [];
  const letters = db.prepare('SELECT * FROM letters ORDER BY created_at DESC LIMIT 20').all()
    .filter((letter) => letterVisible(req.user, letter))
    .slice(0, 6);
  const notices = db.prepare('SELECT * FROM notices ORDER BY pinned DESC, posted_on DESC, id DESC').all()
    .filter((n) => canSeeNotice(role, n.visibility))
    .slice(0, 8);
  const auditRows = isAdmin(role)
    ? db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 12').all()
    : [];
  const counts = {
    holdings: db.prepare('SELECT COUNT(*) AS n FROM holdings').get().n,
    overdue: db.prepare(`SELECT COUNT(*) AS n FROM holdings WHERE rent_status = 'Overdue'`).get().n,
    due: db.prepare(`SELECT COUNT(*) AS n FROM holdings WHERE rent_status = 'Due'`).get().n,
    vacant: db.prepare(`SELECT COUNT(*) AS n FROM holdings WHERE rent_status = 'Vacant'`).get().n,
    laws: db.prepare('SELECT COUNT(*) AS n FROM legal_sections').get().n,
  };
  res.json({
    settings: getSiteSettings(),
    custom_sections: listCustomSections('dashboard'),
    counts,
    treasury: isStewardPlus(role) ? {
      recurring_rent: recurringRent,
      rent_collected: rentCollected,
      trade_income: tradeIncome,
      monthly_wages: monthlyWages,
      net: recurringRent + tradeIncome - monthlyWages,
    } : null,
    low_stock: materials,
    deals,
    letters,
    notices,
    audit: auditRows,
  });
});

app.get('/api/holdings', requireAuth, requireCheck((role) => isCourtPlus(role)), (req, res) => {
  const { hold, class: klass, rent_status: rentStatus, q } = req.query;
  const clauses = [];
  const params = [];
  if (hold) { clauses.push('hold = ?'); params.push(hold); }
  if (klass) { clauses.push('class = ?'); params.push(klass); }
  if (rentStatus) { clauses.push('rent_status = ?'); params.push(rentStatus); }
  if (q) {
    clauses.push('(name LIKE ? OR owner LIKE ? OR district LIKE ? OR notes LIKE ? OR former_names LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like, like);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT * FROM holdings ${where} ORDER BY hold, district, name`).all(...params);
  res.json({ holdings: rows });
});

app.get('/api/holdings/export.csv', requireAuth, requireCheck((role) => isStewardPlus(role)), (_req, res) => {
  const rows = db.prepare('SELECT * FROM holdings ORDER BY hold, name').all();
  sendCsv(res, 'riften-holdings.csv', toCsv(rows, [
    { key: 'hold', label: 'Hold' }, { key: 'district', label: 'District' }, { key: 'name', label: 'Holding' },
    { key: 'former_names', label: 'Former Names' }, { key: 'class', label: 'Class' }, { key: 'owner', label: 'Owner' },
    { key: 'previous_owners', label: 'Previous Owners' }, { key: 'safe_no', label: 'Safe No' },
    { key: 'safe_status', label: 'Safe Status' }, { key: 'rent_status', label: 'Rent Status' },
    { key: 'rent_amount', label: 'Rent Amount' }, { key: 'rent_last_paid', label: 'Rent Last Paid' },
    { key: 'description', label: 'Description' }, { key: 'notes', label: 'Notes' },
  ]));
});

app.get('/api/holdings/:id', requireAuth, requireCheck((role) => isCourtPlus(role)), (req, res) => {
  const holding = holdingById(req.params.id);
  if (!holding) return res.status(404).json({ error: 'Holding not found' });
  const payments = db.prepare('SELECT * FROM rent_payments WHERE holding_id = ? ORDER BY paid_on DESC, id DESC').all(holding.id);
  res.json({ holding, payments });
});

app.post('/api/holdings', requireAuth, requireCheck((role) => isStewardPlus(role)), (req, res) => {
  const ts = nowIso();
  const info = db.prepare(`
    INSERT INTO holdings (hold, district, name, former_names, class, owner, previous_owners, safe_no, safe_status,
      rent_status, rent_amount, rent_last_paid, description, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    clean(req.body.hold) || 'Riften', clean(req.body.district), clean(req.body.name), clean(req.body.former_names),
    clean(req.body.class), clean(req.body.owner), clean(req.body.previous_owners), clean(req.body.safe_no),
    clean(req.body.safe_status) || 'None', clean(req.body.rent_status) || 'Not recorded',
    req.body.rent_amount === '' || req.body.rent_amount == null ? null : asInt(req.body.rent_amount),
    clean(req.body.rent_last_paid), clean(req.body.description), clean(req.body.notes), ts, ts,
  );
  audit(req.user, 'create', 'holdings', `Added holding ${clean(req.body.name)}`, info.lastInsertRowid);
  res.json({ holding: holdingById(info.lastInsertRowid) });
});

app.put('/api/holdings/:id', requireAuth, requireCheck((role) => isStewardPlus(role)), (req, res) => {
  const holding = holdingById(req.params.id);
  if (!holding) return res.status(404).json({ error: 'Holding not found' });
  db.prepare(`
    UPDATE holdings SET hold=?, district=?, name=?, former_names=?, class=?, owner=?, previous_owners=?,
      safe_no=?, safe_status=?, rent_status=?, rent_amount=?, rent_last_paid=?, description=?, notes=?, updated_at=?
    WHERE id=?
  `).run(
    clean(req.body.hold), clean(req.body.district), clean(req.body.name), clean(req.body.former_names),
    clean(req.body.class), clean(req.body.owner), clean(req.body.previous_owners), clean(req.body.safe_no),
    clean(req.body.safe_status), clean(req.body.rent_status),
    req.body.rent_amount === '' || req.body.rent_amount == null ? null : asInt(req.body.rent_amount),
    clean(req.body.rent_last_paid), clean(req.body.description), clean(req.body.notes), nowIso(), holding.id,
  );
  audit(req.user, 'update', 'holdings', `Updated holding ${clean(req.body.name) || holding.name}`, holding.id);
  res.json({ holding: holdingById(holding.id) });
});

app.delete('/api/holdings/:id', requireAuth, requireAdmin, (req, res) => {
  const holding = holdingById(req.params.id);
  if (!holding) return res.status(404).json({ error: 'Holding not found' });
  db.prepare('DELETE FROM holdings WHERE id = ?').run(holding.id);
  audit(req.user, 'delete', 'holdings', `Deleted holding ${holding.name}`, holding.id);
  res.json({ ok: true });
});

app.post('/api/holdings/:id/payments', requireAuth, requireCheck((role) => isStewardPlus(role)), (req, res) => {
  const holding = holdingById(req.params.id);
  if (!holding) return res.status(404).json({ error: 'Holding not found' });
  const amount = asInt(req.body.amount);
  if (amount <= 0) return res.status(400).json({ error: 'Payment amount must be greater than zero' });
  const paidOn = clean(req.body.paid_on) || nowIso().slice(0, 10);
  const kind = ['payment', 'partial', 'overpayment'].includes(req.body.kind) ? req.body.kind : 'payment';
  const receipt = `RIFT-${holding.id}-${Date.now().toString(36).toUpperCase()}`;
  const info = db.prepare(`
    INSERT INTO rent_payments (holding_id, amount, paid_on, kind, notes, receipt_code, recorded_by, recorded_by_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(holding.id, amount, paidOn, kind, clean(req.body.notes), receipt, req.user.id, req.user.display_name, nowIso());
  const nextStatus = kind === 'partial' ? 'Due' : 'Paid';
  db.prepare('UPDATE holdings SET rent_status = ?, rent_last_paid = ?, updated_at = ? WHERE id = ?')
    .run(clean(req.body.rent_status) || nextStatus, paidOn, nowIso(), holding.id);
  const payment = db.prepare('SELECT * FROM rent_payments WHERE id = ?').get(info.lastInsertRowid);
  const updated = holdingById(holding.id);
  audit(req.user, 'payment', 'holdings', `Recorded ${amount} septims for ${holding.name}`, holding.id);
  res.json({
    payment,
    holding: updated,
    receipt: receiptText({ holding: updated, payment, recorder: req.user.display_name }),
  });
});

app.get('/api/payments/:id/receipt', requireAuth, requireCheck((role) => isStewardPlus(role)), (req, res) => {
  const payment = db.prepare('SELECT * FROM rent_payments WHERE id = ?').get(req.params.id);
  if (!payment) return res.status(404).json({ error: 'Payment not found' });
  const holding = holdingById(payment.holding_id);
  res.json({ receipt: receiptText({ holding, payment, recorder: payment.recorded_by_name }) });
});

app.get('/api/safes', requireAuth, requireCheck((role) => isCourtPlus(role)), (_req, res) => {
  const holdings = db.prepare(`SELECT id, name, owner, safe_no, safe_status FROM holdings WHERE safe_no != ''`).all();
  const bySafe = Object.fromEntries(holdings.map((h) => [String(h.safe_no), h]));
  const safes = Array.from({ length: 21 }, (_, i) => {
    const n = String(i + 1);
    const holding = bySafe[n];
    return {
      safe_no: i + 1,
      row: i < 7 ? 'Businesses' : i < 14 ? 'Manors' : 'Houses',
      holding: holding?.name || 'Open',
      owner: holding?.owner || '',
      status: holding ? holding.safe_status : 'Open',
      holding_id: holding?.id || null,
    };
  });
  res.json({ safes });
});

app.get('/api/site', (_req, res) => {
  res.json({ settings: getSiteSettings() });
});

app.get('/api/site-settings', requireAuth, (_req, res) => {
  res.json({ settings: getSiteSettings(), sections: listCustomSections() });
});

app.put('/api/site-settings', requireAuth, requireAdmin, (req, res) => {
  const settings = updateSiteSettings(req.body || {});
  audit(req.user, 'update', 'site', 'Updated chancery identity and site settings');
  res.json({ settings });
});

app.get('/api/custom-sections', requireAuth, (req, res) => {
  res.json({ sections: listCustomSections(clean(req.query.placement) || undefined) });
});

app.post('/api/custom-sections', requireAuth, requireAdmin, (req, res) => {
  if (!clean(req.body.title)) return res.status(400).json({ error: 'Section title is required' });
  const section = createCustomSection(req.body);
  audit(req.user, 'create', 'site', `Added custom section ${section.title}`, section.id);
  res.json({ section });
});

app.put('/api/custom-sections/:id', requireAuth, requireAdmin, (req, res) => {
  const section = updateCustomSection(req.params.id, req.body || {});
  if (!section) return res.status(404).json({ error: 'Custom section not found' });
  audit(req.user, 'update', 'site', `Updated custom section ${section.title}`, section.id);
  res.json({ section });
});

app.post('/api/custom-sections/:id/reorder', requireAuth, requireAdmin, (req, res) => {
  const section = moveCustomSection(req.params.id, clean(req.body.direction) || 'down');
  if (!section) return res.status(404).json({ error: 'Custom section not found' });
  audit(req.user, 'reorder', 'site', `Reordered custom section ${section.title}`, section.id);
  res.json({ section });
});

app.delete('/api/custom-sections/:id', requireAuth, requireAdmin, (req, res) => {
  const section = deleteCustomSection(req.params.id);
  if (!section) return res.status(404).json({ error: 'Custom section not found' });
  audit(req.user, 'delete', 'site', `Removed custom section ${section.title}`, section.id);
  res.json({ ok: true });
});

app.get('/api/roster', requireAuth, (req, res) => {
  const tiers = rosterPayload();
  res.json({
    tiers,
    offices: flattenOffices(tiers),
    people: peoplePayload(req.user.role),
    custom_sections: listCustomSections('roster'),
    settings: getSiteSettings(),
  });
});

app.post('/api/roster/tiers', requireAuth, requireAdmin, (req, res) => {
  if (!clean(req.body.title)) return res.status(400).json({ error: 'Tier title is required' });
  const tier = createTier(req.body);
  audit(req.user, 'create', 'roster', `Added court tier ${tier.numeral}. ${tier.title}`, tier.id);
  res.json({ tier });
});

app.put('/api/roster/tiers/:id', requireAuth, requireAdmin, (req, res) => {
  const tier = updateTier(req.params.id, req.body || {});
  if (!tier) return res.status(404).json({ error: 'Tier not found' });
  audit(req.user, 'update', 'roster', `Updated court tier ${tier.numeral}. ${tier.title}`, tier.id);
  res.json({ tier });
});

app.post('/api/roster/tiers/:id/reorder', requireAuth, requireAdmin, (req, res) => {
  const tier = moveTier(req.params.id, clean(req.body.direction) || 'down');
  if (!tier) return res.status(404).json({ error: 'Tier not found' });
  audit(req.user, 'reorder', 'roster', `Moved court tier ${tier.numeral}. ${tier.title} ${clean(req.body.direction) || 'down'}`, tier.id);
  res.json({ tier });
});

app.delete('/api/roster/tiers/:id', requireAuth, requireAdmin, (req, res) => {
  const result = deleteTier(req.params.id, {
    reassign_to_tier_id: req.body?.reassign_to_tier_id || req.query.reassign_to_tier_id,
    remove_positions: req.body?.remove_positions || req.query.remove_positions === '1',
  });
  if (!result.ok) return res.status(result.status || 400).json({ error: result.error });
  audit(req.user, 'delete', 'roster', `Removed court tier ${result.tier.numeral}. ${result.tier.title}`, result.tier.id);
  res.json({ ok: true });
});

app.post('/api/roster/positions', requireAuth, requireAdmin, (req, res) => {
  if (!clean(req.body.title)) return res.status(400).json({ error: 'Position title is required' });
  const result = createPosition(req.body);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  audit(req.user, 'create', 'roster', `Added court position ${result.position.title}`, result.position.id);
  res.json(result);
});

app.put('/api/roster/positions/:id', requireAuth, requireAdmin, (req, res) => {
  const result = updatePosition(req.params.id, req.body || {});
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  audit(req.user, 'update', 'roster', `Updated court position ${result.position.title}`, result.position.id);
  res.json(result);
});

app.post('/api/roster/positions/:id/reorder', requireAuth, requireAdmin, (req, res) => {
  const result = movePosition(req.params.id, req.body || {});
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  audit(req.user, 'reorder', 'roster', `Moved court position ${result.position.title}`, result.position.id);
  res.json(result);
});

app.delete('/api/roster/positions/:id', requireAuth, requireAdmin, (req, res) => {
  const result = deletePosition(req.params.id);
  if (result.error) return res.status(result.status || 400).json({ error: result.error });
  audit(req.user, 'delete', 'roster', `Removed court position ${result.position.title}`, result.position.id);
  res.json({ ok: true });
});

app.put('/api/people/:id', requireAuth, requireAdmin, (req, res) => {
  const person = db.prepare('SELECT * FROM people WHERE id = ?').get(req.params.id);
  if (!person) return res.status(404).json({ error: 'Person not found' });
  db.prepare('UPDATE people SET name=?, notes=?, active=? WHERE id=?')
    .run(clean(req.body.name) || person.name, clean(req.body.notes), req.body.active === false ? 0 : 1, person.id);
  audit(req.user, 'update', 'roster', `Updated court member ${clean(req.body.name) || person.name}`, person.id);
  res.json({ person: db.prepare('SELECT * FROM people WHERE id = ?').get(person.id) });
});

app.get('/api/wages', requireAuth, requireCheck((role) => isStewardPlus(role)), (_req, res) => {
  const wages = db.prepare(`
    SELECT w.*,
      COALESCE(cp.title, o.title) AS office_title,
      COALESCE(ct.numeral || '. ' || ct.title, o.tier_name) AS tier_name,
      p.name AS person_name
    FROM wages w
    LEFT JOIN court_positions cp ON cp.id = w.position_id
    LEFT JOIN court_tiers ct ON ct.id = cp.tier_id
    LEFT JOIN offices o ON o.id = w.office_id
    LEFT JOIN people p ON p.id = w.person_id
    ORDER BY COALESCE(ct.sort_order, o.tier, 99), COALESCE(cp.sort_order, o.sort_order, 99), p.name
  `).all();
  const payouts = db.prepare('SELECT * FROM payroll_payouts ORDER BY paid_on DESC, id DESC LIMIT 100').all();
  res.json({ wages, payouts });
});

app.get('/api/wages/export.csv', requireAuth, requireCheck((role) => isStewardPlus(role)), (_req, res) => {
  const rows = db.prepare(`
    SELECT w.*, COALESCE(cp.title, o.title) AS office_title, p.name AS person_name
    FROM wages w
    LEFT JOIN court_positions cp ON cp.id = w.position_id
    LEFT JOIN offices o ON o.id = w.office_id
    LEFT JOIN people p ON p.id = w.person_id
  `).all();
  sendCsv(res, 'riften-wages.csv', toCsv(rows, [
    { key: 'person_name', label: 'Name' }, { key: 'office_title', label: 'Office' },
    { key: 'amount', label: 'Salary' }, { key: 'pay_cycle', label: 'Cycle' }, { key: 'bonus', label: 'Bonus' },
    { key: 'status', label: 'Status' }, { key: 'notes', label: 'Notes' },
  ]));
});

app.put('/api/wages/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare(`
    UPDATE wages SET amount=?, pay_cycle=?, bonus=?, status=?, notes=?, updated_at=? WHERE id=?
  `).run(asInt(req.body.amount), clean(req.body.pay_cycle) || 'monthly', asInt(req.body.bonus), clean(req.body.status) || 'unpaid', clean(req.body.notes), nowIso(), req.params.id);
  audit(req.user, 'update', 'wages', `Updated wage #${req.params.id}`, req.params.id);
  res.json({ ok: true });
});

app.post('/api/wages/:id/payout', requireAuth, requireAdmin, (req, res) => {
  const wage = db.prepare(`
    SELECT w.*, COALESCE(cp.title, o.title) AS office_title, p.name AS person_name
    FROM wages w
    LEFT JOIN court_positions cp ON cp.id = w.position_id
    LEFT JOIN offices o ON o.id = w.office_id
    LEFT JOIN people p ON p.id = w.person_id
    WHERE w.id = ?
  `).get(req.params.id);
  if (!wage) return res.status(404).json({ error: 'Wage record not found' });
  const amount = asInt(req.body.amount, wage.amount + wage.bonus);
  db.prepare(`
    INSERT INTO payroll_payouts (wage_id, person_name, office_title, amount, paid_on, paid_by, paid_by_name, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(wage.id, wage.person_name || 'Unknown', wage.office_title || '', amount, clean(req.body.paid_on) || nowIso().slice(0, 10), req.user.id, req.user.display_name, clean(req.body.notes), nowIso());
  db.prepare(`UPDATE wages SET status = 'paid', updated_at = ? WHERE id = ?`).run(nowIso(), wage.id);
  audit(req.user, 'payout', 'wages', `Paid ${amount} septims to ${wage.person_name}`, wage.id);
  res.json({ ok: true });
});

app.get('/api/materials', requireAuth, requireCheck((role) => isCourtPlus(role)), (_req, res) => {
  const materials = db.prepare('SELECT * FROM materials ORDER BY category, name').all();
  const txns = db.prepare('SELECT * FROM material_txns ORDER BY id DESC LIMIT 80').all();
  res.json({ materials, txns });
});

app.get('/api/materials/export.csv', requireAuth, requireCheck((role) => isStewardPlus(role)), (_req, res) => {
  const rows = db.prepare('SELECT * FROM materials ORDER BY name').all();
  sendCsv(res, 'riften-materials.csv', toCsv(rows, [
    { key: 'name', label: 'Material' }, { key: 'category', label: 'Category' }, { key: 'quantity', label: 'Quantity' },
    { key: 'unit', label: 'Unit' }, { key: 'location', label: 'Location' }, { key: 'low_stock_threshold', label: 'Low Stock' },
    { key: 'custodian', label: 'Custodian' }, { key: 'notes', label: 'Notes' },
  ]));
});

app.post('/api/materials', requireAuth, requireCheck((role) => isStewardPlus(role)), (req, res) => {
  const info = db.prepare(`
    INSERT INTO materials (name, category, quantity, unit, location, low_stock_threshold, custodian, notes, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(clean(req.body.name), clean(req.body.category) || 'Provisions', asFloat(req.body.quantity), clean(req.body.unit) || 'units', clean(req.body.location) || 'Riften', asFloat(req.body.low_stock_threshold), clean(req.body.custodian), clean(req.body.notes), nowIso());
  audit(req.user, 'create', 'materials', `Added material ${clean(req.body.name)}`, info.lastInsertRowid);
  res.json({ id: info.lastInsertRowid });
});

app.put('/api/materials/:id', requireAuth, requireCheck((role) => isStewardPlus(role)), (req, res) => {
  db.prepare(`
    UPDATE materials SET name=?, category=?, quantity=?, unit=?, location=?, low_stock_threshold=?, custodian=?, notes=?, updated_at=? WHERE id=?
  `).run(clean(req.body.name), clean(req.body.category), asFloat(req.body.quantity), clean(req.body.unit), clean(req.body.location), asFloat(req.body.low_stock_threshold), clean(req.body.custodian), clean(req.body.notes), nowIso(), req.params.id);
  audit(req.user, 'update', 'materials', `Updated material ${clean(req.body.name)}`, req.params.id);
  res.json({ ok: true });
});

app.delete('/api/materials/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM materials WHERE id = ?').run(req.params.id);
  audit(req.user, 'delete', 'materials', `Deleted material #${req.params.id}`, req.params.id);
  res.json({ ok: true });
});

app.post('/api/materials/:id/adjust', requireAuth, requireCheck((role) => isCourtPlus(role)), (req, res) => {
  const material = db.prepare('SELECT * FROM materials WHERE id = ?').get(req.params.id);
  if (!material) return res.status(404).json({ error: 'Material not found' });
  const delta = asFloat(req.body.delta);
  if (!delta) return res.status(400).json({ error: 'Quantity change is required' });
  const next = material.quantity + delta;
  if (next < 0) return res.status(400).json({ error: 'Stock cannot fall below zero' });
  db.prepare('UPDATE materials SET quantity = ?, updated_at = ? WHERE id = ?').run(next, nowIso(), material.id);
  db.prepare(`
    INSERT INTO material_txns (material_id, delta, quantity_after, reason, user_id, username, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(material.id, delta, next, clean(req.body.reason), req.user.id, req.user.username, nowIso());
  audit(req.user, 'adjust', 'materials', `${delta > 0 ? 'Stock-in' : 'Stock-out'} ${Math.abs(delta)} ${material.unit} of ${material.name}`, material.id);
  res.json({ quantity: next });
});

app.get('/api/trade', requireAuth, requireCheck((role) => isCourtPlus(role)), (_req, res) => {
  res.json({ deals: db.prepare('SELECT * FROM trade_deals ORDER BY updated_at DESC').all() });
});

app.get('/api/trade/export.csv', requireAuth, requireCheck((role) => isStewardPlus(role)), (_req, res) => {
  const rows = db.prepare('SELECT * FROM trade_deals ORDER BY partner').all();
  sendCsv(res, 'riften-trade.csv', toCsv(rows, [
    { key: 'partner', label: 'Partner' }, { key: 'deal_type', label: 'Type' }, { key: 'goods_terms', label: 'Goods' },
    { key: 'gold_terms', label: 'Gold Terms' }, { key: 'gold_amount', label: 'Gold Amount' },
    { key: 'recurring', label: 'Recurring' }, { key: 'status', label: 'Status' },
    { key: 'start_date', label: 'Start' }, { key: 'end_date', label: 'End' }, { key: 'notes', label: 'Notes' },
  ]));
});

app.post('/api/trade', requireAuth, requireCheck((role) => isStewardPlus(role)), (req, res) => {
  const ts = nowIso();
  const info = db.prepare(`
    INSERT INTO trade_deals (partner, deal_type, goods_terms, gold_terms, gold_amount, recurring, status, start_date, end_date, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(clean(req.body.partner), clean(req.body.deal_type) || 'Export', clean(req.body.goods_terms), clean(req.body.gold_terms), asInt(req.body.gold_amount), req.body.recurring ? 1 : 0, clean(req.body.status) || 'Proposed', clean(req.body.start_date), clean(req.body.end_date), clean(req.body.notes), ts, ts);
  audit(req.user, 'create', 'trade', `Recorded trade deal with ${clean(req.body.partner)}`, info.lastInsertRowid);
  res.json({ id: info.lastInsertRowid });
});

app.put('/api/trade/:id', requireAuth, requireCheck((role) => isStewardPlus(role)), (req, res) => {
  db.prepare(`
    UPDATE trade_deals SET partner=?, deal_type=?, goods_terms=?, gold_terms=?, gold_amount=?, recurring=?, status=?, start_date=?, end_date=?, notes=?, updated_at=? WHERE id=?
  `).run(clean(req.body.partner), clean(req.body.deal_type), clean(req.body.goods_terms), clean(req.body.gold_terms), asInt(req.body.gold_amount), req.body.recurring ? 1 : 0, clean(req.body.status), clean(req.body.start_date), clean(req.body.end_date), clean(req.body.notes), nowIso(), req.params.id);
  audit(req.user, 'update', 'trade', `Updated trade deal #${req.params.id}`, req.params.id);
  res.json({ ok: true });
});

app.delete('/api/trade/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM trade_deals WHERE id = ?').run(req.params.id);
  audit(req.user, 'delete', 'trade', `Deleted trade deal #${req.params.id}`, req.params.id);
  res.json({ ok: true });
});

app.get('/api/laws', requireAuth, (req, res) => {
  const codes = db.prepare('SELECT * FROM legal_codes ORDER BY sort_order').all();
  const decrees = db.prepare('SELECT * FROM laws ORDER BY effective_date DESC, id DESC').all()
    .filter((law) => canSeeLaw(req.user.role, law.visibility, law.status));
  res.json({ codes, decrees });
});

app.get('/api/laws/search', requireAuth, (req, res) => {
  const results = searchLawbook(db, req.query.q, {
    code: clean(req.query.code),
    category: clean(req.query.category),
    classification: clean(req.query.classification),
  });
  res.json({ results });
});

app.get('/api/laws/codes/:slug', requireAuth, (req, res) => {
  const code = db.prepare('SELECT * FROM legal_codes WHERE slug = ?').get(req.params.slug);
  if (!code) return res.status(404).json({ error: 'Code not found' });
  const sections = db.prepare('SELECT * FROM legal_sections WHERE code_id = ? ORDER BY sort_order').all(code.id);
  res.json({ code, sections });
});

app.get('/api/laws/sections/:id', requireAuth, (req, res) => {
  const section = db.prepare(`
    SELECT s.*, c.slug AS code_slug, c.short_title AS code_title
    FROM legal_sections s JOIN legal_codes c ON c.id = s.code_id WHERE s.id = ?
  `).get(req.params.id);
  if (!section) return res.status(404).json({ error: 'Section not found' });
  res.json({ section });
});

app.post('/api/laws/codes/:slug/sections', requireAuth, requireAdmin, (req, res) => {
  const code = db.prepare('SELECT * FROM legal_codes WHERE slug = ?').get(req.params.slug);
  if (!code) return res.status(404).json({ error: 'Code not found' });
  if (!clean(req.body.title)) return res.status(400).json({ error: 'Article title is required' });
  const max = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS n FROM legal_sections WHERE code_id = ?').get(code.id).n;
  const title = clean(req.body.title);
  const body = clean(req.body.body);
  const article = clean(req.body.article);
  const info = db.prepare(`
    INSERT INTO legal_sections (code_id, parent_id, article, section_number, title, body, category, classification, sort_order, search_text)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    code.id,
    req.body.parent_id || null,
    article,
    clean(req.body.section_number),
    title,
    body,
    clean(req.body.category) || 'General',
    clean(req.body.classification),
    asInt(req.body.sort_order, max + 1),
    `${article} ${title} ${body}`.trim(),
  );
  audit(req.user, 'create', 'laws', `Added Lawbook article ${title}`, info.lastInsertRowid);
  res.json({ id: info.lastInsertRowid });
});

app.put('/api/laws/sections/:id', requireAuth, requireAdmin, (req, res) => {
  const section = db.prepare('SELECT * FROM legal_sections WHERE id = ?').get(req.params.id);
  if (!section) return res.status(404).json({ error: 'Section not found' });
  const title = clean(req.body.title) || section.title;
  const body = req.body.body == null ? section.body : clean(req.body.body);
  const article = req.body.article == null ? section.article : clean(req.body.article);
  db.prepare(`
    UPDATE legal_sections SET article=?, section_number=?, title=?, body=?, category=?, classification=?, sort_order=?, search_text=?
    WHERE id=?
  `).run(
    article,
    req.body.section_number == null ? section.section_number : clean(req.body.section_number),
    title,
    body,
    clean(req.body.category) || section.category,
    req.body.classification == null ? section.classification : clean(req.body.classification),
    req.body.sort_order == null ? section.sort_order : asInt(req.body.sort_order, section.sort_order),
    `${article} ${title} ${body}`.trim(),
    section.id,
  );
  audit(req.user, 'update', 'laws', `Updated Lawbook article ${title}`, section.id);
  res.json({ ok: true });
});

app.delete('/api/laws/sections/:id', requireAuth, requireAdmin, (req, res) => {
  const section = db.prepare('SELECT * FROM legal_sections WHERE id = ?').get(req.params.id);
  if (!section) return res.status(404).json({ error: 'Section not found' });
  db.prepare('DELETE FROM legal_sections WHERE id = ?').run(section.id);
  audit(req.user, 'delete', 'laws', `Removed Lawbook article ${section.title}`, section.id);
  res.json({ ok: true });
});

app.post('/api/laws/decrees', requireAuth, requireAdmin, (req, res) => {
  const ts = nowIso();
  const info = db.prepare(`
    INSERT INTO laws (title, category, status, issuer, effective_date, body, visibility, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(clean(req.body.title), clean(req.body.category) || 'Oaths', clean(req.body.status) || 'Proposed', clean(req.body.issuer) || req.user.display_name, clean(req.body.effective_date), clean(req.body.body), clean(req.body.visibility) || 'public', ts, ts);
  audit(req.user, 'create', 'laws', `Entered decree ${clean(req.body.title)}`, info.lastInsertRowid);
  res.json({ id: info.lastInsertRowid });
});

app.put('/api/laws/decrees/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare(`
    UPDATE laws SET title=?, category=?, status=?, issuer=?, effective_date=?, body=?, visibility=?, updated_at=? WHERE id=?
  `).run(clean(req.body.title), clean(req.body.category), clean(req.body.status), clean(req.body.issuer), clean(req.body.effective_date), clean(req.body.body), clean(req.body.visibility), nowIso(), req.params.id);
  audit(req.user, 'update', 'laws', `Updated decree #${req.params.id}`, req.params.id);
  res.json({ ok: true });
});

app.delete('/api/laws/decrees/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM laws WHERE id = ?').run(req.params.id);
  audit(req.user, 'delete', 'laws', `Repealed/deleted decree #${req.params.id}`, req.params.id);
  res.json({ ok: true });
});

app.get('/api/licenses', requireAuth, requireCheck((role) => isCourtPlus(role) || role === 'guard'), (req, res) => {
  const types = db.prepare('SELECT * FROM license_types ORDER BY sort_order').all();
  let licenses = db.prepare('SELECT * FROM licenses ORDER BY holder_name, permit_type').all();
  if (req.user.role === 'guard') licenses = licenses.filter((l) => l.visibility === 'public');
  res.json({ types, licenses, matrix: PERMISSION_MATRIX });
});

app.post('/api/licenses', requireAuth, requireAdmin, (req, res) => {
  const ts = nowIso();
  const info = db.prepare(`
    INSERT INTO licenses (holder_name, permit_type, license_type_slug, location, granted_by, granted_on, expires_on, status, visibility, conditions, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(clean(req.body.holder_name), clean(req.body.permit_type), clean(req.body.license_type_slug), clean(req.body.location), clean(req.body.granted_by) || req.user.display_name, clean(req.body.granted_on) || ts.slice(0, 10), clean(req.body.expires_on), clean(req.body.status) || 'Active', clean(req.body.visibility) || 'court', clean(req.body.conditions), clean(req.body.notes), ts, ts);
  audit(req.user, 'create', 'licenses', `Granted ${clean(req.body.permit_type)} to ${clean(req.body.holder_name)}`, info.lastInsertRowid);
  res.json({ id: info.lastInsertRowid });
});

app.put('/api/licenses/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare(`
    UPDATE licenses SET holder_name=?, permit_type=?, license_type_slug=?, location=?, granted_by=?, granted_on=?, expires_on=?, status=?, visibility=?, conditions=?, notes=?, updated_at=? WHERE id=?
  `).run(clean(req.body.holder_name), clean(req.body.permit_type), clean(req.body.license_type_slug), clean(req.body.location), clean(req.body.granted_by), clean(req.body.granted_on), clean(req.body.expires_on), clean(req.body.status), clean(req.body.visibility), clean(req.body.conditions), clean(req.body.notes), nowIso(), req.params.id);
  audit(req.user, 'update', 'licenses', `Updated license #${req.params.id}`, req.params.id);
  res.json({ ok: true });
});

app.delete('/api/licenses/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM licenses WHERE id = ?').run(req.params.id);
  audit(req.user, 'delete', 'licenses', `Revoked license #${req.params.id}`, req.params.id);
  res.json({ ok: true });
});

app.get('/api/oaths', requireAuth, (req, res) => {
  const texts = db.prepare('SELECT * FROM oath_texts ORDER BY sort_order').all()
    .filter((oath) => !oath.restricted || isAdmin(req.user.role) || req.user.role === 'court_member' || req.user.role === 'steward');
  const publicTexts = req.user.role === 'guard'
    ? texts.filter((oath) => !oath.restricted)
    : texts;
  const sworn = req.user.role === 'guard'
    ? db.prepare(`SELECT * FROM oaths WHERE COALESCE(visibility,'court') != 'restricted' ORDER BY sworn_on DESC`).all()
    : db.prepare('SELECT * FROM oaths ORDER BY sworn_on DESC, id DESC').all();
  res.json({ texts: publicTexts, oaths: sworn });
});

app.post('/api/oaths', requireAuth, requireCheck((role) => isAdmin(role) || role === 'steward'), (req, res) => {
  const text = req.body.oath_text_id ? db.prepare('SELECT * FROM oath_texts WHERE id = ?').get(req.body.oath_text_id) : null;
  const visibility = text?.restricted ? 'restricted' : 'court';
  const info = db.prepare(`
    INSERT INTO oaths (name, oath_type, sworn_on, witness, notes, created_at, oath_text_id, visibility)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    clean(req.body.name),
    clean(req.body.oath_type) || text?.title || 'Citizen',
    clean(req.body.sworn_on),
    clean(req.body.witness),
    clean(req.body.notes),
    nowIso(),
    text?.id || null,
    visibility,
  );
  audit(req.user, 'create', 'oaths', `Recorded ${clean(req.body.oath_type) || text?.title || 'oath'} for ${clean(req.body.name)}`, info.lastInsertRowid);
  res.json({ id: info.lastInsertRowid });
});

app.put('/api/oaths/:id', requireAuth, requireAdmin, (req, res) => {
  const oath = db.prepare('SELECT * FROM oaths WHERE id = ?').get(req.params.id);
  if (!oath) return res.status(404).json({ error: 'Oath record not found' });
  db.prepare(`
    UPDATE oaths SET name=?, oath_type=?, sworn_on=?, witness=?, notes=?, oath_text_id=?, visibility=? WHERE id=?
  `).run(
    clean(req.body.name) || oath.name,
    clean(req.body.oath_type) || oath.oath_type,
    clean(req.body.sworn_on),
    clean(req.body.witness),
    clean(req.body.notes),
    req.body.oath_text_id || oath.oath_text_id,
    clean(req.body.visibility) || oath.visibility,
    oath.id,
  );
  audit(req.user, 'update', 'oaths', `Updated sworn oath for ${clean(req.body.name) || oath.name}`, oath.id);
  res.json({ ok: true });
});

app.delete('/api/oaths/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM oaths WHERE id = ?').run(req.params.id);
  audit(req.user, 'delete', 'oaths', `Removed oath #${req.params.id}`, req.params.id);
  res.json({ ok: true });
});

app.post('/api/oaths/texts', requireAuth, requireAdmin, (req, res) => {
  if (!clean(req.body.title)) return res.status(400).json({ error: 'Oath title is required' });
  const slug = clean(req.body.slug) || clean(req.body.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const max = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS n FROM oath_texts').get().n;
  try {
    const info = db.prepare(`
      INSERT INTO oath_texts (slug, numeral, title, body, oath_text, restricted, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(slug, clean(req.body.numeral), clean(req.body.title), clean(req.body.body), clean(req.body.oath_text) || clean(req.body.body), req.body.restricted ? 1 : 0, asInt(req.body.sort_order, max + 1));
    audit(req.user, 'create', 'oaths', `Added official oath ${clean(req.body.title)}`, info.lastInsertRowid);
    res.json({ id: info.lastInsertRowid });
  } catch {
    res.status(400).json({ error: 'That oath slug is already in use' });
  }
});

app.put('/api/oaths/texts/:id', requireAuth, requireAdmin, (req, res) => {
  const text = db.prepare('SELECT * FROM oath_texts WHERE id = ?').get(req.params.id);
  if (!text) return res.status(404).json({ error: 'Official oath not found' });
  db.prepare(`
    UPDATE oath_texts SET numeral=?, title=?, body=?, oath_text=?, restricted=?, sort_order=? WHERE id=?
  `).run(
    req.body.numeral == null ? text.numeral : clean(req.body.numeral),
    clean(req.body.title) || text.title,
    req.body.body == null ? text.body : clean(req.body.body),
    req.body.oath_text == null ? text.oath_text : clean(req.body.oath_text),
    req.body.restricted == null ? text.restricted : (req.body.restricted ? 1 : 0),
    req.body.sort_order == null ? text.sort_order : asInt(req.body.sort_order, text.sort_order),
    text.id,
  );
  audit(req.user, 'update', 'oaths', `Updated official oath ${clean(req.body.title) || text.title}`, text.id);
  res.json({ ok: true });
});

app.delete('/api/oaths/texts/:id', requireAuth, requireAdmin, (req, res) => {
  const text = db.prepare('SELECT * FROM oath_texts WHERE id = ?').get(req.params.id);
  if (!text) return res.status(404).json({ error: 'Official oath not found' });
  db.prepare('DELETE FROM oath_texts WHERE id = ?').run(text.id);
  audit(req.user, 'delete', 'oaths', `Removed official oath ${text.title}`, text.id);
  res.json({ ok: true });
});

app.get('/api/guard-codex', requireAuth, (_req, res) => {
  const documents = db.prepare('SELECT id, slug, title, sort_order, status, source_note, updated_at FROM guard_codex ORDER BY sort_order').all();
  res.json({ documents });
});

app.get('/api/guard-codex/search', requireAuth, (req, res) => {
  res.json({ results: searchGuardCodex(db, req.query.q, clean(req.query.doc)) });
});

app.post('/api/guard-codex/:slug/sections', requireAuth, requireAdmin, (req, res) => {
  const document = db.prepare('SELECT * FROM guard_codex WHERE slug = ?').get(req.params.slug);
  if (!document) return res.status(404).json({ error: 'Guard Codex chapter not found' });
  if (!clean(req.body.title)) return res.status(400).json({ error: 'Section title is required' });
  const max = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS n FROM guard_codex_sections WHERE doc_id = ?').get(document.id).n;
  const title = clean(req.body.title);
  const body = clean(req.body.body);
  const info = db.prepare(`
    INSERT INTO guard_codex_sections (doc_id, article, section_number, title, body, sort_order, search_text)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(document.id, clean(req.body.article), clean(req.body.section_number), title, body, asInt(req.body.sort_order, max + 1), `${title} ${body}`.trim());
  db.prepare('UPDATE guard_codex SET updated_at = ? WHERE id = ?').run(nowIso(), document.id);
  audit(req.user, 'create', 'guard_codex', `Added Guard Codex section ${title}`, info.lastInsertRowid);
  res.json({ id: info.lastInsertRowid });
});

app.put('/api/guard-codex/sections/:id', requireAuth, requireAdmin, (req, res) => {
  const section = db.prepare('SELECT * FROM guard_codex_sections WHERE id = ?').get(req.params.id);
  if (!section) return res.status(404).json({ error: 'Guard Codex section not found' });
  const title = clean(req.body.title) || section.title;
  const body = req.body.body == null ? section.body : clean(req.body.body);
  db.prepare(`
    UPDATE guard_codex_sections SET article=?, section_number=?, title=?, body=?, sort_order=?, search_text=? WHERE id=?
  `).run(
    req.body.article == null ? section.article : clean(req.body.article),
    req.body.section_number == null ? section.section_number : clean(req.body.section_number),
    title,
    body,
    req.body.sort_order == null ? section.sort_order : asInt(req.body.sort_order, section.sort_order),
    `${title} ${body}`.trim(),
    section.id,
  );
  audit(req.user, 'update', 'guard_codex', `Updated Guard Codex section ${title}`, section.id);
  res.json({ ok: true });
});

app.delete('/api/guard-codex/sections/:id', requireAuth, requireAdmin, (req, res) => {
  const section = db.prepare('SELECT * FROM guard_codex_sections WHERE id = ?').get(req.params.id);
  if (!section) return res.status(404).json({ error: 'Guard Codex section not found' });
  db.prepare('DELETE FROM guard_codex_sections WHERE id = ?').run(section.id);
  audit(req.user, 'delete', 'guard_codex', `Removed Guard Codex section ${section.title}`, section.id);
  res.json({ ok: true });
});

app.get('/api/guard-codex/:slug', requireAuth, (req, res) => {
  const document = db.prepare('SELECT * FROM guard_codex WHERE slug = ?').get(req.params.slug);
  if (!document) return res.status(404).json({ error: 'Guard Codex chapter not found' });
  const sections = db.prepare('SELECT * FROM guard_codex_sections WHERE doc_id = ? ORDER BY sort_order').all(document.id);
  res.json({ document, sections });
});

app.put('/api/guard-codex/:slug', requireAuth, requireAdmin, (req, res) => {
  db.prepare(`
    UPDATE guard_codex SET body=?, status=?, source_note=?, updated_at=? WHERE slug=?
  `).run(clean(req.body.body), clean(req.body.status) || 'published', clean(req.body.source_note), nowIso(), req.params.slug);
  audit(req.user, 'update', 'guard_codex', `Updated Guard Codex: ${req.params.slug}`, req.params.slug);
  res.json({ ok: true });
});

app.post('/api/medals', requireAuth, requireAdmin, (req, res) => {
  const info = db.prepare('INSERT INTO medals (name, description, rank_order, class_name, grade) VALUES (?, ?, ?, ?, ?)')
    .run(clean(req.body.name), clean(req.body.description), asInt(req.body.rank_order), clean(req.body.class_name), clean(req.body.grade));
  audit(req.user, 'create', 'medals', `Added medal ${clean(req.body.name)}`, info.lastInsertRowid);
  res.json({ id: info.lastInsertRowid });
});

app.put('/api/medals/:id', requireAuth, requireAdmin, (req, res) => {
  const medal = db.prepare('SELECT * FROM medals WHERE id = ?').get(req.params.id);
  if (!medal) return res.status(404).json({ error: 'Medal not found' });
  db.prepare('UPDATE medals SET name=?, description=?, rank_order=?, class_name=?, grade=? WHERE id=?')
    .run(clean(req.body.name) || medal.name, req.body.description == null ? medal.description : clean(req.body.description), req.body.rank_order == null ? medal.rank_order : asInt(req.body.rank_order), req.body.class_name == null ? medal.class_name : clean(req.body.class_name), req.body.grade == null ? medal.grade : clean(req.body.grade), medal.id);
  audit(req.user, 'update', 'medals', `Updated medal ${clean(req.body.name) || medal.name}`, medal.id);
  res.json({ ok: true });
});

app.delete('/api/medals/:id', requireAuth, requireAdmin, (req, res) => {
  const medal = db.prepare('SELECT * FROM medals WHERE id = ?').get(req.params.id);
  if (!medal) return res.status(404).json({ error: 'Medal not found' });
  db.prepare('DELETE FROM medals WHERE id = ?').run(medal.id);
  audit(req.user, 'delete', 'medals', `Removed medal ${medal.name}`, medal.id);
  res.json({ ok: true });
});

app.get('/api/medals', requireAuth, (_req, res) => {
  const medals = db.prepare('SELECT * FROM medals ORDER BY rank_order, name').all();
  const awards = db.prepare(`
    SELECT ma.*, m.name AS medal_name, m.class_name, p.name AS person_name
    FROM medal_awards ma
    JOIN medals m ON m.id = ma.medal_id
    JOIN people p ON p.id = ma.person_id
    ORDER BY ma.awarded_on DESC, ma.id DESC
  `).all();
  const people = db.prepare('SELECT id, name FROM people ORDER BY name').all();
  res.json({ medals, awards, people });
});

app.post('/api/medals/awards', requireAuth, requireAdmin, (req, res) => {
  const info = db.prepare(`
    INSERT INTO medal_awards (medal_id, person_id, awarded_on, awarded_by, notes, created_at, rank_at_award, reason, posthumous, clasp)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    asInt(req.body.medal_id),
    asInt(req.body.person_id),
    clean(req.body.awarded_on) || nowIso().slice(0, 10),
    clean(req.body.awarded_by) || req.user.display_name,
    clean(req.body.notes),
    nowIso(),
    clean(req.body.rank_at_award),
    clean(req.body.reason),
    req.body.posthumous ? 1 : 0,
    clean(req.body.clasp),
  );
  audit(req.user, 'award', 'medals', `Awarded medal #${req.body.medal_id} to person #${req.body.person_id}`, info.lastInsertRowid);
  res.json({ id: info.lastInsertRowid });
});

app.put('/api/medals/awards/:id', requireAuth, requireAdmin, (req, res) => {
  const award = db.prepare('SELECT * FROM medal_awards WHERE id = ?').get(req.params.id);
  if (!award) return res.status(404).json({ error: 'Award not found' });
  db.prepare(`
    UPDATE medal_awards SET medal_id=?, person_id=?, awarded_on=?, awarded_by=?, notes=?, rank_at_award=?, reason=?, posthumous=?, clasp=?
    WHERE id=?
  `).run(
    req.body.medal_id == null ? award.medal_id : asInt(req.body.medal_id),
    req.body.person_id == null ? award.person_id : asInt(req.body.person_id),
    req.body.awarded_on == null ? award.awarded_on : clean(req.body.awarded_on),
    req.body.awarded_by == null ? award.awarded_by : clean(req.body.awarded_by),
    req.body.notes == null ? award.notes : clean(req.body.notes),
    req.body.rank_at_award == null ? award.rank_at_award : clean(req.body.rank_at_award),
    req.body.reason == null ? award.reason : clean(req.body.reason),
    req.body.posthumous == null ? award.posthumous : (req.body.posthumous ? 1 : 0),
    req.body.clasp == null ? award.clasp : clean(req.body.clasp),
    award.id,
  );
  audit(req.user, 'update', 'medals', `Updated medal award #${award.id}`, award.id);
  res.json({ ok: true });
});

app.delete('/api/medals/awards/:id', requireAuth, requireAdmin, (req, res) => {
  const award = db.prepare('SELECT * FROM medal_awards WHERE id = ?').get(req.params.id);
  if (!award) return res.status(404).json({ error: 'Award not found' });
  db.prepare('DELETE FROM medal_awards WHERE id = ?').run(award.id);
  audit(req.user, 'delete', 'medals', `Removed medal award #${award.id}`, award.id);
  res.json({ ok: true });
});

app.get('/api/letters', requireAuth, (req, res) => {
  const letters = db.prepare('SELECT * FROM letters ORDER BY created_at DESC').all()
    .filter((letter) => letterVisible(req.user, letter))
    .map((letter) => ({
      ...letter,
      pages: db.prepare('SELECT id, page_index, mime, original_name FROM letter_pages WHERE letter_id = ? ORDER BY page_index').all(letter.id),
    }));
  res.json({ letters });
});

app.post('/api/letters', requireAuth, requireCheck((role) => isCourtPlus(role)), upload.array('pages', 12), (req, res) => {
  const files = req.files || [];
  if (!files.length) return res.status(400).json({ error: 'Upload at least one letter screenshot' });
  const ts = nowIso();
  const visibility = ['public', 'court', 'high_court', 'jarl_head'].includes(req.body.visibility) ? req.body.visibility : 'court';
  const info = db.prepare(`
    INSERT INTO letters (title, sender, recipient, ingame_date, category, tags, visibility, transcription, uploaded_by, uploaded_by_name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(clean(req.body.title) || 'Untitled missive', clean(req.body.sender), clean(req.body.recipient), clean(req.body.ingame_date), clean(req.body.category), clean(req.body.tags), visibility, clean(req.body.transcription), req.user.id, req.user.display_name, ts, ts);
  const letterId = Number(info.lastInsertRowid);
  const insertPage = db.prepare(`
    INSERT INTO letter_pages (letter_id, page_index, filename, mime, original_name) VALUES (?, ?, ?, ?, ?)
  `);
  files.forEach((file, index) => {
    const ext = file.mimetype === 'image/png' ? 'png' : file.mimetype === 'image/webp' ? 'webp' : 'jpg';
    const filename = `${letterId}-${index + 1}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
    fs.writeFileSync(path.join(UPLOAD_DIR, filename), file.buffer);
    insertPage.run(letterId, index + 1, filename, file.mimetype, file.originalname);
  });
  audit(req.user, 'upload', 'letters', `Archived letter ${clean(req.body.title) || 'Untitled missive'}`, letterId);
  res.json({ id: letterId });
});

app.put('/api/letters/:id', requireAuth, requireCheck((role) => isStewardPlus(role)), (req, res) => {
  const letter = db.prepare('SELECT * FROM letters WHERE id = ?').get(req.params.id);
  if (!letter) return res.status(404).json({ error: 'Letter not found' });
  db.prepare(`
    UPDATE letters SET title=?, sender=?, recipient=?, ingame_date=?, category=?, tags=?, visibility=?, transcription=?, updated_at=? WHERE id=?
  `).run(clean(req.body.title), clean(req.body.sender), clean(req.body.recipient), clean(req.body.ingame_date), clean(req.body.category), clean(req.body.tags), clean(req.body.visibility), clean(req.body.transcription), nowIso(), letter.id);
  audit(req.user, 'update', 'letters', `Updated letter ${clean(req.body.title)}`, letter.id);
  res.json({ ok: true });
});

app.delete('/api/letters/:id', requireAuth, requireAdmin, (req, res) => {
  const pages = db.prepare('SELECT filename FROM letter_pages WHERE letter_id = ?').all(req.params.id);
  for (const page of pages) {
    const file = path.join(UPLOAD_DIR, page.filename);
    if (fs.existsSync(file)) fs.unlinkSync(file);
  }
  db.prepare('DELETE FROM letters WHERE id = ?').run(req.params.id);
  audit(req.user, 'delete', 'letters', `Deleted letter #${req.params.id}`, req.params.id);
  res.json({ ok: true });
});

app.get('/api/letters/:id/pages/:pageId', requireAuth, (req, res) => {
  const letter = db.prepare('SELECT * FROM letters WHERE id = ?').get(req.params.id);
  if (!letter || !letterVisible(req.user, letter)) return res.status(404).json({ error: 'Letter not found' });
  const page = db.prepare('SELECT * FROM letter_pages WHERE id = ? AND letter_id = ?').get(req.params.pageId, letter.id);
  if (!page) return res.status(404).json({ error: 'Page not found' });
  res.sendFile(path.join(UPLOAD_DIR, page.filename));
});

app.get('/api/notices', requireAuth, (req, res) => {
  const notices = db.prepare('SELECT * FROM notices ORDER BY pinned DESC, posted_on DESC, id DESC').all()
    .filter((n) => canSeeNotice(req.user.role, n.visibility));
  res.json({ notices });
});

app.post('/api/notices', requireAuth, requireCheck((role) => isStewardPlus(role)), (req, res) => {
  const info = db.prepare(`
    INSERT INTO notices (title, body, pinned, visibility, holding_ref, posted_on, ingame_date, created_by, created_by_name, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(clean(req.body.title), clean(req.body.body), req.body.pinned ? 1 : 0, clean(req.body.visibility) || 'court', clean(req.body.holding_ref), clean(req.body.posted_on) || nowIso().slice(0, 10), clean(req.body.ingame_date), req.user.id, req.user.display_name, nowIso());
  audit(req.user, 'create', 'notices', `Posted notice ${clean(req.body.title)}`, info.lastInsertRowid);
  res.json({ id: info.lastInsertRowid });
});

app.put('/api/notices/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare(`
    UPDATE notices SET title=?, body=?, pinned=?, visibility=?, holding_ref=?, posted_on=?, ingame_date=? WHERE id=?
  `).run(clean(req.body.title), clean(req.body.body), req.body.pinned ? 1 : 0, clean(req.body.visibility), clean(req.body.holding_ref), clean(req.body.posted_on), clean(req.body.ingame_date), req.params.id);
  audit(req.user, 'update', 'notices', `Updated notice #${req.params.id}`, req.params.id);
  res.json({ ok: true });
});

app.delete('/api/notices/:id', requireAuth, requireAdmin, (req, res) => {
  db.prepare('DELETE FROM notices WHERE id = ?').run(req.params.id);
  audit(req.user, 'delete', 'notices', `Removed notice #${req.params.id}`, req.params.id);
  res.json({ ok: true });
});

app.get('/api/audit', requireAuth, requireAdmin, (_req, res) => {
  res.json({ audit: db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 300').all() });
});

app.get('/api/admin/users', requireAuth, requireAdmin, (_req, res) => {
  res.json({
    users: db.prepare('SELECT * FROM users ORDER BY role, username').all().map(publicUser),
    invites: db.prepare('SELECT * FROM invites ORDER BY id DESC').all(),
    roles: ROLE_LABELS,
  });
});

app.post('/api/admin/users', requireAuth, requireAdmin, (req, res) => {
  const username = clean(req.body.username);
  const password = String(req.body.password || '');
  const role = ROLES.includes(req.body.role) ? req.body.role : 'guard';
  if (!username || password.length < 8) return res.status(400).json({ error: 'Username and password of at least 8 characters are required' });
  try {
    const info = db.prepare(`
      INSERT INTO users (username, password_hash, display_name, character_name, role, active, created_at)
      VALUES (?, ?, ?, ?, ?, 1, ?)
    `).run(username, bcrypt.hashSync(password, 12), clean(req.body.display_name) || username, clean(req.body.character_name), role, nowIso());
    audit(req.user, 'create', 'users', `Created account ${username} as ${ROLE_LABELS[role]}`, info.lastInsertRowid);
    res.json({ id: info.lastInsertRowid });
  } catch {
    res.status(400).json({ error: 'Username already exists' });
  }
});

app.put('/api/admin/users/:id', requireAuth, requireAdmin, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const role = ROLES.includes(req.body.role) ? req.body.role : user.role;
  db.prepare('UPDATE users SET display_name=?, character_name=?, role=?, active=? WHERE id=?')
    .run(clean(req.body.display_name) || user.display_name, clean(req.body.character_name), role, req.body.active === false ? 0 : 1, user.id);
  if (req.body.password) {
    if (String(req.body.password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(String(req.body.password), 12), user.id);
  }
  audit(req.user, 'update', 'users', `Updated account ${user.username}`, user.id);
  res.json({ ok: true });
});

app.post('/api/admin/invites', requireAuth, requireAdmin, (req, res) => {
  const role = ROLES.includes(req.body.role) ? req.body.role : 'guard';
  const code = makeInviteCode();
  db.prepare(`
    INSERT INTO invites (code, role, note, created_by, expires_at, max_uses, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(code, role, clean(req.body.note), req.user.id, clean(req.body.expires_at) || null, asInt(req.body.max_uses, 1), nowIso());
  audit(req.user, 'invite', 'users', `Created invite for ${ROLE_LABELS[role]}`, code);
  res.json({ code, role });
});

app.post('/api/admin/invites/:id/revoke', requireAuth, requireAdmin, (req, res) => {
  db.prepare('UPDATE invites SET revoked = 1 WHERE id = ?').run(req.params.id);
  audit(req.user, 'revoke', 'users', `Revoked invite #${req.params.id}`, req.params.id);
  res.json({ ok: true });
});

if (fs.existsSync(DIST)) {
  app.use(express.static(DIST));
  app.get(/^(?!\/api\/).*/, (_req, res) => {
    res.sendFile(path.join(DIST, 'index.html'));
  });
}

app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(400).json({ error: err.message || 'Request failed' });
});

app.listen(PORT, '0.0.0.0', () => {
  const holdings = db.prepare('SELECT COUNT(*) AS n FROM holdings').get().n;
  const rift = db.prepare(`SELECT COUNT(*) AS n FROM legal_sections s JOIN legal_codes c ON c.id = s.code_id WHERE c.slug = 'code-of-the-rift'`).get().n;
  const lex = db.prepare(`SELECT COUNT(*) AS n FROM legal_sections s JOIN legal_codes c ON c.id = s.code_id WHERE c.slug = 'lex-imperii'`).get().n;
  console.log(`Court of the Rift chancery listening on http://127.0.0.1:${PORT}`);
  console.log(`Seeded holdings: ${holdings}; Lawbook sections: Code of the Rift ${rift}, Lex Imperii ${lex}`);
  console.log('First-run seals: kelrune / KeepOath-Kelrune-2026  ·  yulius / KeepOath-Yulius-2026');
});
