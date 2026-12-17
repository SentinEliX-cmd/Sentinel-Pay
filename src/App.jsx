import { useMemo, useRef, useState } from 'react';
import { parseMessages } from './parser.js';
import { analyzeAnomalies, summarize } from './anomaly.js';
import { transactionsCsv, anomaliesCsv, download } from './csv.js';
import { SAMPLE_SMS } from './sampleData.js';

const TYPES = ['ALL', 'RECEIVED', 'SENT', 'PAID', 'LOAN', 'WITHDRAWN', 'DEPOSITED', 'REVERSAL', 'UNKNOWN'];

function fmtKsh(n) {
  return n == null ? '—' : 'KSh ' + n.toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function SeverityBadge({ sev }) {
  return <span className={`badge badge-${sev.toLowerCase()}`}>{sev}</span>;
}

export default function App() {
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const fileRef = useRef(null);

  const analyze = (src) => {
    const r = parseMessages(src);
    const findings = analyzeAnomalies(r.parsed);
    setResult({ ...r, findings, summary: summarize(r.parsed) });
  };

  const onFile = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      setText(String(reader.result));
      analyze(String(reader.result));
    };
    reader.readAsText(f);
  };

  const visible = useMemo(() => {
    if (!result) return [];
    let items = [...result.parsed].sort((a, b) => (a.datetime || '').localeCompare(b.datetime || ''));
    if (typeFilter !== 'ALL') items = items.filter((t) => t.type === typeFilter);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      items = items.filter((t) =>
        (t.counterparty || '').toLowerCase().includes(q) ||
        (t.raw || '').toLowerCase().includes(q) ||
        (t.description || '').toLowerCase().includes(q)
      );
    }
    return items;
  }, [result, typeFilter, search]);

  const counts = useMemo(() => {
    if (!result) return {};
    const c = {};
    for (const f of result.findings) c[f.severity] = (c[f.severity] || 0) + 1;
    return c;
  }, [result]);

  return (
    <div className="app">
      <header>
        <h1>SENTINEL PAY <span className="ver">v2.0</span></h1>
        <p className="sub">M-PESA Transaction Analyzer — parse, forensics, export</p>
        <p className="privacy">All processing happens locally in your browser. No data leaves this device.</p>
      </header>

      <section className="panel">
        <h2>1. Input</h2>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Paste M-PESA confirmation SMS messages here (one message per paragraph)…"
          rows={8}
        />
        <div className="row">
          <button className="primary" onClick={() => analyze(text)} disabled={!text.trim()}>Analyze</button>
          <button onClick={() => { setText(SAMPLE_SMS); analyze(SAMPLE_SMS); }}>Load sample data</button>
          <button onClick={() => fileRef.current?.click()}>Upload .txt</button>
          <input ref={fileRef} type="file" accept=".txt,text/plain" onChange={onFile} hidden />
          <button onClick={() => { setText(''); setResult(null); }}>Clear</button>
        </div>
      </section>

      {result && (
        <>
          <section className="panel">
            <h2>2. Summary</h2>
            <div className="cards">
              <div className="card"><span className="k">Messages</span><span className="v">{result.items.length}</span></div>
              <div className="card"><span className="k">Parsed</span><span className="v">{result.parsed.length}</span></div>
              <div className="card"><span className="k">Unparsed</span><span className="v warn">{result.unparsed.length}</span></div>
              <div className="card"><span className="k">Inflow</span><span className="v in">{fmtKsh(result.summary.inflow)}</span></div>
              <div className="card"><span className="k">Outflow</span><span className="v out">{fmtKsh(result.summary.outflow)}</span></div>
              <div className="card"><span className="k">Fees</span><span className="v">{fmtKsh(result.summary.fees)}</span></div>
              <div className="card"><span className="k">Net</span><span className="v">{fmtKsh(result.summary.net)}</span></div>
              <div className={`card ${counts.HIGH ? 'alert' : ''}`}>
                <span className="k">Anomalies</span>
                <span className="v">{result.findings.length}
                  {counts.HIGH ? <em className="hi"> {counts.HIGH} HIGH</em> : null}
                  {counts.MEDIUM ? <em className="md"> {counts.MEDIUM} MED</em> : null}
                  {counts.LOW ? <em className="lo"> {counts.LOW} LOW</em> : null}
                </span>
              </div>
            </div>
            <div className="row">
              <button onClick={() => download('sentinel_pay_transactions.csv', transactionsCsv(result.items))}>Export transactions CSV</button>
              <button onClick={() => download('sentinel_pay_anomalies.csv', anomaliesCsv(result.findings))}>Export anomalies CSV</button>
            </div>
          </section>

          <section className="panel">
            <h2>3. Anomaly Findings</h2>
            {result.findings.length === 0 && <p className="muted">No anomalies detected.</p>}
            <ul className="findings">
              {result.findings.map((f, i) => (
                <li key={i} className={`finding sev-${f.severity.toLowerCase()}`}>
                  <SeverityBadge sev={f.severity} />
                  <span className="rule">{f.rule}</span>
                  <span className="detail">{f.detail}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="panel">
            <h2>4. Transactions</h2>
            <div className="row">
              {TYPES.map((t) => (
                <button key={t} className={`chip ${typeFilter === t ? 'active' : ''}`} onClick={() => setTypeFilter(t)}>{t}</button>
              ))}
            </div>
            <input className="search" placeholder="Search counterparty, description, raw text…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="tablewrap">
              <table>
                <thead>
                  <tr><th>When</th><th>Type</th><th>Amount</th><th>Fee</th><th>Counterparty</th><th>Detail</th><th>Balance</th></tr>
                </thead>
                <tbody>
                  {visible.map((t) => (
                    <tr key={t.id} className={t.type === 'SENT' || t.type === 'PAID' || t.type === 'WITHDRAWN' ? 'out-row' : 'in-row'}>
                      <td className="mono">{t.datetime || '—'}</td>
                      <td><span className={`type type-${t.type.toLowerCase()}`}>{t.type}</span></td>
                      <td className="mono num">{fmtKsh(t.amount)}</td>
                      <td className="mono num">{t.fee ? fmtKsh(t.fee) : '—'}</td>
                      <td>{t.counterparty || '—'}</td>
                      <td className="muted">{t.description || t.merchantCode || ''}</td>
                      <td className="mono num">{t.balance != null ? fmtKsh(t.balance) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {result.unparsed.length > 0 && (
            <section className="panel">
              <h2>5. Unparsed Messages ({result.unparsed.length})</h2>
              <p className="muted">Kept for manual review — nothing is silently dropped.</p>
              <ul className="unparsed">
                {result.unparsed.map((u) => (
                  <li key={u.id}><span className="reason">{u.reason}</span><span className="mono raw">{u.raw}</span></li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <footer>
        <p className="muted">Sentinel Pay — forensic review of M-PESA SMS exports. Duplicate detection, balance-chain verification, overnight/velocity/round-amount analysis.</p>
      </footer>
    </div>
  );
}