// Sentinel Pay — CSV export helpers. Pure ESM.

function esc(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function toCsv(rows, headers) {
  return [headers.join(','), ...rows.map((r) => headers.map((h) => esc(r[h])).join(','))].join('\r\n');
}

export function transactionsCsv(items) {
  const headers = ['id', 'datetime', 'type', 'amount', 'fee', 'counterparty', 'phone', 'merchant_code', 'description', 'balance_after', 'raw'];
  return toCsv(items, headers);
}

export function anomaliesCsv(findings) {
  const headers = ['severity', 'rule', 'datetime', 'amount', 'counterparty', 'detail'];
  return toCsv(findings, headers);
}

export function download(filename, text) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}