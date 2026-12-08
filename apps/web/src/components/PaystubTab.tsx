/**
 * Make It Rain — Paystub tab.
 *
 * Upload a paystub → read it on your device → fix any misread lines →
 * pick the pay month and the trip month it covers (pay lags trips by a
 * month) → see every difference against your projected month, with a
 * plain-language reason, plus what's still unexplained.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { parsePaystubText, reconcilePaystub } from '@make-it-rain/parser';
import type { ParsedPaystub, PaystubLine as ParserPaystubLine } from '@make-it-rain/parser';
import { readFile } from '../ocr';
import {
  api,
  bidMonthLabel,
  fmtCents,
  prevBidMonth,
  bidMonthOf,
  type MonthState,
  type PaystubLine,
  type PaystubRecord,
} from '../api';

/** The October sample stub (Sera's), from the format brief — 14 Current lines. */
const OCTOBER_SAMPLE: { lines: PaystubLine[]; totalGrossCents: number; totalNetCents: number } = {
  lines: [
    { description: 'FA - 1.0 Trip Pay ($)', rate: 43.78, hours: 6.0, amountCents: 26268 },
    { description: 'FA - 1.5 Trip Pay ($)', rate: 65.67, hours: 2.1, amountCents: 13791 },
    { description: 'FA - 2.0 Trip Pay ($)', rate: 87.56, hours: 42.0, amountCents: 367752 },
    { description: 'FA - First FA Pay ($)', rate: 4.0, hours: 17.6, amountCents: 7040 },
    { description: 'FA - RON PerDiem (non-taxable)', rate: 2.8, hours: 95.77, amountCents: 26816 },
    { description: 'FA - DAY Per Diem (taxable)', rate: null, hours: 0, amountCents: 0 },
    { description: 'FA - Boarding Pay ($)', rate: 43.78, hours: 2.0, amountCents: 8756 },
    { description: 'Sit Pay ($)', rate: 43.78, hours: 1.0, amountCents: 4378 },
    { description: 'FA - Block Delay ($)', rate: 43.78, hours: 0.3, amountCents: 1313 },
    { description: 'FA - Delay Pay ($)', rate: 43.78, hours: 0.8, amountCents: 3502 },
    { description: 'Duty Period Minimum ($)', rate: 43.78, hours: 3.9, amountCents: 17074 },
    { description: 'Off - State Sick (Flight) ($)', rate: 43.78, hours: 15.2, amountCents: 66546 },
    { description: 'Off - Vacation (Flight) ($)', rate: 43.78, hours: 28.0, amountCents: 122584 },
    { description: 'Airport Parking', rate: null, hours: null, amountCents: 7500 },
  ],
  totalGrossCents: 673320,
  totalNetCents: 384168,
};

function toParserLine(l: PaystubLine): ParserPaystubLine {
  return { description: l.description, rate: l.rate, hours: l.hours, amountCents: l.amountCents };
}

