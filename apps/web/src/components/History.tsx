/**
 * Make It Rain — History tab.
 *
 * Past bid months, each with TFP, gross, and take-home. Tap a month to
 * open it in Add a Trip.
 */
import { useEffect, useState } from 'react';
import { api, bidMonthLabel, fmtCents, fmtDate, type MonthState, type MonthSummary } from '../api';

export default function History({
  onOpenMonth,
  fullMonths,
  focusMonth,
}: {
  onOpenMonth: (bidMonth: string) => void;
  fullMonths: MonthState[];
  focusMonth: string | null;
}) {
  const [expanded, setExpanded] = useState<string | null>(focusMonth);
  const [months, setMonths] = useState<MonthSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [openTrip, setOpenTrip] = useState<string | null>(null);

  async function load() {
    try {
      const list = await api.getMonths();
      setMonths(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load history.');
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function remove(id: string, bidMonth: string) {
    if (!window.confirm(`Delete ${bidMonthLabel(bidMonth)} and all its trips?`)) return;
    setDeleting(id);
    try {
      await api.deleteMonth(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete that month.');
    } finally {
      setDeleting(null);
    }
  }

  if (error) {
    return (
      <div className="notice notice-error">
        <p>{error}</p>
      </div>
    );
  }

  if (months.length === 0) {
    return (
      <div className="card">
        <div className="empty">
          <div className="empty-title">No saved months yet</div>
          <div>Save your first trip in Add a Trip and it will show up here.</div>
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <p className="section-label">Saved months</p>
      {months.map((m, mi) => (
        <div key={m.id} style={mi > 0 ? { borderTop: '2px solid var(--gold)', marginTop: 6 } : undefined}>
        <div
          className="trip-row"
          onClick={() => setExpanded(expanded === m.bidMonth ? null : m.bidMonth)}
        >
          <div>
            <div className="t-num">{bidMonthLabel(m.bidMonth)}</div>
            <div className="t-meta">
              {m.tripCount} {m.tripCount === 1 ? 'trip' : 'trips'} · {m.tfpTotal} TFP ·{' '}
              <span style={{ whiteSpace: 'nowrap' }}>
                take-home {fmtCents(Math.round((m.grossCents * m.netPct) / 100))}
              </span>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="t-total money">{fmtCents(m.grossCents)}</span>
            <button
              className="btn-danger-ghost"
              disabled={deleting === m.id}
              onClick={async (e) => {
                e.stopPropagation();
                await remove(m.id, m.bidMonth);
              }}
            >
              Delete
            </button>
          </div>
        </div>
        {expanded === m.bidMonth ? (
          <div style={{ padding: '4px 0 14px', borderTop: '3px solid var(--ink-soft)', marginTop: 10 }}>
            {(fullMonths.find((f) => f.bidMonth === m.bidMonth)?.trips ?? [])
              .slice()
              .sort((a, b) => a.tripDate.localeCompare(b.tripDate))
              .map((trip) => (
                <div key={trip.id} style={{ borderBottom: '1px solid var(--border)' }}>
                <div
                  onClick={() => setOpenTrip(openTrip === trip.id ? null : trip.id)}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '10px 0',
                    cursor: 'pointer',
                  }}
                >
                  <span>
                    Trip {trip.tripNumber}
                    {trip.premiumMultiplier > 1 ? ` · ${trip.premiumMultiplier}x` : ''}
                    <span className="small muted"> · {fmtDate(trip.tripDate)}</span>
                    {trip.details && trip.details.legs.length > 0 ? (
                      <span className="small muted" style={{ display: 'block', marginTop: 2 }}>
                        {trip.details.legs
                          .map((l) => `${l.flight} ${l.from}→${l.to} ${l.depart}–${l.arrive}${l.pos && l.pos !== 'FB' ? ` (${l.pos})` : ''}`)
                          .join(' · ')}
                        {trip.details.layovers.length > 0
                          ? ` · layover ${trip.details.layovers.join(', ')}`
                          : ''}
                      </span>
                    ) : null}
                  </span>
                  <strong style={{ whiteSpace: 'nowrap' }}>{fmtCents(trip.totalCents)} {openTrip === trip.id ? '▾' : '›'}</strong>
                </div>
                {openTrip === trip.id ? (
                  <div style={{ padding: '0 0 12px' }}>
                    {trip.lines.map((l, i) => (
                      <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0' }} className="small">
                        <span>{l.label}{l.tfp ? ` · ${l.tfp} TFP` : ''}</span>
                        <span>{fmtCents(Math.round(l.amount * 100))}</span>
                      </div>
                    ))}
                    {!trip.details ? (
                      <p className="small muted" style={{ marginTop: 8 }}>
                        Leg details weren't saved for this trip — re-upload its screenshot in Add a Trip to fill them in.
                      </p>
                    ) : null}
                  </div>
                ) : null}
                </div>
              ))}
            <button
              className="btn btn-ghost btn-small"
              style={{ marginTop: 10 }}
              onClick={() => onOpenMonth(m.bidMonth)}
            >
              Open in Add a Trip
            </button>
          </div>
        ) : null}
        </div>
      ))}
    </div>
  );
}
