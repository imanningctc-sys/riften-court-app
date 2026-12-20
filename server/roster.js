import { db, nowIso, audit } from './store.js';

export const ROSTER_SCHEMA_VERSION = '2';

export const DEFAULT_SITE_SETTINGS = {
  site_title: 'Court of the Rift',
  site_subtitle: 'Mistveil Chancery',
  motto: 'City of Oaths',
  header_note: 'Riften Hold Management',
  welcome_notice: 'By order of the Jarl, the Court of the Rift keeps its holdings, oaths, and missives in this chancery.',
  dashboard_heading: 'Chancery Overview',
};

const PLACEHOLDER_HOLDERS = new Set([
  '',
  'tbd',
  'vacant',
  'vacant / tbd',
  'still to be named',
  'to be named',
  'unnamed',
]);

export function inferPositionStatus(holders, requested) {
  const status = String(requested || '').trim().toLowerCase();
  if (status === 'filled' || status === 'vacant' || status === 'tbd') return status;
  const text = String(holders || '').trim().toLowerCase();
  if (!text || text === 'vacant' || text === 'vacant / tbd') return 'vacant';
  if (text === 'tbd' || text.includes('still to be named') || text.includes('to be named')) return 'tbd';
  return 'filled';
}

export function parseHolderNames(holders) {
  const text = String(holders || '').trim();
  if (!text) return [];
  const lower = text.toLowerCase();
  if (PLACEHOLDER_HOLDERS.has(lower) || lower.includes('still to be named') || lower.includes('to be named')) {
    return [];
  }
  return text
    .split(/\s*,\s*|\s+and\s+/i)
    .map((part) => part.trim())
    .filter((part) => part && !PLACEHOLDER_HOLDERS.has(part.toLowerCase()));
}

export function ensureRosterSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS court_tiers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      numeral TEXT NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT DEFAULT '',
      description TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_guard_tier INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS court_positions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tier_id INTEGER NOT NULL REFERENCES court_tiers(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      holders TEXT DEFAULT '',
      description TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'filled',
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS custom_sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      body TEXT DEFAULT '',
      placement TEXT NOT NULL DEFAULT 'dashboard',
      sort_order INTEGER NOT NULL DEFAULT 0,
      visibility TEXT NOT NULL DEFAULT 'public',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  const wageCols = db.prepare('PRAGMA table_info(wages)').all().map((c) => c.name);
  if (wageCols.length && !wageCols.includes('position_id')) {
    db.exec('ALTER TABLE wages ADD COLUMN position_id INTEGER REFERENCES court_positions(id) ON DELETE SET NULL');
  }
}

function upsertPerson(name, notes = '') {
  const existing = db.prepare('SELECT id FROM people WHERE name = ?').get(name);
  if (existing) return existing.id;
  const info = db.prepare('INSERT INTO people (name, notes) VALUES (?, ?)').run(name, notes);
  return Number(info.lastInsertRowid);
}

function syncPeopleFromHolders(holders) {
  for (const name of parseHolderNames(holders)) upsertPerson(name);
}

function nextSort(table, whereSql = '', params = []) {
  const row = db.prepare(`SELECT COALESCE(MAX(sort_order), 0) AS n FROM ${table} ${whereSql}`).get(...params);
  return (row?.n || 0) + 1;
}