export default function PaystubTab({ months }: { months: MonthState[] }) {
  const [file, setFile] = useState<File | null>(null);
  const [ocrStatus, setOcrStatus] = useState<string | null>(null);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [lines, setLines] = useState<PaystubLine[]>([]);
  const [totalGrossCents, setTotalGrossCents] = useState<number | null>(null);
  const [totalNetCents, setTotalNetCents] = useState<number | null>(null);
  const [stubRate, setStubRate] = useState<number | null>(null);
  const [payMonth, setPayMonth] = useState(bidMonthOf(new Date()));
  const [tripMonth, setTripMonth] = useState(prevBidMonth(bidMonthOf(new Date())));
  const [saved, setSaved] = useState<PaystubRecord[]>([]);
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadSaved = async () => {
    try {
      setSaved(await api.getPaystubs());
    } catch {
      /* paystubs are optional — the tab works without them */
    }
  };
  useEffect(() => {
    void loadSaved();
  }, []);

  const projectedMonth = months.find((m) => m.bidMonth === tripMonth) ?? null;

  const reconciliation = useMemo(() => {
    if (!projectedMonth || lines.length === 0) return null;
    const projectedGrossCents =
      projectedMonth.trips.reduce((s, t) => s + t.totalCents, 0) +
      Math.round(projectedMonth.credits.reduce((s, c) => s + c.tfp, 0) * projectedMonth.rate * 100);
    const stub: ParsedPaystub = {
      lines: lines.map(toParserLine),
      totalGrossCents,
      totalNetCents,
      rate: stubRate,
    };
    try {
      return reconcilePaystub(
        {
          bidMonth: projectedMonth.bidMonth,
          rate: projectedMonth.rate,
          trips: projectedMonth.trips.map((t) => ({
            tripNumber: t.tripNumber,
            totalCents: t.totalCents,
            lines: t.lines,
          })),
          credits: projectedMonth.credits.map((c) => ({ label: c.label, tfp: c.tfp })),
          projectedGrossCents,
        },
        stub,
      );
    } catch {
      return null;
    }
  }, [projectedMonth, lines, totalGrossCents, totalNetCents, stubRate]);

  const linesSumCents = lines.reduce((s, l) => s + l.amountCents, 0);

  async function readStub() {
    if (!file) return;
    setOcrError(null);
    setOcrStatus('Loading reader…');
    setOcrProgress(0);
    try {
      const text = await readFile(file, (status, p) => {
        setOcrStatus(status);
        setOcrProgress(p);
      });
      const parsed = parsePaystubText(text);
      setLines(parsed.lines);
      setTotalGrossCents(parsed.totalGrossCents);
      setTotalNetCents(parsed.totalNetCents);
      setStubRate(parsed.rate);
      setOcrStatus(null);
      if (parsed.lines.length === 0) {
        setOcrError('No pay lines were found in this file. Check the image is clear, or enter the lines by hand below.');
      }
    } catch (err) {
      setOcrStatus(null);
      setOcrError(err instanceof Error ? err.message : 'Could not read this paystub.');
    }
  }

  function loadSample() {
    setLines(OCTOBER_SAMPLE.lines.map((l) => ({ ...l })));
    setTotalGrossCents(OCTOBER_SAMPLE.totalGrossCents);
    setTotalNetCents(OCTOBER_SAMPLE.totalNetCents);
    setStubRate(43.78);
    setPayMonth('2026-10');
    setTripMonth('2026-09');
    setOcrError(null);
    setSaveNote(null);
  }

  function setLine(i: number, patch: Partial<PaystubLine>) {
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  async function saveStub() {
    setSaveError(null);
    try {
      await api.savePaystub({ tripMonth, payMonth, lines, totalGrossCents, totalNetCents });
      setSaveNote(`Paystub saved for ${bidMonthLabel(tripMonth)} trips (paid ${bidMonthLabel(payMonth)}).`);
      await loadSaved();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save this paystub.');
    }
  }

  return (
    <div>
      <div className="card">
        <p className="section-label">Reconcile a paystub</p>
        <p className="small muted" style={{ marginTop: 0 }}>
          Upload a paystub and line it up against the trips you saved for the month it pays for.
          Pay lags trips by a month — an October stub usually pays for September trips.
        </p>
        <div
          className="dropzone"
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            e.currentTarget.classList.add('drag');
          }}
          onDragLeave={(e) => e.currentTarget.classList.remove('drag')}
          onDrop={(e) => {
            e.preventDefault();
            e.currentTarget.classList.remove('drag');
            const f = e.dataTransfer.files?.[0];
            if (f) setFile(f);
          }}
        >
          <input
            ref={fileRef}
            type="file"
            accept="image/*,.pdf"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
          <p className="dz-title">{file ? file.name : 'Drop a paystub screenshot or PDF here'}</p>
          <p className="dz-sub">Read on your device — never uploaded. Only the pay figures are kept.</p>
        </div>
        {ocrStatus ? (
          <>
            <div className="progress">
              <div style={{ width: `${Math.round(ocrProgress * 100)}%` }} />
            </div>
            <p className="progress-label">{ocrStatus}</p>
          </>
        ) : null}
        {ocrError ? (
          <div className="notice notice-error mt-16">
            <p>{ocrError}</p>
          </div>
        ) : null}
        <div className="mt-16" style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button className="btn btn-primary" disabled={!file || !!ocrStatus} onClick={() => void readStub()}>
            Read paystub
          </button>
          <button className="btn btn-ghost" onClick={loadSample}>
            Load October sample
          </button>
        </div>

        <div className="field-row mt-24">
          <div className="field">
            <label>Pay month (on the stub)</label>
            <input
              className="input"
              type="month"
              value={payMonth}
              onChange={(e) => {
                if (!e.target.value) return;
                setPayMonth(e.target.value);
                setTripMonth(prevBidMonth(e.target.value));
              }}
            />
          </div>
          <div className="field">
            <label>Trip month (what it pays for)</label>
            <input
              className="input"
              type="month"
              value={tripMonth}
              onChange={(e) => e.target.value && setTripMonth(e.target.value)}
            />
            <div className="hint">Defaults to the month before the pay month — change it if yours differs.</div>
          </div>
        </div>
      </div>

      {lines.length > 0 ? (
        <div className="card">
          <p className="section-label">Paystub lines — check and fix</p>
          <table className="lines">
            <thead>
              <tr>
                <th>Description</th>
                <th className="num">Rate</th>
                <th className="num">Hours</th>
                <th className="num">Amount</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i}>
                  <td>
                    <input
                      className="input"
                      style={{ padding: '6px 8px', fontSize: 13 }}
                      value={l.description}
                      onChange={(e) => setLine(i, { description: e.target.value })}
                    />
                  </td>
                  <td className="num">
                    <input
                      className="input"
                      style={{ width: 76, padding: '6px 8px', fontSize: 13, textAlign: 'right' }}
                      type="number"
                      step="0.01"
                      value={l.rate ?? ''}
                      onChange={(e) => setLine(i, { rate: e.target.value === '' ? null : Number(e.target.value) })}
                    />
                  </td>
                  <td className="num">
                    <input
                      className="input"
                      style={{ width: 76, padding: '6px 8px', fontSize: 13, textAlign: 'right' }}
                      type="number"
                      step="0.01"
                      value={l.hours ?? ''}
                      onChange={(e) => setLine(i, { hours: e.target.value === '' ? null : Number(e.target.value) })}
                    />
                  </td>
                  <td className="num">
                    <input
                      className="input"
                      style={{ width: 92, padding: '6px 8px', fontSize: 13, textAlign: 'right' }}
                      type="number"
                      step="0.01"
                      value={(l.amountCents / 100).toFixed(2)}
                      onChange={(e) => setLine(i, { amountCents: Math.round(Number(e.target.value || 0) * 100) })}
                    />
                  </td>
                  <td>
                    <button className="btn-danger-ghost" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="totals-row">
            <span className="k">Lines add up to</span>
            <span className="v money">{fmtCents(linesSumCents)}</span>
          </div>
          <div className="field-row mt-16">
            <div className="field">
              <label>Total gross (stub)</label>
              <input
                className="input"
                type="number"
                step="0.01"
                value={totalGrossCents === null ? '' : (totalGrossCents / 100).toFixed(2)}
                onChange={(e) =>
                  setTotalGrossCents(e.target.value === '' ? null : Math.round(Number(e.target.value) * 100))
                }
              />
            </div>
            <div className="field">
              <label>Total net (stub)</label>
              <input
                className="input"
                type="number"
                step="0.01"
                value={totalNetCents === null ? '' : (totalNetCents / 100).toFixed(2)}
                onChange={(e) =>
                  setTotalNetCents(e.target.value === '' ? null : Math.round(Number(e.target.value) * 100))
                }
              />
            </div>
          </div>
          <button
            className="btn btn-ghost btn-small"
            onClick={() => setLines((ls) => [...ls, { description: '', rate: null, hours: null, amountCents: 0 }])}
          >
            Add a line
          </button>
        </div>
      ) : null}

      {reconciliation ? (
        <div className="card">
          <p className="section-label">
            Reconciliation — {bidMonthLabel(tripMonth)} trips vs the stub
          </p>
          {stubRate !== null && projectedMonth && stubRate !== projectedMonth.rate ? (
            <div className="notice notice-warn">
              <p>
                The stub's rate is ${stubRate.toFixed(2)}, but this month was priced at $
                {projectedMonth.rate.toFixed(2)}. Check the rate before trusting the comparison.
              </p>
            </div>
          ) : null}
          {!projectedMonth ? (
            <div className="notice notice-warn">
              <p>No trips are saved for {bidMonthLabel(tripMonth)} yet — save that month's trips first to reconcile against them.</p>
            </div>
          ) : null}
          <table className="lines">
            <thead>
              <tr>
                <th>Line</th>
                <th className="num">Projected</th>
                <th className="num">On stub</th>
                <th className="num">Difference</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {reconciliation.rows.map((r) => (
                <tr key={r.label}>
                  <td>
                    <div>{r.label}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{r.reason}</div>
                  </td>
                  <td className="num">{r.projectedCents === null ? '—' : fmtCents(r.projectedCents)}</td>
                  <td className="num">{r.stubCents === null ? '—' : fmtCents(r.stubCents)}</td>
                  <td className="num">{r.diffCents === 0 ? '—' : fmtCents(r.diffCents)}</td>
                  <td>
                    <span className={`pill ${r.status === 'match' ? 'pill-ok' : r.status === 'diff' ? 'pill-diff' : 'pill-neutral'}`}>
                      {r.status === 'match' ? 'Match' : r.status === 'diff' ? 'Diff' : r.status === 'stub-only' ? 'Stub only' : 'Projected only'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="totals-row">
            <span className="k">Projected gross</span>
            <span className="v money">{fmtCents(reconciliation.projectedGrossCents)}</span>
          </div>
          <div className="totals-row">
            <span className="k">Stub gross</span>
            <span className="v money">
              {reconciliation.stubGrossCents === null ? '—' : fmtCents(reconciliation.stubGrossCents)}
            </span>
          </div>
          <div className="totals-row">
            <span className="k">Still unexplained</span>
            <span className="v money">
              {reconciliation.residualCents === null ? '—' : fmtCents(reconciliation.residualCents)}
            </span>
          </div>
          <p className="small muted mt-16">{reconciliation.summary}</p>
          {saveNote ? (
            <div className="notice notice-info mt-16">
              <p>{saveNote}</p>
            </div>
          ) : null}
          {saveError ? (
            <div className="notice notice-error mt-16">
              <p>{saveError}</p>
            </div>
          ) : null}
          <button className="btn btn-accent mt-16" onClick={() => void saveStub()}>
            Save paystub
          </button>
        </div>
      ) : lines.length > 0 && !projectedMonth ? (
        <div className="card">
          <div className="notice notice-warn">
            <p>
              No trips are saved for {bidMonthLabel(tripMonth)} yet. Save that month's trips in Current Month,
              then come back here to reconcile.
            </p>
          </div>
          <button className="btn btn-accent" onClick={() => void saveStub()}>
            Save paystub anyway
          </button>
        </div>
      ) : null}

      {saved.length > 0 ? (
        <div className="card">
          <p className="section-label">Saved paystubs</p>
          {saved.map((s) => (
            <div className="kv" key={s.id}>
              <span className="k">
                {bidMonthLabel(s.tripMonth)} trips · paid {s.payMonth ? bidMonthLabel(s.payMonth) : '—'}
              </span>
              <span>
                <span className="v money">{s.totalGrossCents === null ? '—' : fmtCents(s.totalGrossCents)}</span>{' '}
                <button
                  className="btn-danger-ghost"
                  onClick={async () => {
                    await api.deletePaystub(s.id);
                    await loadSaved();
                  }}
                >
                  Remove
                </button>
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
