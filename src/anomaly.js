// Sentinel Pay — forensic anomaly engine. Pure ESM, no React.

import { OUTFLOW_TYPES, INFLOW_TYPES } from './parser.js';

const SEV_RANK = { HIGH: 0, MEDIUM: 1, LOW: 2 };

function sev(s) { return SEV_RANK[s] ?? 3; }

function fmt(n) {
  return n == null ? '—' : 'Ksh ' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function delta(t) {
  const amt = t.amount || 0;
  if (INFLOW_TYPES.has(t.type)) return amt;
  if (OUTFLOW_TYPES.has(t.type)) return -(amt + (t.fee || 0));
  return 0;
}

// 1. Duplicate sends: same counterparty + same amount within 30 minutes.
function findDuplicates(txns) {
  const out = [];
  const sorted = [...txns].sort((a, b) => (a.datetime || '').localeCompare(b.datetime || ''));
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      const a = sorted[i], b = sorted[j];
      if (!a.counterparty || !b.counterparty) continue;
      if (a.counterparty.toLowerCase() !== b.counterparty.toLowerCase()) continue;
      if (a.amount == null || b.amount == null || a.amount !== b.amount) continue;
      const t1 = new Date(a.datetime), t2 = new Date(b.datetime);
      if (isNaN(t1) || isNaN(t2)) continue;
      const gapMin = Math.abs(t2 - t1) / 60000;
      if (gapMin <= 30) {
        out.push({
          severity: 'HIGH',
          rule: 'DUPLICATE',
          datetime: b.datetime,
          amount: b.amount,
          counterparty: b.counterparty,
          detail: `Same amount ${fmt(b.amount)} to ${b.counterparty} twice within ${Math.round(gapMin)} min — possible double-send or cloned transaction.`,
        });
      }
    }
  }
  return out;
}

// 2. Balance-chain break: balance_after != prev balance ± (amount + fee).
//    Catches missing, altered, or fabricated messages — the core forensics check.
function findBalanceBreaks(txns) {
  const out = [];
  const withBal = txns
    .filter((t) => t.balance != null && t.datetime)
    .sort((a, b) => a.datetime.localeCompare(b.datetime));
  for (let i = 1; i < withBal.length; i++) {
    const prev = withBal[i - 1], cur = withBal[i];
    const expected = prev.balance + delta(cur);
    const diff = cur.balance - expected;
    if (Math.abs(diff) > 0.01) {
      out.push({
        severity: 'HIGH',
        rule: 'BALANCE_BREAK',
        datetime: cur.datetime,
        amount: cur.amount,
        counterparty: cur.counterparty,
        detail: `Balance mismatch on ${cur.datetime}: expected ${fmt(expected)} (from ${fmt(prev.balance)} ${cur.type === 'RECEIVED' || INFLOW_TYPES.has(cur.type) ? '+' : '−'} ${fmt(cur.amount)}${cur.fee ? ' + fee ' + fmt(cur.fee) : ''}), message shows ${fmt(cur.balance)} (Δ ${fmt(Math.abs(diff))}) — message may be missing, altered, or fabricated.`,
      });
    }
  }
  return out;
}

// 3. Round-amount concentration (structuring / gambling-pattern indicator).
function findRoundAmounts(txns) {
  const big = txns.filter((t) => t.amount != null && t.amount >= 1000);
  if (big.length < 4) return [];
  const round = big.filter((t) => t.amount % 1000 === 0);
  const ratio = round.length / big.length;
  if (ratio < 0.4) return [];
  return [{
    severity: 'MEDIUM',
    rule: 'ROUND_AMOUNTS',
    datetime: null,
    amount: null,
    counterparty: null,
    detail: `${Math.round(ratio * 100)}% of transactions ≥ Ksh 1,000 are exact round amounts (${round.length}/${big.length}) — consistent with structuring or betting-style outflows.`,
  }];
}

