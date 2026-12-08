/**
 * Make It Rain — Contract tab (dynamic show-your-work).
 *
 * Follows the trip in the calculator, or the most recent saved trip in
 * the month when the form is empty. Shows only the rules that fired for
 * that trip, with the trip's own numbers — plus a "Not on this trip"
 * line. Worked examples, the pay scale, and sources live collapsed under
 * "Reference — kept short".
 */
import { useMemo, useState } from 'react';
import { calculateTripPay, getPerDiemRate, PAY_SCALE } from '@make-it-rain/pay-engine';
import type { TripPayResult } from '@make-it-rain/pay-engine';
import { fmtCents, type TripInput } from '../api';

interface Rule {
  id: string;
  title: string;
  section: string;
  body: (trip: TripInput, result: TripPayResult) => string;
  amount: (result: TripPayResult) => number | null;
  fires: (trip: TripInput, result: TripPayResult) => boolean;
}

const RULES: Rule[] = [
  {
    id: 'base',
    title: 'Base pay',
    section: '§5, §21.A.1',
    body: (t, r) => `${t.baseTfp} credited TFP × $${r.rate.toFixed(2)} per TFP.`,
    amount: (r) => r.lines.find((l) => l.label === 'Base pay')?.amount ?? null,
    fires: () => true,
  },
  {
    id: 'premium',
    title: 'Premium pay',
    section: '§5, §21.U',
    body: (t, r) =>
      `${r.premiumBaseTfp} TFP at the premium rate. Premium never prices a minimum-pay top-up — the ${t.mprTopUpTfp ?? 0} TFP top-up is excluded from the base.`,
    amount: (r) => r.lines.find((l) => /premium/.test(l.label))?.amount ?? null,
    fires: (t) => (t.premiumMultiplier ?? 1) > 1 || Boolean(t.reassignment),
  },
  {
    id: 'perdiem',
    title: 'Per diem',
    section: '§22.A',
    body: (t, r) =>
      `${(t.tafbMinutes / 60).toFixed(2)} hours away from base × $${r.perDiemRate.toFixed(2)}/hr. The rate steps up over time: $2.75 before Mar 2026, $2.80 after, $2.85 from Mar 2027.`,
    amount: (r) => r.lines.find((l) => l.label === 'Per diem')?.amount ?? null,
    fires: () => true,
  },
  {
    id: 'sit',
    title: 'Sit pay',
    section: '§21.T',
    body: (t) => `${t.sits} sit${t.sits === 1 ? '' : 's'} (ground time over 2:00 between flights) × 1.0 TFP each.`,
    amount: (r) => r.lines.find((l) => l.label === 'Sit pay')?.amount ?? null,
    fires: (t) => t.sits > 0,
  },
  {
    id: 'boarding',
    title: 'Boarding pay',
    section: '§21.A.2',
    body: (t) => `${t.boardings} boardings as working crew × 0.50 TFP each. Deadheads earn none.`,
    amount: (r) => r.lines.find((l) => l.label === 'Boarding pay')?.amount ?? null,
    fires: (t) => t.boardings > 0,
  },
  {
    id: 'apay',
    title: 'A pay (first FA)',
    section: '§21.G',
    body: (t) => `${t.aPayTfp} TFP flown or credited in the A position × $4.00.`,
    amount: (r) => r.lines.find((l) => l.label === 'A pay')?.amount ?? null,
    fires: (t) => (t.aPayTfp ?? 0) > 0,
  },
  {
    id: 'reserve',
    title: 'Reserve premium',
    section: '§11.G.2',
    body: (t) => `${t.reserveFlownTfp} TFP actually flown and/or on APSB × $2.50. Guarantee top-ups and MPRs don't earn it.`,
    amount: (r) => r.lines.find((l) => l.label === 'Reserve premium')?.amount ?? null,
    fires: (t) => (t.reserveFlownTfp ?? 0) > 0,
  },
  {
    id: 'mpr',
    title: 'Minimum pay rules',
    section: '§21.D',
    body: (t) =>
      `A ${t.mprTopUpTfp} TFP top-up brought this trip up to its minimum (duty-period, overnight, or sequence minimum). The top-up is paid at straight time and never earns premium.`,
    amount: () => null,
    fires: (t) => (t.mprTopUpTfp ?? 0) > 0,
  },
  {
    id: 'delay',
    title: 'Delay pay',
    section: '§21.J',
    body: () => 'Block delay pays 1.11 TFP per block hour; ground delay 0.5 TFP per hour. Only when a delay is at least 11 minutes.',
    amount: (r) => r.lines.find((l) => l.label === 'Delay pay')?.amount ?? null,
    fires: (t) => (t.blockDelayMinutes ?? 0) > 0 || (t.groundDelayMinutes ?? 0) > 0,
  },
  {
    id: 'stranded',
    title: 'Stranded pay',
    section: '§21.N',
    body: () => '1.0 TFP for every 4:00 stranded away from base.',
    amount: (r) => r.lines.find((l) => l.label === 'Stranded pay')?.amount ?? null,
    fires: (t) => (t.strandedMinutes ?? 0) > 0,
  },
  {
    id: 'reassign',
    title: 'Reassignment pay',
    section: '§10.R.4.g.1',
    body: (t) =>
      `Reassigned sequence pays 1.5x on the greater of actual (${t.reassignment?.actualFlyingTfp}) or scheduled (${t.reassignment?.scheduledFlyingTfp}) flying, day-for-day.`,
    amount: (r) => r.lines.find((l) => /premium/.test(l.label))?.amount ?? null,
    fires: (t) => Boolean(t.reassignment),
  },
  {
    id: 'intl',
    title: 'International override',
    section: '§21.I',
    body: (t) => `${t.intlTfp} TFP on flights into and out of the US × $1.50.`,
    amount: (r) => r.lines.find((l) => l.label === 'International override')?.amount ?? null,
    fires: (t) => (t.intlTfp ?? 0) > 0,
  },
];

