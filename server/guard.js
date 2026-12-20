import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_DIR = path.join(__dirname, '..', 'seed');

const LICENSE_TYPES = [
  { slug: 'general-permit', name: 'Permit or License', code_ref: 'Code of the Rift 2.1.1', description: 'A Court permit or license for regulated activities, occupations, businesses, properties, or restricted areas. Grants only the authority stated therein.' },
  { slug: 'restricted-mine-access', name: 'Restricted Mine Access', code_ref: 'Code of the Rift 2.1.2', description: 'Authorization for regular access to restricted mines, quarries, or resource sites. Keys may be issued only to holders of valid authorization.' },
  { slug: 'commercial-hours', name: 'Commercial Hours Registration', code_ref: 'Code of the Rift 2.1.3', description: 'Record of a commercial establishment’s normal operating hours, as required to be maintained with the Court.' },
  { slug: 'silver-test', name: 'Silver Test', code_ref: 'Code of the Rift 2.2.4', description: 'Required test of property owners and co-owners to ensure no supernatural threats reside within the Hold. Refusal relinquishes property or denies interest.' },
  { slug: 'subrent-lease', name: 'Sub-Renting and Leasing', code_ref: 'Code of the Rift 2.2.5 / 2.4', description: 'Record of leased property, subtenant agreements, and any Court-approved repossession of subrented space.' },
  { slug: 'contract-registration', name: 'Registered Contract', code_ref: 'Code of the Rift 2.3', description: 'Voluntary registration of a lawful contract with the Court for additional proof of its terms.' },
  { slug: 'conjuration-license', name: 'Conjuration License', code_ref: 'Lex Imperii 1.G', description: 'Authorization from a recognized Imperial authority to summon or bind Daedra or other conjured creatures.' },
  { slug: 'prohibited-tome', name: 'Prohibited Tome Authorization', code_ref: 'Code of the Rift 3.3.10', description: 'Lawful authorization to study, transport, or possess a prohibited magical work for scholarly, governmental, or other approved purposes.' },
  { slug: 'identity-concealment', name: 'Identity Concealment Permission', code_ref: 'Code of the Rift 3.3.3', description: 'Court permission to wear a mask, hood, or other identity-concealing garment within the City of Riften or the Thaneships.' },
  { slug: 'trade-charter', name: 'Trade Charter', code_ref: 'Code of the Rift 2.1.1', description: 'Charter authorizing a merchant, guild, or company to conduct regulated trade within the Hold.' },
  { slug: 'hunting-permit', name: 'Hunting Permit', code_ref: 'Code of the Rift 2.1.1', description: 'Permit for lawful hunting within designated grounds of the Hold.' },
  { slug: 'safe-access', name: 'Safe-Access Permission', code_ref: 'Hold administration', description: 'Permission granting access to a bank safe, vault, or other secured Court property.' },
];

export const GUARD_RANKS = [
  'High Commander',
  'Vice Commander',
  'Captain',
  'Lieutenant',
  'Sergeant-Major',
  'Sergeant',
  'Man-at-Arms',
  'Guardsman',
  'Recruit',
];

const CODEX_DOCS = [
  { slug: 'guard-charter', title: 'Guard Charter', file: '03_riften_guard_charter.txt', sort_order: 1 },
  { slug: 'duties-recruitment-training', title: 'Duties, Recruitment & Training', file: '04_duties_recruitment_training.txt', sort_order: 2 },
  { slug: 'powers-authorities', title: 'Powers & Authorities', file: '05_powers_and_authorities.txt', sort_order: 3 },
  { slug: 'internal-discipline', title: 'Internal Discipline & Service Regulations', file: '06_internal_discipline_service_regulations.txt', sort_order: 4 },
  { slug: 'guardsman-orientation', title: 'Guardsman Orientation', file: '07_guardsman_orientation.txt', sort_order: 5 },
];

function cleanExport(text) {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00a0/g, ' ')
    .replace(/Tab 1/g, '')
    .replace(/[ \t]+\n/g, '\n');
}

function collapse(lines) {
  const out = [];
  let blank = 0;
  for (const line of lines) {
    if (!line.trim()) {
      blank += 1;
      if (blank <= 1 && out.length) out.push('');
      continue;
    }
    blank = 0;
    out.push(line.trim());
  }
  return out.join('\n').trim();
}