// 4. Outliers: amount > 3× median.
function findLargeTransactions(txns) {
  const amounts = txns.map((t) => t.amount).filter((a) => a != null).sort((a, b) => a - b);
  if (amounts.length < 4) return [];
  const mid = Math.floor(amounts.length / 2);
  const median = amounts.length % 2 ? amounts[mid] : (amounts[mid - 1] + amounts[mid]) / 2;
  if (median <= 0) return [];
  const threshold = median * 3;
  return txns
    .filter((t) => t.amount != null && t.amount > threshold)
    .map((t) => ({
      severity: 'MEDIUM',
      rule: 'LARGE_TRANSACTION',
      datetime: t.datetime,
      amount: t.amount,
      counterparty: t.counterparty,
      detail: `${fmt(t.amount)} is >3× the median transaction (${fmt(median)}) — verify legitimacy.`,
    }));
}

// 5. Overnight activity (00:00–04:59).
function findOvernight(txns) {
  return txns
    .filter((t) => t.hour != null && t.hour < 5)
    .map((t) => ({
      severity: 'LOW',
      rule: 'OVERNIGHT',
      datetime: t.datetime,
      amount: t.amount,
      counterparty: t.counterparty,
      detail: `Transaction at ${t.time} — outside normal waking hours.`,
    }));
}

// 6. Velocity: more than 5 transactions inside any 60-minute window.
function findVelocity(txns) {
  const sorted = txns
    .filter((t) => t.datetime)
    .sort((a, b) => a.datetime.localeCompare(b.datetime));
  const out = [];
  let flaggedUntil = '';
  for (let i = 0; i < sorted.length; i++) {
    const t0 = new Date(sorted[i].datetime);
    let count = 0;
    for (let j = i; j < sorted.length; j++) {
      const t1 = new Date(sorted[j].datetime);
      if (t1 - t0 <= 3600000) count++;
      else break;
    }
    if (count > 5 && sorted[i].datetime > flaggedUntil) {
      out.push({
        severity: 'MEDIUM',
        rule: 'VELOCITY',
        datetime: sorted[i].datetime,
        amount: null,
        counterparty: null,
        detail: `${count} transactions within 60 minutes starting ${sorted[i].datetime} — burst activity.`,
      });
      flaggedUntil = sorted[Math.min(i + 5, sorted.length - 1)].datetime;
    }
  }
  return out;
}

// 7. Fee burden: fee > 10% of amount.
function findHighFees(txns) {
  return txns
    .filter((t) => t.fee != null && t.amount != null && t.amount > 0 && t.fee / t.amount > 0.10)
    .map((t) => ({
      severity: 'LOW',
      rule: 'HIGH_FEE',
      datetime: t.datetime,
      amount: t.amount,
      counterparty: t.counterparty,
      detail: `Fee ${fmt(t.fee)} is ${Math.round((t.fee / t.amount) * 100)}% of the ${fmt(t.amount)} transfer.`,
    }));
}

export function analyzeAnomalies(txns) {
  const findings = [
    ...findDuplicates(txns),
    ...findBalanceBreaks(txns),
    ...findRoundAmounts(txns),
    ...findLargeTransactions(txns),
    ...findOvernight(txns),
    ...findVelocity(txns),
    ...findHighFees(txns),
  ];
  findings.sort((a, b) => sev(a.severity) - sev(b.severity) || (a.datetime || '').localeCompare(b.datetime || ''));
  return findings;
}

export function summarize(txns) {
  const inflow = txns.filter((t) => INFLOW_TYPES.has(t.type)).reduce((s, t) => s + (t.amount || 0), 0);
  const outflow = txns.filter((t) => OUTFLOW_TYPES.has(t.type)).reduce((s, t) => s + (t.amount || 0), 0);
  const fees = txns.reduce((s, t) => s + (t.fee || 0), 0);
  return { inflow, outflow, fees, net: inflow - outflow };
}