const DEFAULT_TIERS = [
  {
    numeral: 'I',
    title: 'The Jarl',
    subtitle: '',
    description: '',
    is_guard_tier: 0,
    positions: [
      { title: 'Jarl', holders: 'Yulius Fairir', description: '', status: 'filled' },
    ],
  },
  {
    numeral: 'II',
    title: 'The High Court',
    subtitle: 'who speak with the Jarl directly',
    description: 'who speak with the Jarl directly',
    is_guard_tier: 0,
    positions: [
      { title: 'Head Steward', holders: 'Kelrune', description: '', status: 'filled' },
      { title: 'Housecarl', holders: 'Yavara Veloth', description: 'Sworn shield to the Jarl and keeper of the hall.', status: 'filled' },
      { title: 'Stewards', holders: 'Tristan Penrose, Snuffles and Strips', description: '', status: 'filled' },
      { title: 'Thanes of Riften, Shor\'s Stone and Ivarstead', holders: 'TBD', description: '', status: 'tbd' },
    ],
  },
  {
    numeral: 'III',
    title: 'Officers of the Guard',
    subtitle: '',
    description: '',
    is_guard_tier: 0,
    positions: [
      { title: 'Lord Commander', holders: 'Alveric Strake', description: '', status: 'filled' },
      { title: 'Vice Commander', holders: "Za'khar the Moonstruck", description: '', status: 'filled' },
      { title: 'Marshall', holders: 'Baron Zaritan', description: '', status: 'filled' },
    ],
  },
  {
    numeral: 'IV',
    title: 'Petty Court',
    subtitle: 'who are crafters and providers/commercial-based',
    description: 'who are crafters and providers/commercial-based',
    is_guard_tier: 0,
    positions: [
      { title: 'Court Blacksmith', holders: 'Torvald Nightbane', description: '', status: 'filled' },
      { title: 'Court Alchemist', holders: 'Tristan Penrose', description: '', status: 'filled' },
      { title: 'Court Huntsman', holders: 'Zabrah', description: '', status: 'filled' },
      { title: 'Court Tailor', holders: 'Kelrune', description: '', status: 'filled' },
      { title: 'Court Chef', holders: 'still to be named', description: '', status: 'tbd' },
    ],
  },
  {
    numeral: 'V',
    title: 'Guard Ranks',
    subtitle: 'Charter ranks and command appointments of the Riften Guard',
    description: 'Official Guard hierarchy kept from the Riften Guard Charter. These ranks remain editable without replacing the Court of the Rift.',
    is_guard_tier: 1,
    positions: [
      { title: 'High Commander', holders: 'Alveric Strake', description: 'Official Guard rank. Court style: Lord Commander.', status: 'filled' },
      { title: 'Vice Commander', holders: "Za'khar the Moonstruck", description: 'Official Guard rank; principal deputy to the High Commander.', status: 'filled' },
      { title: 'Captain', holders: 'TBD', description: 'Substantive Guard rank. A Captain leading a Division is Marshal-Captain; a Captain leading a Company is Warden-Captain.', status: 'tbd' },
      { title: 'Lieutenant', holders: 'TBD', description: '', status: 'tbd' },
      { title: 'Sergeant-Major', holders: 'TBD', description: '', status: 'tbd' },
      { title: 'Sergeant', holders: 'TBD', description: '', status: 'tbd' },
      { title: 'Man-at-Arms', holders: 'TBD', description: '', status: 'tbd' },
      { title: 'Guardsman', holders: 'TBD', description: '', status: 'tbd' },
      { title: 'Recruit', holders: 'TBD', description: '', status: 'tbd' },
      { title: 'Marshal-Captain, Judicial and Investigations Division', holders: 'TBD', description: 'Command appointment, not a separate substantive rank.', status: 'tbd' },
      { title: 'Marshal-Captain, Jarlsguard Division', holders: 'TBD', description: 'Command appointment, not a separate substantive rank.', status: 'tbd' },
      { title: 'Warden-Captain, Infantry Company', holders: 'TBD', description: 'Command appointment, not a separate substantive rank.', status: 'tbd' },
      { title: 'Warden-Captain, Archery Company', holders: 'TBD', description: 'Command appointment, not a separate substantive rank.', status: 'tbd' },
      { title: 'Warden-Captain, Battlemage Company', holders: 'TBD', description: 'Command appointment, not a separate substantive rank.', status: 'tbd' },
      { title: 'Quartermaster', holders: 'TBD', description: 'Career noncommissioned appointment, not a separate commissioned rank.', status: 'tbd' },
    ],
  },
];