const WORKED = [
  { n: '30030', date: 'Nov 2–3, 2026', total: 662.84, note: 'Plain 2-day trip. Base 10.0 TFP, 1 sit, 3 boardings, TAFB 41:17.' },
  { n: '011397', date: 'Nov 23–24, 2026', total: 1004.5, note: '2x trip with declined deadheads. Premium base 8.9 — the 2.2 TFP DPM top-up earns no premium (§21.U).' },
  { n: '40033', date: 'Dec 16–17, 2026', total: 620.05, note: '3 boardings, not 4 — the QX 2302 leg is a deadhead and earns no boarding pay.' },
];

export default function Contract({ trip, rate }: { trip: TripInput | null; rate: number }) {
  const [refOpen, setRefOpen] = useState(false);

  const priced = useMemo(() => {
    if (!trip || rate <= 0) return null;
    try {
      return calculateTripPay({
        ...trip,
        rate,
        premiumMultiplier: (trip.premiumMultiplier ?? 1) as 1 | 1.5 | 2 | 2.5 | 3,
        premiumBaseTfp: trip.premiumBaseTfp ?? undefined,
        reassignment: trip.reassignment ?? undefined,
      });
    } catch {
      return null;
    }
  }, [trip, rate]);

  if (!trip || !priced) {
    return (
      <div className="card">
        <div className="empty">
          <div className="empty-title">The rules behind your trip will show here</div>
          <div>Read a trip screenshot in Current Month, or save a trip, and this tab will explain every number on it.</div>
        </div>
        <Reference open={refOpen} onToggle={() => setRefOpen(!refOpen)} />
      </div>
    );
  }

  const fired = RULES.filter((r) => r.fires(trip, priced));
  const notFired = RULES.filter((r) => !r.fires(trip, priced));

  return (
    <div>
      <div className="card">
        <p className="section-label">Why Trip {trip.tripNumber} pays {fmtCents(Math.round(priced.total * 100))}</p>
        {fired.map((r) => {
          const amount = r.amount(priced);
          return (
            <div className="rule" key={r.id}>
              <div className="r-head">
                <span className="r-title">{r.title}</span>
                <span className="r-section">{r.section}</span>
              </div>
              <div className="r-body">{r.body(trip, priced)}</div>
              {amount !== null ? <div className="r-amount money">{fmtCents(Math.round(amount * 100))}</div> : null}
            </div>
          );
        })}
        <p className="small muted mt-16">
          Not on this trip: {notFired.map((r) => r.title).join(' · ') || '—'}
        </p>
      </div>
      <div className="card">
        <Reference open={refOpen} onToggle={() => setRefOpen(!refOpen)} />
      </div>
    </div>
  );
}

function Reference({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <div>
      <button type="button" className="link-btn" onClick={onToggle} style={{ fontSize: 'var(--fs-body)', color: 'var(--ink-soft)' }}>
        Reference — kept short {open ? '▾' : '▸'}
      </button>
      {open ? (
        <div className="ref-body">
        <h4>Worked examples</h4>
        {WORKED.map((w) => (
          <p key={w.n}>
            <strong>Trip {w.n}</strong> ({w.date}) — <span className="money">{fmtCents(Math.round(w.total * 100))}</span>. {w.note}
          </p>
        ))}
        <h4>Pay scale (§21.A.1, per TFP)</h4>
        <p>
          Step rates rise with seniority (you start at Step 1) and step up 3% on Mar 2, 2026 and Mar 2, 2027.
          Step 1 starts at $32.00, Step 5 at $42.50, Step 14 at $74.25 (2025 rates). Your rate is picked from
          this scale in Current Month.
        </p>
        <table className="lines">
          <thead>
            <tr>
              <th>Step</th>
              <th className="num">Mar 2025</th>
              <th className="num">Mar 2026</th>
              <th className="num">Mar 2027</th>
            </tr>
          </thead>
          <tbody>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map((y) => (
              <tr key={y}>
                <td>{y}</td>
                <td className="num">${PAY_SCALE['2025-03-02'][y].toFixed(2)}</td>
                <td className="num">${PAY_SCALE['2026-03-02'][y].toFixed(2)}</td>
                <td className="num">${PAY_SCALE['2027-03-02'][y].toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h4>Open questions</h4>
        <p>
          Per-diem minute proration is unverified. Whether lineholder 4k flying earns the 1.5x reserve 4k
          premium is unverified. The stranded-pay partial-block reading is the app's interpretation of §21.N
          with no real case to check it against yet.
        </p>
        <h4>Sources</h4>
        <p>
          2025–2028 Alaska Airlines CBA (TA2, ratified Feb 28, 2025, effective Mar 2, 2025). Per-diem rate
          for a trip date: ${getPerDiemRate('2026-11-01').toFixed(2)} from Mar 2026 ($2.75 before, $2.85
          from Mar 2027). There is no ratified “2022 CBA” — the prior agreement became amendable in Dec 2022.
        </p>
      </div>
      ) : null}
    </div>
  );
}