export function parseGuardDocument(text) {
  const lines = cleanExport(text).split('\n');
  const sections = [];
  let article = '';
  let current = { article: '', section_number: '', title: 'Front matter', bodyLines: [] };

  const flush = () => {
    const body = collapse(current.bodyLines);
    const title = current.title.trim();
    if (!title && !body) return;
    sections.push({
      article: current.article,
      section_number: current.section_number,
      title: title || current.section_number || 'Section',
      body,
      sort_order: sections.length + 1,
      search_text: `${current.article} ${current.section_number} ${title} ${body}`.replace(/\s+/g, ' ').trim(),
    });
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      current.bodyLines.push('');
      continue;
    }
    const articleMatch = /^(ARTICLE\s+[IVXLC]+)\s*[—\-:.]\s*(.+)$/i.exec(line)
      || /^(ARTICLE\s+[IVXLC]+)\s+(.+)$/i.exec(line);
    if (articleMatch) {
      flush();
      article = `${articleMatch[1].toUpperCase()} — ${articleMatch[2].trim()}`;
      current = { article, section_number: articleMatch[1].toUpperCase(), title: article, bodyLines: [] };
      continue;
    }
    const romanMatch = /^(X{0,1}(?:IX|IV|V?I{0,3}|X)|[IVXLC]+)\.\s+(.+)$/.exec(line);
    if (romanMatch && romanMatch[1].length <= 6 && !/^\d/.test(line)) {
      flush();
      article = `${romanMatch[1]}. ${romanMatch[2].trim()}`;
      current = { article, section_number: romanMatch[1], title: article, bodyLines: [] };
      continue;
    }
    const sectionMatch = /^(\d+\.\d+(?:\.\d+)?)\s+(.+)$/.exec(line);
    if (sectionMatch) {
      flush();
      current = {
        article,
        section_number: sectionMatch[1],
        title: `${sectionMatch[1]} ${sectionMatch[2].trim()}`,
        bodyLines: [],
      };
      continue;
    }
    if (/^(PREAMBLE|WELCOME TO THE RIFTEN GUARD|FINAL DECLARATION)$/i.test(line)) {
      flush();
      current = { article: line, section_number: '', title: line, bodyLines: [] };
      continue;
    }
    current.bodyLines.push(line);
  }
  flush();
  return sections.filter((s) => s.body || s.title !== 'Front matter');
}

export function parseOaths(text) {
  const cleaned = cleanExport(text);
  const blocks = [];
  const re = /^(I{1,3}|IV|VI{0,3}|VII)\.\s+(.+)$/gm;
  const matches = [...cleaned.matchAll(re)];
  for (let i = 0; i < matches.length; i += 1) {
    const start = matches[i].index;
    const end = i + 1 < matches.length ? matches[i + 1].index : cleaned.length;
    const chunk = cleaned.slice(start, end).trim();
    const title = matches[i][2].trim();
    const quote = [...chunk.matchAll(/"([\s\S]*?)"/g)].map((m) => m[1].trim()).join('\n\n');
    const restricted = /RESTRICTED\s+[—-]/.test(chunk);
    blocks.push({
      slug: title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      numeral: matches[i][1],
      title,
      body: chunk,
      oath_text: quote,
      restricted: restricted ? 1 : 0,
      sort_order: i + 1,
    });
  }
  return blocks;
}

