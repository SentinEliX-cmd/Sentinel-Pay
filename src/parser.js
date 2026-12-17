// Sentinel Pay — M-PESA SMS parser. Pure ESM, no React, no DOM. Testable in Node.

const KSH_RE = /Ksh\s?([\d,]+(?:\.\d{1,2})?)/gi;

export function parseAmount(s) {
  if (s == null) return null;
  const n = parseFloat(String(s).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

export function detectType(text) {
  const t = text.toLowerCase();
  if (/revers/.test(t)) return 'REVERSAL';
  if (/\bpaid\b/.test(t)) return 'PAID';
  if (/fuliza|overdraft|okoa|\bloan\b/.test(t)) return 'LOAN';
  if (/\breceived\b/.test(t)) return 'RECEIVED';
  if (/\bsent\b|transferred/.test(t)) return 'SENT';
  if (/withdraw/.test(t)) return 'WITHDRAWN';
  if (/deposit/.test(t)) return 'DEPOSITED';
  return 'UNKNOWN';
}

// Direction of money flow relative to the user's M-PESA wallet.
export const OUTFLOW_TYPES = new Set(['SENT', 'PAID', 'WITHDRAWN']);
export const INFLOW_TYPES = new Set(['RECEIVED', 'LOAN', 'DEPOSITED', 'REVERSAL']);

function findAmounts(text) {
  const out = [];
  KSH_RE.lastIndex = 0;
  let m;
  while ((m = KSH_RE.exec(text)) !== null) {
    const v = parseAmount(m[1]);
    if (v != null) out.push({ idx: m.index, val: v });
  }
  return out;
}

export function extractDateTime(text) {
  const dM = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/);
  const tM = text.match(/\b(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?\b/i);
  if (!dM) return { date: null, time: null, datetime: null, hour: null };
  let year = dM[3];
  if (year.length === 2) year = (+year > 60 ? '19' : '20') + year;
  const mm = String(+dM[2]).padStart(2, '0');
  const dd = String(+dM[1]).padStart(2, '0');
  const date = `${year}-${mm}-${dd}`;
  let hour = null;
  let time = null;
  if (tM) {
    hour = +tM[1];
    const ap = (tM[3] || '').toUpperCase();
    if (ap === 'PM' && hour < 12) hour += 12;
    if (ap === 'AM' && hour === 12) hour = 0;
    const min = String(+tM[2]).padStart(2, '0');
    time = `${String(hour).padStart(2, '0')}:${min}`;
  }
  return { date, time, datetime: time ? `${date}T${time}` : date, hour };
}

export function extractCounterparty(text, type) {
  let cp = null;
  let merchantCode = null;
  let description = null;
  const phoneM = text.match(/(?:\+?254|0)(?:7|1)\d{8}\b/);
  const phone = phoneM ? phoneM[0] : null;

  if (type === 'RECEIVED') {
    const m = text.match(/received\s+(?:Ksh\s?[\d,]+(?:\.\d{1,2})?\s+)?from\s+(.+?)(?:\s+on\s+\d|\s+at\s+\d|\.|$)/i);
    if (m) cp = m[1];
  } else if (type === 'SENT') {
    const m = text.match(/sent\s+(?:Ksh\s?[\d,]+(?:\.\d{1,2})?\s+)?to\s+(.+?)(?:\s+on\s+\d|\s+at\s+\d|\.|$)/i);
    if (m) cp = m[1];
  } else if (type === 'PAID') {
    const m = text.match(/paid\s+(?:Ksh\s?[\d,]+(?:\.\d{1,2})?\s+)?(?:to\s+)?(.+?)\s+(?:\b(\d{4,8})\b\s+)?for\s+(.+?)(?:\s+on\s+\d|\s+at\s+\d|\.|$)/i);
    if (m) {
      cp = m[1];
      merchantCode = m[2] || null;
      description = m[3];
    } else {
      const m2 = text.match(/paid\s+(.+?)(?:\s+on\s+\d|\s+at\s+\d|\.|$)/i);
      if (m2) cp = m2[1];
    }
  } else if (type === 'WITHDRAWN' || type === 'DEPOSITED') {
    const m = text.match(/(?:withdrawn|deposited)\s+(?:Ksh\s?[\d,]+(?:\.\d{1,2})?\s+)?(?:from|at|to)\s+(.+?)(?:\s+on\s+\d|\s+at\s+\d|\.|$)/i);
    if (m) cp = m[1];
  }

  if (cp) {
    cp = cp.replace(/(?:\+?254|0)(?:7|1)\d{8}\b/g, '').replace(/\s{2,}/g, ' ').trim();
    if (!cp) cp = phone;
  } else {
    cp = phone;
  }
  return { counterparty: cp || null, phone, merchantCode, description };
}

export function parseMessage(raw) {
  const text = String(raw || '').trim();
  const base = {
    raw: text,
    type: 'UNKNOWN',
    amount: null,
    fee: null,
    balance: null,
    counterparty: null,
    phone: null,
    merchantCode: null,
    description: null,
    date: null,
    time: null,
    datetime: null,
    hour: null,
    parsed: false,
    reason: null,
  };
  if (!text) return base;

  const type = detectType(text);
  const amounts = findAmounts(text);
  const feeM = text.match(/transaction cost:?\s*Ksh\s?([\d,]+(?:\.\d{1,2})?)/i);
  const balM = text.match(/balance is\s*Ksh\s?([\d,]+(?:\.\d{1,2})?)/i);
  const fee = feeM ? parseAmount(feeM[1]) : null;
  const balance = balM ? parseAmount(balM[1]) : null;
  const inSpan = (m, idx) => m ? (idx >= m.index && idx < m.index + m[0].length) : false;
  const main = amounts.find((a) => !inSpan(feeM, a.idx) && !inSpan(balM, a.idx));
  const amount = main ? main.val : null;

  const dt = extractDateTime(text);
  const cp = extractCounterparty(text, type);

  const parsed = type !== 'UNKNOWN' && amount != null && dt.date != null;
  let reason = null;
  if (!parsed) {
    const missing = [];
    if (type === 'UNKNOWN') missing.push('transaction type');
    if (amount == null) missing.push('amount');
    if (dt.date == null) missing.push('date');
    reason = 'Unrecognized: missing ' + missing.join(', ');
  }

  return {
    ...base,
    type,
    amount,
    fee,
    balance,
    counterparty: cp.counterparty,
    phone: cp.phone,
    merchantCode: cp.merchantCode,
    description: cp.description,
    date: dt.date,
    time: dt.time,
    datetime: dt.datetime,
    hour: dt.hour,
    parsed,
    reason,
  };
}

// Split pasted/exported text into individual SMS messages.
export function splitMessages(text) {
  if (!text) return [];
  const blocks = text
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean);
  const out = [];
  for (const b of blocks) {
    const parts = b.split(/\n(?=\s*(?:Congratulations|M-PESA|Fuliza|M-Shwari)\b)/i);
    for (const p of parts) {
      const t = p.trim();
      if (t) out.push(t);
    }
  }
  return out;
}

export function parseMessages(text) {
  const msgs = splitMessages(text);
  const items = msgs.map((m, i) => ({ id: i, ...parseMessage(m) }));
  return {
    items,
    parsed: items.filter((i) => i.parsed),
    unparsed: items.filter((i) => !i.parsed),
  };
}