export function csvEscape(value) {
  const s = value == null ? '' : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv(rows, columns) {
  const header = columns.map((c) => csvEscape(c.label)).join(',');
  const lines = rows.map((row) => columns.map((c) => csvEscape(typeof c.value === 'function' ? c.value(row) : row[c.key])).join(','));
  return [header, ...lines].join('\n');
}

export function sendCsv(res, filename, csv) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
}

export function asInt(value, fallback = 0) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

export function asFloat(value, fallback = 0) {
  const n = Number.parseFloat(value);
  return Number.isFinite(n) ? n : fallback;
}

export function clean(value, fallback = '') {
  if (value == null) return fallback;
  return String(value).trim();
}

export function monthlyWage(amount, bonus, cycle) {
  const total = Number(amount || 0) + Number(bonus || 0);
  if (cycle === 'weekly') return total * 4;
  if (cycle === 'biweekly') return total * 2;
  if (cycle === 'per-task') return total;
  return total;
}

export function makeInviteCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let body = '';
  for (let i = 0; i < 8; i += 1) body += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `RIFT-${body.slice(0, 4)}-${body.slice(4)}`;
}

export function receiptText({ holding, payment, recorder }) {
  const amount = `${payment.amount} Septims`;
  const kind = payment.kind === 'partial' ? 'Partial payment' : payment.kind === 'overpayment' ? 'Overpayment' : 'Rent payment';
  return [
    '══════════════════════════════════════',
    '     COURT OF THE RIFT  ·  RIFTEN',
    '        City of Oaths — Chancery',
    '══════════════════════════════════════',
    '',
    'RENT RECEIPT',
    `Seal: ${payment.receipt_code}`,
    '',
    `Holding: ${holding.name}`,
    `Hold: ${holding.hold}${holding.district ? ` · ${holding.district}` : ''}`,
    `Holder: ${holding.owner || 'Unrecorded'}`,
    `Class: ${holding.class || '—'}`,
    '',
    `${kind}: ${amount}`,
    `Date: ${payment.paid_on}`,
    `Rent status: ${holding.rent_status}`,
    payment.notes ? `Notes: ${payment.notes}` : null,
    '',
    `Recorded by: ${recorder || payment.recorded_by_name || 'Chancery'}`,
    '',
    'Sworn and entered in the Holdings Ledger of Riften.',
    'By the Oaths of the City, this receipt stands.',
    '══════════════════════════════════════',
  ].filter((line) => line !== null).join('\n');
}
