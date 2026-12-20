import fs from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';

function decodeXml(value) {
  return String(value ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

function colToIndex(col) {
  let n = 0;
  for (const ch of col) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  const strings = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let match;
  while ((match = siRe.exec(xml))) {
    const texts = [...match[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1]));
    strings.push(texts.join(''));
  }
  return strings;
}

function cellValue(attrs, inner, shared) {
  const typeMatch = /\bt="([^"]+)"/.exec(attrs);
  const type = typeMatch ? typeMatch[1] : '';
  if (type === 'inlineStr') {
    const texts = [...inner.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => decodeXml(m[1]));
    return texts.join('');
  }
  const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
  if (!vMatch) return '';
  const raw = decodeXml(vMatch[1]);
  if (type === 's') return shared[Number(raw)] ?? '';
  if (type === 'b') return raw === '1' ? 'TRUE' : 'FALSE';
  return raw;
}

function parseSheet(xml, shared) {
  const rows = new Map();
  const cellRe = /<c\b([^>]*)\/>|<c\b([^>]*)>([\s\S]*?)<\/c>/g;
  let match;
  while ((match = cellRe.exec(xml))) {
    const attrs = match[1] || match[2] || '';
    const inner = match[3] || '';
    const refMatch = /\br="([A-Z]+)(\d+)"/.exec(attrs);
    if (!refMatch) continue;
    const col = colToIndex(refMatch[1]);
    const row = Number(refMatch[2]);
    if (!rows.has(row)) rows.set(row, new Map());
    rows.get(row).set(col, cellValue(attrs, inner, shared));
  }
  return rows;
}

function sheetRowsAsObjects(rows, headerRow) {
  const header = rows.get(headerRow);
  if (!header) return [];
  const columns = [...header.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([idx, name]) => ({ idx, name: String(name || '').trim() }));
  const maxRow = Math.max(...rows.keys());
  const objects = [];
  for (let r = headerRow + 1; r <= maxRow; r += 1) {
    const row = rows.get(r);
    if (!row) continue;
    const obj = {};
    let any = false;
    for (const col of columns) {
      const value = row.has(col.idx) ? String(row.get(col.idx)).trim() : '';
      obj[col.name] = value;
      if (value) any = true;
    }
    if (any) objects.push(obj);
  }
  return objects;
}

export function excelSerialToIso(serial) {
  const n = Number(serial);
  if (!Number.isFinite(n) || n <= 0) return '';
  const utc = Date.UTC(1899, 11, 30) + Math.round(n) * 86400000;
  return new Date(utc).toISOString().slice(0, 10);
}

export function parseHoldingsLedger(filePath) {
  const buf = fs.readFileSync(filePath);
  const zip = unzipSync(new Uint8Array(buf));
  const read = (name) => (zip[name] ? strFromU8(zip[name]) : '');

  const workbook = read('xl/workbook.xml');
  const rels = read('xl/_rels/workbook.xml.rels');
  const shared = parseSharedStrings(read('xl/sharedStrings.xml'));

  const ridToTarget = {};
  for (const rel of rels.matchAll(/<Relationship\b([^>]*)\/>/g)) {
    const id = /\bId="([^"]+)"/.exec(rel[1])?.[1];
    let target = /\bTarget="([^"]+)"/.exec(rel[1])?.[1] || '';
    if (target.startsWith('/')) target = target.slice(1);
    else if (!target.startsWith('xl/')) target = `xl/${target}`;
    if (id) ridToTarget[id] = target;
  }

  const sheets = {};
  for (const sheet of workbook.matchAll(/<sheet\b([^>]*)\/>/g)) {
    const name = decodeXml(/\bname="([^"]+)"/.exec(sheet[1])?.[1] || '');
    const rid = /\br:id="([^"]+)"/.exec(sheet[1])?.[1];
    const target = ridToTarget[rid];
    if (name && target) sheets[name] = parseSheet(read(target), shared);
  }

  const holdingsSheet = sheets.Holdings;
  if (!holdingsSheet) throw new Error('Holdings sheet missing from ledger workbook');

  const holdings = sheetRowsAsObjects(holdingsSheet, 3)
    .filter((row) => row['Holding Name'])
    .map((row) => ({
      hold: row['Hold / Settlement'] || '',
      district: row.District || '',
      name: row['Holding Name'] || '',
      former_names: row['Former Name(s)'] || '',
      class: row.Class || '',
      owner: row.Owner || '',
      previous_owners: row['Previous Owner(s)'] || '',
      safe_no: row['Safe No.'] || '',
      safe_status: row['Safe Status'] || '',
      rent_status: row['Rent Status'] || 'Not recorded',
      rent_last_paid: row['Rent Last Paid'] || '',
      description: row.Description || '',
      notes: row.Notes || '',
    }));

  const noticesSheet = sheets.Notices;
  const notices = noticesSheet
    ? sheetRowsAsObjects(noticesSheet, 3)
        .filter((row) => row.Notice)
        .map((row) => ({
          posted_on: excelSerialToIso(row.Date) || row.Date || '',
          ingame_date: row['In-game date'] || '',
          body: row.Notice || '',
          holding: row.Holding || '',
        }))
    : [];

  return { holdings, notices };
}