function insertDefaultRoster() {
  const ts = nowIso();
  const insertTier = db.prepare(`
    INSERT INTO court_tiers (numeral, title, subtitle, description, sort_order, is_guard_tier, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertPosition = db.prepare(`
    INSERT INTO court_positions (tier_id, title, holders, description, status, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertWage = db.prepare(`
    INSERT INTO wages (office_id, position_id, person_id, amount, pay_cycle, bonus, status, notes, updated_at)
    VALUES (NULL, ?, ?, 0, 'monthly', 0, 'unpaid', '', ?)
  `);

  DEFAULT_TIERS.forEach((tier, tierIndex) => {
    const info = insertTier.run(
      tier.numeral,
      tier.title,
      tier.subtitle,
      tier.description,
      tierIndex + 1,
      tier.is_guard_tier,
      ts,
      ts,
    );
    const tierId = Number(info.lastInsertRowid);
    tier.positions.forEach((position, posIndex) => {
      const pos = insertPosition.run(
        tierId,
        position.title,
        position.holders,
        position.description,
        inferPositionStatus(position.holders, position.status),
        posIndex + 1,
        ts,
        ts,
      );
      const positionId = Number(pos.lastInsertRowid);
      for (const name of parseHolderNames(position.holders)) {
        const personId = upsertPerson(name);
        const existingWage = db.prepare('SELECT id FROM wages WHERE person_id = ? AND position_id = ?').get(personId, positionId);
        if (!existingWage) insertWage.run(positionId, personId, ts);
      }
    });
  });
}

function tableExists(name) {
  return !!db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`).get(name);
}

function looksLikeOldDefaultRoster() {
  if (!tableExists('offices')) return false;
  const offices = db.prepare('SELECT title, tier_name FROM offices').all();
  if (!offices.length) return false;
  const titles = new Set(offices.map((o) => o.title));
  const tiers = new Set(offices.map((o) => o.tier_name));
  return titles.has('Lady Regent')
    || titles.has('Court Spymaster')
    || tiers.has('III. Officers of the Court')
    || tiers.has('IV. Masters of the Court');
}

function migrateLegacyOffices() {
  if (!tableExists('offices')) return false;
  const offices = db.prepare('SELECT * FROM offices ORDER BY sort_order, id').all();
  if (!offices.length) return false;

  const holders = db.prepare(`
    SELECT oh.office_id, p.name
    FROM office_holders oh JOIN people p ON p.id = oh.person_id
    ORDER BY oh.id
  `).all();
  const ts = nowIso();
  const insertTier = db.prepare(`
    INSERT INTO court_tiers (numeral, title, subtitle, description, sort_order, is_guard_tier, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertPosition = db.prepare(`
    INSERT INTO court_positions (tier_id, title, holders, description, status, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const grouped = [];
  for (const office of offices) {
    let group = grouped.find((g) => g.tier_name === office.tier_name);
    if (!group) {
      group = { tier: office.tier, tier_name: office.tier_name, offices: [] };
      grouped.push(group);
    }
    group.offices.push(office);
  }

  grouped.forEach((group, index) => {
    const numeralMatch = String(group.tier_name || '').match(/^([IVXLCDM]+)\.\s*(.*)$/i);
    const numeral = numeralMatch ? numeralMatch[1].toUpperCase() : String(group.tier || index + 1);
    const title = numeralMatch ? numeralMatch[2] : (group.tier_name || `Tier ${index + 1}`);
    const isGuard = /guard/i.test(group.tier_name) || group.tier === 5 ? 1 : 0;
    const info = insertTier.run(numeral, title, '', '', index + 1, isGuard, ts, ts);
    const tierId = Number(info.lastInsertRowid);
    group.offices.forEach((office, posIndex) => {
      const names = holders.filter((h) => h.office_id === office.id).map((h) => h.name);
      const holdersText = names.length ? names.join(', ') : (office.vacant ? 'TBD' : '');
      const status = office.vacant || !names.length ? 'tbd' : 'filled';
      const pos = insertPosition.run(
        tierId,
        office.title,
        holdersText,
        office.notes || '',
        status,
        posIndex + 1,
        ts,
        ts,
      );
      db.prepare('UPDATE wages SET position_id = ? WHERE office_id = ?').run(Number(pos.lastInsertRowid), office.id);
    });
  });
  return true;
}

function remapWagesToPositions() {
  const positions = db.prepare('SELECT id, holders FROM court_positions').all();
  const ts = nowIso();
  const insertWage = db.prepare(`
    INSERT INTO wages (office_id, position_id, person_id, amount, pay_cycle, bonus, status, notes, updated_at)
    VALUES (NULL, ?, ?, 0, 'monthly', 0, 'unpaid', '', ?)
  `);
  for (const position of positions) {
    for (const name of parseHolderNames(position.holders)) {
      const personId = upsertPerson(name);
      const existing = db.prepare('SELECT id FROM wages WHERE person_id = ? AND (position_id = ? OR position_id IS NULL)').get(personId, position.id);
      if (existing) {
        db.prepare('UPDATE wages SET position_id = COALESCE(position_id, ?) WHERE id = ?').run(position.id, existing.id);
      } else {
        insertWage.run(position.id, personId, ts);
      }
    }
  }
}

function clearCourtStructure() {
  db.prepare('UPDATE wages SET position_id = NULL').run();
  db.prepare('DELETE FROM court_positions').run();
  db.prepare('DELETE FROM court_tiers').run();
}

export function seedSiteSettings() {
  const ts = nowIso();
  const insert = db.prepare(`
    INSERT OR IGNORE INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)
  `);
  for (const [key, value] of Object.entries(DEFAULT_SITE_SETTINGS)) {
    insert.run(key, value, ts);
  }
}

export function getSiteSettings() {
  seedSiteSettings();
  const rows = db.prepare('SELECT key, value FROM site_settings').all();
  const settings = { ...DEFAULT_SITE_SETTINGS };
  for (const row of rows) settings[row.key] = row.value;
  return settings;
}

export function seedOrMigrateRoster() {
  ensureRosterSchema();
  seedSiteSettings();
  const version = db.prepare(`SELECT value FROM meta WHERE key = 'roster_schema_version'`).get()?.value;
  const tierCount = db.prepare('SELECT COUNT(*) AS n FROM court_tiers').get().n;

  if (tierCount > 0 && version === ROSTER_SCHEMA_VERSION) {
    remapWagesToPositions();
    return { seeded: false, migrated: false };
  }

  const tx = db.transaction(() => {
    if (tierCount === 0) {
      if (looksLikeOldDefaultRoster()) {
        insertDefaultRoster();
        audit(null, 'migrate', 'roster', 'Replaced the old default court offices with the modular Court of the Rift roster');
      } else if (tableExists('offices') && db.prepare('SELECT COUNT(*) AS n FROM offices').get().n > 0) {
        migrateLegacyOffices();
        audit(null, 'migrate', 'roster', 'Migrated legacy court offices into modular court tiers and positions');
      } else {
        insertDefaultRoster();
        audit(null, 'seed', 'roster', 'Seeded the modular Court of the Rift hierarchy');
      }
    } else if (looksLikeOldDefaultRoster() && version !== ROSTER_SCHEMA_VERSION) {
      clearCourtStructure();
      insertDefaultRoster();
      audit(null, 'migrate', 'roster', 'Synced the court roster to the updated Court of the Rift structure');
    }
    remapWagesToPositions();
    db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('roster_schema_version', ROSTER_SCHEMA_VERSION);
  });
  tx();
  return { seeded: true, migrated: looksLikeOldDefaultRoster() };
}

function medalsForPerson(personId) {
  return db.prepare(`
    SELECT ma.*, m.name AS medal_name, m.description AS medal_description, m.class_name, m.grade
    FROM medal_awards ma JOIN medals m ON m.id = ma.medal_id
    WHERE ma.person_id = ?
    ORDER BY ma.awarded_on DESC, ma.id DESC
  `).all(personId);
}

function peopleForHolders(holders) {
  return parseHolderNames(holders).map((name) => {
    const person = db.prepare('SELECT * FROM people WHERE name = ?').get(name);
    if (!person) return { id: null, name, notes: '', medals: [] };
    return { ...person, medals: medalsForPerson(person.id) };
  });
}

export function rosterPayload() {
  const tiers = db.prepare('SELECT * FROM court_tiers ORDER BY sort_order, id').all();
  const positions = db.prepare('SELECT * FROM court_positions ORDER BY sort_order, id').all();
  return tiers.map((tier) => ({
    ...tier,
    is_guard_tier: !!tier.is_guard_tier,
    positions: positions
      .filter((position) => position.tier_id === tier.id)
      .map((position) => ({
        ...position,
        people: peopleForHolders(position.holders),
      })),
  }));
}

export function peoplePayload(role) {
  return db.prepare('SELECT * FROM people ORDER BY name').all().map((person) => {
    const held = db.prepare('SELECT p.title, p.holders, t.numeral, t.title AS tier_title FROM court_positions p JOIN court_tiers t ON t.id = p.tier_id').all()
      .filter((row) => parseHolderNames(row.holders).includes(person.name))
      .map((row) => ({ title: row.title, tier_name: `${row.numeral}. ${row.tier_title}` }));

    const medals = medalsForPerson(person.id);
    if (role === 'guard') return { id: person.id, name: person.name, titles: held, medals };
    return { ...person, titles: held, medals };
  });
}

export function listCustomSections(placement) {
  if (placement) {
    return db.prepare('SELECT * FROM custom_sections WHERE placement = ? ORDER BY sort_order, id').all(placement);
  }
  return db.prepare('SELECT * FROM custom_sections ORDER BY placement, sort_order, id').all();
}

export function createTier(body) {
  const ts = nowIso();
  const info = db.prepare(`
    INSERT INTO court_tiers (numeral, title, subtitle, description, sort_order, is_guard_tier, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    String(body.numeral || '').trim() || 'I',
    String(body.title || '').trim(),
    String(body.subtitle || '').trim(),
    String(body.description || body.subtitle || '').trim(),
    Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : nextSort('court_tiers'),
    body.is_guard_tier ? 1 : 0,
    ts,
    ts,
  );
  return db.prepare('SELECT * FROM court_tiers WHERE id = ?').get(info.lastInsertRowid);
}

export function updateTier(id, body) {
  const tier = db.prepare('SELECT * FROM court_tiers WHERE id = ?').get(id);
  if (!tier) return null;
  db.prepare(`
    UPDATE court_tiers SET numeral=?, title=?, subtitle=?, description=?, sort_order=?, is_guard_tier=?, updated_at=?
    WHERE id=?
  `).run(
    String(body.numeral ?? tier.numeral).trim(),
    String(body.title ?? tier.title).trim(),
    String(body.subtitle ?? tier.subtitle).trim(),
    String(body.description ?? tier.description).trim(),
    Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : tier.sort_order,
    body.is_guard_tier == null ? tier.is_guard_tier : (body.is_guard_tier ? 1 : 0),
    nowIso(),
    id,
  );
  return db.prepare('SELECT * FROM court_tiers WHERE id = ?').get(id);
}

export function moveTier(id, direction) {
  const tiers = db.prepare('SELECT * FROM court_tiers ORDER BY sort_order, id').all();
  const index = tiers.findIndex((tier) => tier.id === Number(id));
  if (index < 0) return null;
  const swapWith = direction === 'up' ? index - 1 : index + 1;
  if (swapWith < 0 || swapWith >= tiers.length) return tiers[index];
  const ts = nowIso();
  db.prepare('UPDATE court_tiers SET sort_order = ?, updated_at = ? WHERE id = ?').run(tiers[swapWith].sort_order, ts, tiers[index].id);
  db.prepare('UPDATE court_tiers SET sort_order = ?, updated_at = ? WHERE id = ?').run(tiers[index].sort_order, ts, tiers[swapWith].id);
  return db.prepare('SELECT * FROM court_tiers WHERE id = ?').get(id);
}

export function deleteTier(id, { reassign_to_tier_id: reassignTo, remove_positions: removePositions } = {}) {
  const tier = db.prepare('SELECT * FROM court_tiers WHERE id = ?').get(id);
  if (!tier) return { ok: false, error: 'Tier not found', status: 404 };
  const positions = db.prepare('SELECT * FROM court_positions WHERE tier_id = ?').all(id);
  if (positions.length && !reassignTo && !removePositions) {
    return { ok: false, error: 'Reassign contained positions to another tier, or confirm removal of those positions', status: 400 };
  }
  const tx = db.transaction(() => {
    if (positions.length && reassignTo) {
      const target = db.prepare('SELECT * FROM court_tiers WHERE id = ?').get(reassignTo);
      if (!target) throw new Error('Reassignment tier not found');
      let order = nextSort('court_positions', 'WHERE tier_id = ?', [target.id]);
      for (const position of positions) {
        db.prepare('UPDATE court_positions SET tier_id = ?, sort_order = ?, updated_at = ? WHERE id = ?')
          .run(target.id, order, nowIso(), position.id);
        order += 1;
      }
    }
    db.prepare('DELETE FROM court_tiers WHERE id = ?').run(id);
  });
  tx();
  return { ok: true, tier };
}

export function createPosition(body) {
  const tier = db.prepare('SELECT * FROM court_tiers WHERE id = ?').get(body.tier_id);
  if (!tier) return { error: 'Tier not found', status: 404 };
  const holders = String(body.holders || '').trim();
  const ts = nowIso();
  const info = db.prepare(`
    INSERT INTO court_positions (tier_id, title, holders, description, status, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    tier.id,
    String(body.title || '').trim(),
    holders,
    String(body.description || '').trim(),
    inferPositionStatus(holders, body.status),
    Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : nextSort('court_positions', 'WHERE tier_id = ?', [tier.id]),
    ts,
    ts,
  );
  syncPeopleFromHolders(holders);
  remapWagesToPositions();
  return { position: db.prepare('SELECT * FROM court_positions WHERE id = ?').get(info.lastInsertRowid) };
}

export function updatePosition(id, body) {
  const position = db.prepare('SELECT * FROM court_positions WHERE id = ?').get(id);
  if (!position) return { error: 'Position not found', status: 404 };
  const tierId = body.tier_id ? Number(body.tier_id) : position.tier_id;
  const tier = db.prepare('SELECT * FROM court_tiers WHERE id = ?').get(tierId);
  if (!tier) return { error: 'Tier not found', status: 404 };
  const holders = body.holders == null ? position.holders : String(body.holders).trim();
  db.prepare(`
    UPDATE court_positions SET tier_id=?, title=?, holders=?, description=?, status=?, sort_order=?, updated_at=?
    WHERE id=?
  `).run(
    tierId,
    String(body.title ?? position.title).trim(),
    holders,
    String(body.description ?? position.description).trim(),
    inferPositionStatus(holders, body.status ?? position.status),
    Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : position.sort_order,
    nowIso(),
    id,
  );
  syncPeopleFromHolders(holders);
  remapWagesToPositions();
  return { position: db.prepare('SELECT * FROM court_positions WHERE id = ?').get(id) };
}

export function movePosition(id, { direction, tier_id: tierId } = {}) {
  const position = db.prepare('SELECT * FROM court_positions WHERE id = ?').get(id);
  if (!position) return { error: 'Position not found', status: 404 };
  if (tierId && Number(tierId) !== position.tier_id) {
    const tier = db.prepare('SELECT * FROM court_tiers WHERE id = ?').get(tierId);
    if (!tier) return { error: 'Tier not found', status: 404 };
    db.prepare('UPDATE court_positions SET tier_id = ?, sort_order = ?, updated_at = ? WHERE id = ?')
      .run(tier.id, nextSort('court_positions', 'WHERE tier_id = ?', [tier.id]), nowIso(), id);
    return { position: db.prepare('SELECT * FROM court_positions WHERE id = ?').get(id) };
  }
  const siblings = db.prepare('SELECT * FROM court_positions WHERE tier_id = ? ORDER BY sort_order, id').all(position.tier_id);
  const index = siblings.findIndex((row) => row.id === position.id);
  const swapWith = direction === 'up' ? index - 1 : index + 1;
  if (swapWith < 0 || swapWith >= siblings.length) return { position };
  const ts = nowIso();
  db.prepare('UPDATE court_positions SET sort_order = ?, updated_at = ? WHERE id = ?').run(siblings[swapWith].sort_order, ts, siblings[index].id);
  db.prepare('UPDATE court_positions SET sort_order = ?, updated_at = ? WHERE id = ?').run(siblings[index].sort_order, ts, siblings[swapWith].id);
  return { position: db.prepare('SELECT * FROM court_positions WHERE id = ?').get(id) };
}

export function deletePosition(id) {
  const position = db.prepare('SELECT * FROM court_positions WHERE id = ?').get(id);
  if (!position) return { error: 'Position not found', status: 404 };
  db.prepare('UPDATE wages SET position_id = NULL WHERE position_id = ?').run(id);
  db.prepare('DELETE FROM court_positions WHERE id = ?').run(id);
  return { ok: true, position };
}

export function updateSiteSettings(body) {
  const ts = nowIso();
  const upsert = db.prepare(`
    INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);
  for (const key of Object.keys(DEFAULT_SITE_SETTINGS)) {
    if (body[key] != null) upsert.run(key, String(body[key]), ts);
  }
  return getSiteSettings();
}

export function createCustomSection(body) {
  const ts = nowIso();
  const placement = ['dashboard', 'roster'].includes(body.placement) ? body.placement : 'dashboard';
  const info = db.prepare(`
    INSERT INTO custom_sections (title, body, placement, sort_order, visibility, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    String(body.title || '').trim(),
    String(body.body || '').trim(),
    placement,
    Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : nextSort('custom_sections', 'WHERE placement = ?', [placement]),
    String(body.visibility || 'public'),
    ts,
    ts,
  );
  return db.prepare('SELECT * FROM custom_sections WHERE id = ?').get(info.lastInsertRowid);
}

export function updateCustomSection(id, body) {
  const section = db.prepare('SELECT * FROM custom_sections WHERE id = ?').get(id);
  if (!section) return null;
  db.prepare(`
    UPDATE custom_sections SET title=?, body=?, placement=?, sort_order=?, visibility=?, updated_at=?
    WHERE id=?
  `).run(
    String(body.title ?? section.title).trim(),
    String(body.body ?? section.body).trim(),
    ['dashboard', 'roster'].includes(body.placement) ? body.placement : section.placement,
    Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : section.sort_order,
    String(body.visibility ?? section.visibility),
    nowIso(),
    id,
  );
  return db.prepare('SELECT * FROM custom_sections WHERE id = ?').get(id);
}

export function moveCustomSection(id, direction) {
  const section = db.prepare('SELECT * FROM custom_sections WHERE id = ?').get(id);
  if (!section) return null;
  const siblings = db.prepare('SELECT * FROM custom_sections WHERE placement = ? ORDER BY sort_order, id').all(section.placement);
  const index = siblings.findIndex((row) => row.id === section.id);
  const swapWith = direction === 'up' ? index - 1 : index + 1;
  if (swapWith < 0 || swapWith >= siblings.length) return section;
  const ts = nowIso();
  db.prepare('UPDATE custom_sections SET sort_order = ?, updated_at = ? WHERE id = ?').run(siblings[swapWith].sort_order, ts, siblings[index].id);
  db.prepare('UPDATE custom_sections SET sort_order = ?, updated_at = ? WHERE id = ?').run(siblings[index].sort_order, ts, siblings[swapWith].id);
  return db.prepare('SELECT * FROM custom_sections WHERE id = ?').get(id);
}

export function deleteCustomSection(id) {
  const section = db.prepare('SELECT * FROM custom_sections WHERE id = ?').get(id);
  if (!section) return null;
  db.prepare('DELETE FROM custom_sections WHERE id = ?').run(id);
  return section;
}

export function flattenOffices(tiers) {
  return tiers.flatMap((tier) => tier.positions.map((position) => ({
    id: position.id,
    tier: tier.sort_order,
    tier_id: tier.id,
    tier_name: `${tier.numeral}. ${tier.title}`,
    title: position.title,
    sort_order: position.sort_order,
    vacant: position.status !== 'filled',
    unofficial: 0,
    public_visible: 1,
    notes: position.description,
    holders: position.people.map((person) => ({
      id: person.id,
      person_id: person.id,
      person_name: person.name,
      notes: person.notes || '',
      medals: person.medals || [],
    })),
    holders_text: position.holders,
    status: position.status,
  })));
}