export function parseMedals(text) {
  const cleaned = cleanExport(text);
  const medals = [];
  const articleRe = /^Article\s+([IVXLC]+)\s+[—\-]\s+(.+)$/gim;
  const articles = [...cleaned.matchAll(articleRe)];
  for (let i = 0; i < articles.length; i += 1) {
    const start = articles[i].index;
    const end = i + 1 < articles.length ? articles[i + 1].index : cleaned.length;
    const chunk = cleaned.slice(start, end);
    const className = articles[i][2].trim();
    if (/Classification|Eligibility|Authority to Bestow|Award Records|Wearing|Forfeiture|Final Provisions/i.test(className)) {
      continue;
    }
    const itemRe = /^(\d+)\.\s+(.+)$/gm;
    const items = [...chunk.matchAll(itemRe)];
    for (let j = 0; j < items.length; j += 1) {
      const itemStart = items[j].index;
      const itemEnd = j + 1 < items.length ? items[j + 1].index : chunk.length;
      const body = chunk.slice(itemStart, itemEnd).trim();
      const name = items[j][2].trim();
      if (/Clasps?$|Service Periods$/i.test(name)) continue;
      const grades = [];
      if (/Order of the Rift/i.test(name)) {
        grades.push('Grand Cross', 'Commander', 'Companion');
      } else if (/Cross of Valour/i.test(name)) {
        grades.push('First Class', 'Second Class');
      }
      if (grades.length) {
        for (const grade of grades) {
          medals.push({
            name: `${name} — ${grade}`,
            class_name: className,
            grade,
            description: body,
            rank_order: medals.length + 1,
          });
        }
      } else {
        medals.push({
          name,
          class_name: className,
          grade: '',
          description: body,
          rank_order: medals.length + 1,
        });
      }
    }
  }
  return medals;
}

function ensureGuardSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS guard_codex_sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doc_id INTEGER NOT NULL REFERENCES guard_codex(id) ON DELETE CASCADE,
      article TEXT DEFAULT '',
      section_number TEXT DEFAULT '',
      title TEXT NOT NULL,
      body TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0,
      search_text TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS oath_texts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      numeral TEXT DEFAULT '',
      title TEXT NOT NULL,
      body TEXT DEFAULT '',
      oath_text TEXT DEFAULT '',
      restricted INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
  `);
  const medalCols = db.prepare('PRAGMA table_info(medals)').all().map((c) => c.name);
  if (!medalCols.includes('class_name')) db.exec(`ALTER TABLE medals ADD COLUMN class_name TEXT DEFAULT ''`);
  if (!medalCols.includes('grade')) db.exec(`ALTER TABLE medals ADD COLUMN grade TEXT DEFAULT ''`);
  const awardCols = db.prepare('PRAGMA table_info(medal_awards)').all().map((c) => c.name);
  if (!awardCols.includes('rank_at_award')) db.exec(`ALTER TABLE medal_awards ADD COLUMN rank_at_award TEXT DEFAULT ''`);
  if (!awardCols.includes('reason')) db.exec(`ALTER TABLE medal_awards ADD COLUMN reason TEXT DEFAULT ''`);
  if (!awardCols.includes('posthumous')) db.exec(`ALTER TABLE medal_awards ADD COLUMN posthumous INTEGER NOT NULL DEFAULT 0`);
  if (!awardCols.includes('clasp')) db.exec(`ALTER TABLE medal_awards ADD COLUMN clasp TEXT DEFAULT ''`);
  const oathCols = db.prepare('PRAGMA table_info(oaths)').all().map((c) => c.name);
  if (!oathCols.includes('oath_text_id')) db.exec(`ALTER TABLE oaths ADD COLUMN oath_text_id INTEGER`);
  if (!oathCols.includes('visibility')) db.exec(`ALTER TABLE oaths ADD COLUMN visibility TEXT DEFAULT 'court'`);
}

export function seedLicenseCatalog(db) {
  const insert = db.prepare(`
    INSERT OR IGNORE INTO license_types (slug, name, code_ref, description, sort_order)
    VALUES (?, ?, ?, ?, ?)
  `);
  LICENSE_TYPES.forEach((item, index) => {
    insert.run(item.slug, item.name, item.code_ref, item.description, index + 1);
  });
}

export function seedGuardCodex(db) {
  ensureGuardSchema(db);
  const already = db.prepare(`SELECT COUNT(*) AS n FROM guard_codex WHERE status = 'published'`).get().n;
  const sectionCount = db.prepare('SELECT COUNT(*) AS n FROM guard_codex_sections').get().n;
  if (already >= 5 && sectionCount > 20) return;
  const ts = new Date().toISOString();
  const upsertDoc = db.prepare(`
    INSERT INTO guard_codex (slug, title, sort_order, status, source_note, body, updated_at)
    VALUES (?, ?, ?, 'published', ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      title = excluded.title,
      status = 'published',
      source_note = excluded.source_note,
      body = excluded.body,
      updated_at = excluded.updated_at
  `);
  const insertSection = db.prepare(`
    INSERT INTO guard_codex_sections (doc_id, article, section_number, title, body, sort_order, search_text)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (const doc of CODEX_DOCS) {
    const filePath = path.join(SEED_DIR, doc.file);
    if (!fs.existsSync(filePath)) throw new Error(`Missing Guard document ${doc.file}`);
    const raw = fs.readFileSync(filePath, 'utf8');
    const cleaned = cleanExport(raw).trim();
    const sections = parseGuardDocument(raw);
    upsertDoc.run(doc.slug, doc.title, doc.sort_order, `Seeded from ${doc.file}`, cleaned, ts);
    const row = db.prepare('SELECT id FROM guard_codex WHERE slug = ?').get(doc.slug);
    db.prepare('DELETE FROM guard_codex_sections WHERE doc_id = ?').run(row.id);
    for (const section of sections) {
      insertSection.run(row.id, section.article, section.section_number, section.title, section.body, section.sort_order, section.search_text);
    }
  }

  const oathPath = path.join(SEED_DIR, '08_oaths.txt');
  const oaths = parseOaths(fs.readFileSync(oathPath, 'utf8'));
  if (oaths.length < 6) throw new Error(`Parsed too few official oaths (${oaths.length})`);
  const insertOath = db.prepare(`
    INSERT INTO oath_texts (slug, numeral, title, body, oath_text, restricted, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET
      numeral = excluded.numeral,
      title = excluded.title,
      body = excluded.body,
      oath_text = excluded.oath_text,
      restricted = excluded.restricted,
      sort_order = excluded.sort_order
  `);
  for (const oath of oaths) {
    insertOath.run(oath.slug, oath.numeral, oath.title, oath.body, oath.oath_text, oath.restricted, oath.sort_order);
  }

  const medalPath = path.join(SEED_DIR, '09_medals.txt');
  const medals = parseMedals(fs.readFileSync(medalPath, 'utf8'));
  if (medals.length < 15) throw new Error(`Parsed too few medals (${medals.length})`);
  const insertMedal = db.prepare(`
    INSERT INTO medals (name, description, rank_order, class_name, grade)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET
      description = excluded.description,
      rank_order = excluded.rank_order,
      class_name = excluded.class_name,
      grade = excluded.grade
  `);
  for (const medal of medals) {
    insertMedal.run(medal.name, medal.description, medal.rank_order, medal.class_name, medal.grade);
  }

  db.prepare(`
    INSERT INTO guard_codex (slug, title, sort_order, status, source_note, body, updated_at)
    VALUES ('oaths', 'Oaths', 6, 'published', 'Seeded from 08_oaths.txt', ?, ?)
    ON CONFLICT(slug) DO UPDATE SET status='published', body=excluded.body, source_note=excluded.source_note, updated_at=excluded.updated_at
  `).run(cleanExport(fs.readFileSync(oathPath, 'utf8')).trim(), ts);
  db.prepare(`
    INSERT INTO guard_codex (slug, title, sort_order, status, source_note, body, updated_at)
    VALUES ('medals', 'Honours, Decorations & Awards', 7, 'published', 'Seeded from 09_medals.txt', ?, ?)
    ON CONFLICT(slug) DO UPDATE SET status='published', body=excluded.body, source_note=excluded.source_note, updated_at=excluded.updated_at
  `).run(cleanExport(fs.readFileSync(medalPath, 'utf8')).trim(), ts);
}

export function searchGuardCodex(db, query, slug = '') {
  const q = String(query || '').trim();
  const clauses = [];
  const params = [];
  if (slug) {
    clauses.push('d.slug = ?');
    params.push(slug);
  } else {
    clauses.push(`d.slug IN ('guard-charter','duties-recruitment-training','powers-authorities','internal-discipline','guardsman-orientation')`);
  }
  if (q) {
    clauses.push('(s.search_text LIKE ? OR s.title LIKE ? OR s.body LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  return db.prepare(`
    SELECT s.*, d.slug AS doc_slug, d.title AS doc_title
    FROM guard_codex_sections s
    JOIN guard_codex d ON d.id = s.doc_id
    WHERE ${clauses.join(' AND ')}
    ORDER BY d.sort_order, s.sort_order
    LIMIT 200
  `).all(...params);
}

export { LICENSE_TYPES, CODEX_DOCS };
