# Sentinel Pay — M-PESA Transaction Analyzer

Forensic review tool for M-PESA SMS exports. Paste or upload confirmation messages;
Sentinel Pay parses every transaction, runs anomaly rules, and exports structured CSV.
**100% client-side — M-PESA data never leaves your machine.**

## Features

- **Parser** — receives, sends, paybill/till payments, withdrawals, deposits, Fuliza/loans, reversals. Extracts amount, fee, counterparty, phone, merchant code, description, datetime, balance-after. Unparseable messages are kept in a review bucket (nothing silently dropped).
- **Forensic anomaly engine**
  - `DUPLICATE` (HIGH) — same counterparty + amount within 30 min (double-send / clone)
  - `BALANCE_BREAK` (HIGH) — balance-after doesn't match previous balance ± amount ± fee → missing, altered, or fabricated message
  - `ROUND_AMOUNTS` (MEDIUM) — >40% of transfers ≥ Ksh 1,000 are exact round amounts (structuring/betting pattern)
  - `LARGE_TRANSACTION` (MEDIUM) — amount > 3× median
  - `VELOCITY` (MEDIUM) — >5 transactions in any 60-minute window
  - `OVERNIGHT` (LOW) — activity 00:00–04:59
  - `HIGH_FEE` (LOW) — fee > 10% of amount
- **CSV export** — transactions + anomalies, forensic-report ready.

## Run

```bash
npm install
npm run dev        # http://localhost:5175
npm test           # parser + anomaly engine tests (no framework, plain node)
npm run build      # production bundle in dist/
```

## Stack

Vite + React 18. Parser and anomaly engine are pure ESM modules (`src/parser.js`,
`src/anomaly.js`) with zero UI dependencies — testable headlessly in Node.

## Part of the Eli Kipkorir portfolio

Companion projects: AXIS-LITE (AI security agent), Sentinel (YOLO11 CCTV threat
detection), GHOST (CTF RAG assistant), LabDoctor (Windows lab diagnostics).