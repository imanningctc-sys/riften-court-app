import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_DIR = path.join(__dirname, '..', 'seed');

function normalizeLines(text) {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .split('\n')
    .map((line) => line.replace(/\u00a0/g, ' ').replace(/[ \t]+$/g, ''));
}

function isDivider(line) {
  return /^_+$/.test(line.trim());
}

function collapseBody(lines) {
  const out = [];
  let blank = 0;
  for (const line of lines) {
    if (isDivider(line)) continue;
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

function classifySection(title, body, article) {
  const hay = `${title} ${body} ${article}`.toLowerCase();
  let classification = '';
  if (/\bcapital crime/.test(hay)) classification = 'Capital Crime';
  else if (/\bhigh crime/.test(hay)) classification = 'High Crime';
  else if (/\bpetty crime/.test(hay)) classification = 'Petty Crime';
  else if (/punishment:\s*death/.test(hay)) classification = 'Death';

  let category = 'General';
  if (/crime|treason|murder|assault|theft|thievery|banditry|punishment/.test(hay) || /^ARTICLE III/i.test(article) || /^[0-9]+[a-z]?\.\s*[A-G]:/.test(title) || /^ARTICLE III/i.test(title)) {
    category = 'Criminal';
  }
  if (/permit|license|licence|conjuration|tome|mine access/.test(hay)) category = 'Magic & Licenses';
  if (/rental|rent |lease|sub-rent|repossess|purchasing property|silver test|property code/.test(hay)) category = 'Property & Rent';
  if (/trade|commerce|contract|tax|tariff|usury|monopol|licensure/.test(hay)) category = 'Trade & Taxes';
  if (/guard|legion|knight|insubordination|desertion|court officer/.test(hay)) category = 'Guard & Martial';
  if (/\boath/.test(hay)) category = 'Oaths';
  if (/^ARTICLE III/i.test(article) || /^3\./.test(title)) category = category === 'Magic & Licenses' || category === 'Guard & Martial' ? category : 'Criminal';
  if (/^2\.2/.test(title) || /silver test/.test(hay)) category = 'Property & Rent';
  if (/^2\.1/.test(title) || /^2\.3/.test(title)) category = /^2\.1\.1|^2\.1\.2/.test(title) ? 'Magic & Licenses' : 'Trade & Taxes';
  return { category, classification };
}

function pushSection(sections, section) {
  const body = collapseBody(section.bodyLines || []);
  const title = (section.title || '').trim();
  if (!title && !body) return;
  const { category, classification } = classifySection(title, body, section.article || '');
  sections.push({
    article: section.article || '',
    section_number: section.section_number || '',
    title: title || section.section_number || 'Section',
    body,
    category,
    classification,
    sort_order: sections.length + 1,
    search_text: `${section.article || ''} ${section.section_number || ''} ${title} ${body} ${category} ${classification}`.replace(/\s+/g, ' ').trim(),
  });
}

export function parseCodeOfTheRift(text) {
  const lines = normalizeLines(text);
  const start = lines.findIndex((line, idx) => idx > 20 && /^ARTICLE I\.\s+GENERAL PROVISIONS/i.test(line.trim()));
  const body = start >= 0 ? lines.slice(start) : lines;
  const sections = [];
  let current = {
    article: 'Preamble',
    section_number: '',
    title: 'The Code of the Rift',
    bodyLines: [],
  };
  let article = '';

  const flush = () => pushSection(sections, current);

  for (const raw of body) {
    const line = raw.trim();
    if (!line || isDivider(line)) {
      if (current) current.bodyLines.push('');
      continue;
    }
    const articleMatch = /^(ARTICLE\s+[IVX]+)\.\s+(.+)$/i.exec(line);
    if (articleMatch) {
      flush();
      article = `${articleMatch[1].toUpperCase()}. ${articleMatch[2].trim()}`;
      current = { article, section_number: articleMatch[1].toUpperCase(), title: article, bodyLines: [] };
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
    current.bodyLines.push(line);
  }
  flush();
  return sections.filter((s) => s.body || s.section_number);
}

export function parseLexImperii(text) {
  const lines = normalizeLines(text);
  const start = lines.findIndex((line, idx) => idx > 40 && line.trim() === 'Preamble');
  const body = start >= 0 ? lines.slice(start) : lines;
  const sections = [];
  let article = 'Preamble';
  let current = { article, section_number: '', title: '', bodyLines: [] };

  const headings = new Set([
    'Preamble',
    'Crimes',
    'Definitions',
    'Crimes against the Empire',
    'Crimes against Skyrim',
    'Crimes against the Legion',
    'Crimes against Nobility',
    'Crimes against the Citizen',
    'Violence without Banditry',
    'Unlawful Destructions',
    'Civil Thievery',
    'Disruptions of Civil Harmony',
    'Crimes against Religion',
    'Crimes against Magnus',
    'Empire',
    'Imperial Hierarchy',
    'Knighthood',
    'Information',
    'Hierarchy',
    'Nobility',
    'Defining Nobility',
    "Hold's Court System",
    'Hold’s Court System',
    'Moots',
    'MOOT RULES:',
    'IMPERIAL MOOT RULES:',
    'KINGSMOOT RULES:',
    'Trials',
    'Death or Abdication, or Removal of a Jarl',
    'Death or Abdication of a Count',
    'Election of a High King or Queen',
    'Imperial Edicts',
  ]);

  const flush = () => pushSection(sections, current);

  for (const raw of body) {
    const line = raw.trim();
    if (!line || isDivider(line)) {
      current.bodyLines.push('');
      continue;
    }
    if (headings.has(line)) {
      flush();
      if (['Crimes', 'Empire', 'Knighthood', 'Nobility', 'Imperial Edicts', 'Preamble'].includes(line)) {
        article = line;
      } else if (line.startsWith('Crimes against') || line === 'Definitions') {
        article = 'Crimes';
      }
      current = { article, section_number: '', title: line.replace(/:$/, ''), bodyLines: [] };
      continue;
    }
    const crimeMatch = /^(\d+[a-z]?)\.\s*([A-G]):\s*(.+)$/.exec(line);
    if (crimeMatch) {
      flush();
      current = {
        article: article || 'Crimes',
        section_number: `${crimeMatch[1]}.${crimeMatch[2]}`,
        title: `${crimeMatch[1]}. ${crimeMatch[2]}: ${crimeMatch[3].trim()}`,
        bodyLines: [],
      };
      continue;
    }
    const nobleMatch = /^(\d+)\.([D-G]):\s*(.+)$/.exec(line);
    if (nobleMatch) {
      flush();
      current = {
        article: article || 'Crimes',
        section_number: `${nobleMatch[1]}.${nobleMatch[2]}`,
        title: `${nobleMatch[1]}.${nobleMatch[2]}: ${nobleMatch[3].trim()}`,
        bodyLines: [],
      };
      continue;
    }
    current.bodyLines.push(line);
  }
  flush();
  return sections.filter((s) => (s.body || s.title) && s.title);
}

function insertCode(db, meta, sections) {
  const existing = db.prepare('SELECT id FROM legal_codes WHERE slug = ?').get(meta.slug);
  if (existing) return 0;
  const info = db.prepare(`
    INSERT INTO legal_codes (slug, title, short_title, subtitle, issuer, established, preamble, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(meta.slug, meta.title, meta.short_title, meta.subtitle, meta.issuer, meta.established, meta.preamble, meta.sort_order);
  const codeId = Number(info.lastInsertRowid);
  const insert = db.prepare(`
    INSERT INTO legal_sections (code_id, article, section_number, title, body, category, classification, sort_order, search_text)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const section of sections) {
    insert.run(
      codeId,
      section.article,
      section.section_number,
      section.title,
      section.body,
      section.category,
      section.classification,
      section.sort_order,
      section.search_text,
    );
  }
  return sections.length;
}

export function seedLegalCodes(db, audit) {
  const riftPath = path.join(SEED_DIR, 'code_of_the_rift.txt');
  const lexPath = path.join(SEED_DIR, 'lex_imperii.txt');
  if (!fs.existsSync(riftPath) || !fs.existsSync(lexPath)) {
    throw new Error('Official legal codices are missing from seed/');
  }

  const riftSections = parseCodeOfTheRift(fs.readFileSync(riftPath, 'utf8'));
  const lexSections = parseLexImperii(fs.readFileSync(lexPath, 'utf8'));
  if (riftSections.length < 20) throw new Error(`Code of the Rift parsed too few sections (${riftSections.length})`);
  if (lexSections.length < 20) throw new Error(`Lex Imperii parsed too few sections (${lexSections.length})`);

  const riftCount = insertCode(db, {
    slug: 'code-of-the-rift',
    title: 'The Code of the Rift',
    short_title: 'Code of the Rift',
    subtitle: 'Civil, criminal, diplomatic, and governmental laws of the Hold of The Rift',
    issuer: 'Jarl Yulius Fairir and Lady Regent Yavara Veloth',
    established: 'Under the authority of Jarl Yulius Fairir and Lady Regent Yavara Veloth',
    preamble: 'The Code of the Rift establishes the civil, criminal, diplomatic, and governmental laws of the Hold of The Rift and its subjects.',
    sort_order: 1,
  }, riftSections);

  const lexCount = insertCode(db, {
    slug: 'lex-imperii',
    title: 'Lex Imperii',
    short_title: 'Lex Imperii',
    subtitle: 'Imperial Law — The Empire is Law, and the Law is Sacred',
    issuer: 'Written by Cassian Ursa; Codified by Emperor Uriel Septim the First',
    established: 'Codified by Emperor Uriel Septim the First',
    preamble: 'The Lex Imperii shall serve as the supreme codification of Imperial authority.',
    sort_order: 2,
  }, lexSections);

  if (riftCount || lexCount) {
    audit?.(null, 'seed', 'laws', `Seeded Lawbook: Code of the Rift (${riftCount} sections), Lex Imperii (${lexCount} sections)`);
  }
  return { riftCount, lexCount, riftSections: riftSections.length, lexSections: lexSections.length };
}

export function searchLawbook(db, query, { code, category, classification } = {}) {
  const q = String(query || '').trim();
  const clauses = [];
  const params = [];
  if (code) {
    clauses.push('c.slug = ?');
    params.push(code);
  }
  if (category) {
    clauses.push('s.category = ?');
    params.push(category);
  }
  if (classification) {
    clauses.push('s.classification = ?');
    params.push(classification);
  }
  if (q) {
    clauses.push('(s.search_text LIKE ? OR s.title LIKE ? OR s.body LIKE ? OR s.section_number LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return db.prepare(`
    SELECT s.*, c.slug AS code_slug, c.short_title AS code_title, c.title AS code_full_title
    FROM legal_sections s
    JOIN legal_codes c ON c.id = s.code_id
    ${where}
    ORDER BY c.sort_order, s.sort_order
    LIMIT 200
  `).all(...params);
}
