/**
 * Make It Rain — Dashboard.
 *
 * What this trip pays and the important numbers, separate from adding
 * trips: gross, estimated take-home, TFP, trips flown, premium and
 * delay totals, and year-to-date across saved months.
 */
import { useMemo } from 'react';
import { fmtCents, fmtDate, type MonthState, type TripRecord } from '../api';

function monthLabel(bidMonth: string): string {
  const [y, m] = bidMonth.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });
}

function totals(month: MonthState | undefined) {
  if (!month) return { tfp: 0, grossCents: 0, netCents: 0 };
  const tripTfp = month.trips.reduce((s, t) => s + t.baseTfp + t.sits + t.boardings * 0.5, 0);
  const creditTfp = month.credits.reduce((s, c) => s + c.tfp, 0);
  const grossCents =
    month.trips.reduce((s, t) => s + t.totalCents, 0) +
    Math.round(creditTfp * month.rate * 100);
  return {
    tfp: Math.round((tripTfp + creditTfp) * 10) / 10,
    grossCents,
    netCents: Math.round((grossCents * month.netPct) / 100),
  };
}

export default function Dashboard({
  months,
  bidMonth,
  onBidMonthChange,
  onAddTrip,
  onOpenHistory,
  onEditTrip,
}: {
  months: MonthState[];
  bidMonth: string;
  onBidMonthChange: (m: string) => void;
  onAddTrip: () => void;
  onOpenHistory: (m: string) => void;
  onEditTrip: (trip: TripRecord, month: MonthState) => void;
}) {
  const month = months.find((m) => m.bidMonth === bidMonth);
  const t = totals(month);

  const stats = useMemo(() => {
    if (!month) return null;
    const premiumTrips = month.trips.filter((x) => x.premiumMultiplier > 1).length;
    const delayCents = month.trips.reduce(
      (s, x) =>
        s +
        x.lines
          .filter((l) => l.label === 'Delay pay')
          .reduce((a, l) => a + Math.round(l.amount * 100), 0),
      0,
    );
    const perDiemCents = month.trips.reduce(
      (s, x) =>
        s +
        x.lines
          .filter((l) => l.label === 'Per diem')
          .reduce((a, l) => a + Math.round(l.amount * 100), 0),
      0,
    );
    return { premiumTrips, delayCents, perDiemCents };
  }, [month]);

  const year = bidMonth.slice(0, 4);
  const ytd = useMemo(() => {
    const inYear = months.filter((m) => m.bidMonth.startsWith(year));
    return {
      grossCents: inYear.reduce((s, m) => s + totals(m).grossCents, 0),
      tfp: Math.round(inYear.reduce((s, m) => s + totals(m).tfp, 0) * 10) / 10,
      months: inYear.length,
    };
  }, [months, year]);

  const recent = [...months].sort((a, b) => b.bidMonth.localeCompare(a.bidMonth)).slice(0, 6);

  return (
    <div>
      <div className="card hero">
        <div className="hero-top">
          <p className="hero-eyebrow">Month to date</p>
          <input
            className="input hero-month"
            type="month"
            value={bidMonth}
            onChange={(e) => e.target.value && onBidMonthChange(e.target.value)}
            aria-label="Pay month"
          />
        </div>
        <div className="hero-gross money">{fmtCents(t.grossCents)}</div>
        <p className="hero-takehome money">
          est. take-home {fmtCents(t.netCents)}
          {month ? <span className="hero-takehome-pct"> at {month.netPct}%</span> : null}
        </p>
        <p className="hero-sub">
          {month?.trips.length ?? 0} trip{(month?.trips.length ?? 0) === 1 ? '' : 's'}
        </p>
        {!month || month.trips.length === 0 ? (
          <p className="hero-empty">No trips saved for {monthLabel(bidMonth)} yet.</p>
        ) : null}
      </div>

      {month && stats ? (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
            gap: 12,
            marginTop: 16,
          }}
        >
          <div className="card">
            <div className="small muted">Avg per trip</div>
            <strong>
              {month.trips.length > 0
                ? fmtCents(Math.round(month.trips.reduce((sum, tr) => sum + tr.totalCents, 0) / month.trips.length))
                : '—'}
            </strong>
          </div>
          <div className="card">
            <div className="small muted">TFP</div>
            <strong>{t.tfp}</strong>
          </div>
          <div className="card">
            <div className="small muted">Delay pay</div>
            <strong>{fmtCents(stats.delayCents)}</strong>
          </div>
          <div className="card">
            <div className="small muted">Per diem</div>
            <strong>{fmtCents(stats.perDiemCents)}</strong>
          </div>
        </div>
      ) : null}

      {month && month.trips.length > 0 ? (
        <div className="card mt-16">
          <p className="section-label">Trips in {monthLabel(bidMonth)}</p>
          {[...month.trips]
            .sort((a, b) => a.tripDate.localeCompare(b.tripDate))
            .map((trip) => (
              <div
                key={trip.id}
                role="button"
                onClick={() => onOpenHistory(bidMonth)}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '8px 0',
                  borderBottom: '1px solid var(--border)',
                  cursor: 'pointer',
                }}
              >
                <span>
                  Trip {trip.tripNumber}
                  {trip.manuallyEdited ? <span className="edited-badge">Edited</span> : null}
                  {trip.reassignment
                    ? ' · 1.5x reassignment'
                    : trip.premiumMultiplier > 1
                      ? ` · ${trip.premiumMultiplier}x`
                      : ''}
                  <span className="small muted"> · {fmtDate(trip.tripDate)} · {Math.round((trip.baseTfp + trip.sits + trip.boardings * 0.5) * 10) / 10} TFP</span>
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong>{fmtCents(trip.totalCents)}</strong>
                  <button
                    type="button"
                    className="btn btn-ghost btn-small"
                    onClick={(e) => {
                      e.stopPropagation();
                      onEditTrip(trip, month);
                    }}
                  >
                    Edit
                  </button>
                </span>
              </div>
            ))}
          {month.credits.length > 0 ? (
            <p className="small muted" style={{ marginTop: 10 }}>
              Plus {month.credits.reduce((s, c) => s + c.tfp, 0)} TFP credited days (
              {month.credits.map((c) => c.label).join(', ')}).
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="card mt-16">
        <p className="section-label">{year} so far</p>
        <p style={{ margin: '6px 0 0' }}>
          <strong>{fmtCents(ytd.grossCents)}</strong> gross · {ytd.tfp} TFP · {ytd.months}{' '}
          month{ytd.months === 1 ? '' : 's'} saved
        </p>
        {recent.length > 1 ? (
          <div style={{ marginTop: 10 }}>
            {recent.map((m) => (
              <div
                key={m.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '12px 0',
                  borderBottom: '1px solid var(--border)',
                }}
              >
                <button
                  className="btn btn-ghost btn-small"
                  style={{ padding: '6px 14px' }}
                  onClick={() => onOpenHistory(m.bidMonth)}
                >
                  {monthLabel(m.bidMonth)}
                </button>
                <span>
                  {fmtCents(totals(m).grossCents)}
                  <span className="small muted"> · {totals(m).tfp} TFP</span>
                </span>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <button className="btn btn-primary mt-24" style={{ width: '100%' }} onClick={onAddTrip}>
        Add a trip
      </button>
    </div>
  );
}
