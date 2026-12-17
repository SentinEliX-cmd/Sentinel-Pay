// Sentinel Pay — parser + anomaly engine tests. Run: node test/parser.test.mjs
import assert from 'node:assert/strict';
import { parseAmount, detectType, extractDateTime, parseMessages } from '../src/parser.js';
import { analyzeAnomalies, summarize } from '../src/anomaly.js';
import { SAMPLE_SMS } from '../src/sampleData.js';

let passed = 0;
function t(name, fn) {
  fn();
  passed++;
  console.log('  ok -', name);
}

console.log('parser:');

t('parseAmount handles commas', () => {
  assert.equal(parseAmount('1,500.00'), 1500);
  assert.equal(parseAmount('45000'), 45000);
  assert.equal(parseAmount(null), null);
});

t('detectType: received / sent / paid / loan / reversal', () => {
  assert.equal(detectType('You have received Ksh500.00 from X'), 'RECEIVED');
  assert.equal(detectType('You have sent Ksh500.00 to X'), 'SENT');
  assert.equal(detectType('You have paid ACME 554433 for GOODS'), 'PAID');
  assert.equal(detectType('Fuliza: overdraft facility of Ksh500.00'), 'LOAN');
  assert.equal(detectType('Ksh27.00 has been reversed to your account'), 'REVERSAL');
  // paybill for a loan repayment must stay PAID, not LOAN
  assert.equal(detectType('You have paid SAFEBAOCO for LOAN REPAYMENT'), 'PAID');
});

t('extractDateTime builds ISO-ish datetime with AM/PM', () => {
  const d = extractDateTime('You have received Ksh1,500.00 from X on 08/12/26 at 9:15 AM. Balance is Ksh12,500.00.');
  assert.equal(d.date, '2026-12-08');
  assert.equal(d.time, '09:15');
  assert.equal(d.hour, 9);
  const pm = extractDateTime('sent Ksh100 to Y on 10/12/26 at 1:42 PM');
  assert.equal(pm.hour, 13);
  const am12 = extractDateTime('on 11/12/26 at 12:05 AM');
  assert.equal(am12.hour, 0);
});

t('full parse of a received message', () => {
  const msg = 'Congratulations. You have received Ksh2,500.00 from MARY WANJIRU on 08/12/26 at 9:15 AM. Transaction cost: Ksh0.00. New M-PESA balance is Ksh12,500.00. M-PESA';
  const [item] = parseMessages(msg).items;
  assert.equal(item.type, 'RECEIVED');
  assert.equal(item.amount, 2500);
  assert.equal(item.fee, 0);
  assert.equal(item.balance, 12500);
  assert.equal(item.counterparty, 'MARY WANJIRU');
  assert.equal(item.datetime, '2026-12-08T09:15');
  assert.equal(item.parsed, true);
});

t('full parse of a paid (paybill) message', () => {
  const msg = 'Congratulations. You have paid Ksh1,850.00 to KENYA POWER 520520 for ELECTRICITY on 09/12/26 at 8:05 AM. Transaction cost: Ksh0.00. New M-PESA balance is Ksh9,123.00. M-PESA';
  const [item] = parseMessages(msg).items;
  assert.equal(item.type, 'PAID');
  assert.equal(item.amount, 1850);
  assert.equal(item.counterparty, 'KENYA POWER');
  assert.equal(item.merchantCode, '520520');
  assert.equal(item.description, 'ELECTRICITY');
});

t('garbled message lands in unparsed with a reason', () => {
  const r = parseMessages('M-PESA: Your transaction of Ksh was not completed due to insufficient balance.');
  assert.equal(r.parsed.length, 0);
  assert.equal(r.unparsed.length, 1);
  assert.match(r.unparsed[0].reason, /Unrecognized/);
});

console.log('anomaly engine (sample dataset):');

const r = parseMessages(SAMPLE_SMS);
const findings = analyzeAnomalies(r.parsed);
const byRule = {};
for (const f of findings) byRule[f.rule] = (byRule[f.rule] || 0) + 1;

t('sample: 12 parsed + 1 unparsed', () => {
  assert.equal(r.parsed.length, 12);
  assert.equal(r.unparsed.length, 1);
});

t('sample: duplicate pair detected (HIGH)', () => {
  assert.ok((byRule.DUPLICATE || 0) >= 1, 'expected DUPLICATE finding, got ' + JSON.stringify(byRule));
});

t('sample: planted balance break detected (HIGH)', () => {
  const bb = findings.filter((f) => f.rule === 'BALANCE_BREAK');
  assert.equal(bb.length, 1);
  assert.match(bb[0].detail, /expected Ksh 51,088\.00/);
});

t('sample: overnight transaction flagged (LOW)', () => {
  assert.ok((byRule.OVERNIGHT || 0) >= 1);
});

t('sample: round-amount concentration flagged (MEDIUM)', () => {
  assert.ok((byRule.ROUND_AMOUNTS || 0) === 1);
});

t('sample: large outliers flagged (45,000 and 10,000 vs 3x median)', () => {
  assert.equal(byRule.LARGE_TRANSACTION, 2);
});

t('summary totals', () => {
  const s = summarize(r.parsed);
  assert.equal(s.inflow, 58500);   // 2500 + 10000 + 45000 + 1000 (Fuliza)
  assert.equal(s.outflow, 16750);  // 1500+1850+5000+1200+1200+3500+2000+500
  assert.equal(s.fees, 162);       // 27+54+27+27+27
  assert.equal(s.net, 41750);
});

console.log(`\nALL ${passed} TESTS PASSED`);