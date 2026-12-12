/**
 * Make It Rain — History tab.
 *
 * Past bid months, each with TFP, gross, and take-home. Tap a month to
 * open it in Add a Trip.
 */
import { useEffect, useState } from 'react';
import {
  api,
  bidMonthLabel,
  fmtCents,
  fmtDate,
  type MonthState,
  type MonthSummary,
  type TripRecord,
} from '../api';

export default function History({
  onOpenMonth,
  fullMonths,
  focusMonth,
  onEditTrip,
  onRefresh,
}: {
  onOpenMonth: (bidMonth: string) => void;
  fullMonths: MonthState[];
  focusMonth: string | null;
  onEditTrip: (trip: TripRecord, month: MonthState) => void;
  onRefresh: () => Promise<void>;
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
    // Reload summaries whenever App state changes (for example after the
    // saved-trip editor moves or reprices a trip).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fullMonths]);

  useEffect(() => {
    if (focusMonth) setExpanded(focusMonth);
  }, [focusMonth]);

  async function remove(id: string, bidMonth: string) {
    if (!window.confirm(`Delete ${bidMonthLabel(bidMonth)} and all its trips?`)) return;
    setDeleting(id);
    try {
      await api.deleteMonth(id);
      await onRefresh();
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
    <div>
      {months.map((m) => {
        const fullMonth = fullMonths.find((f) => f.bidMonth === m.bidMonth);
        return (
        <div key={m.id} className="card" style={{ marginBottom: 14 }}>
        <div
          className="trip-row"
          onClick={() => setExpanded(expanded === m.bidMonth ? null : m.bidMonth)}
        >
          <div>
            <div className="t-num">{bidMonthLabel(m.bidMonth)}</div>
            <div className="t-meta">
              {m.tripCount} {m.tripCount === 1 ? 'trip' : 'trips'} · {m.tfpTotal} TFP
              <br />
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
          <div style={{ padding: '4px 0 14px', borderTop: '2px solid var(--gold)', marginTop: 10 }}>
            {(fullMonth?.trips ?? [])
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
                    {trip.manuallyEdited ? <span className="edited-badge">Edited</span> : null}
                    {trip.reassignment
                      ? ' · 1.5x reassignment'
                      : trip.premiumMultiplier > 1
                        ? ` · ${trip.premiumMultiplier}x`
                        : ''}
                    <span className="small muted"> · {fmtDate(trip.tripDate)}{trip.details && trip.details.layovers.length > 0 ? ` · ${trip.details.layovers.join(', ')}` : ''} · {Math.round((trip.baseTfp + trip.sits + trip.boardings * 0.5) * 10) / 10} TFP</span>
                    {trip.details && trip.details.legs.length > 0 ? (
                      <span className="small muted" style={{ display: 'block', marginTop: 2 }}>
                        {trip.details.legs.map((l, i) => (
                          <span key={i} style={{ display: 'block', ...(i > 0 && ((Number(l.depart.slice(0,2))*60+Number(l.depart.slice(3,5))) - (Number(trip.details!.legs[i-1].arrive.slice(0,2))*60+Number(trip.details!.legs[i-1].arrive.slice(3,5))) + 1440) % 1440 > 360 ? { borderTop: '1px dashed var(--border)', paddingTop: 4, marginTop: 4 } : {}) }}>
                            {l.from}→{l.to} {l.depart}–{l.arrive}
                            {l.pos && l.pos !== 'FB' ? ` (${l.pos})` : ''} · {/^\d+$/.test(l.flight) ? `AS ${Number(l.flight)}` : l.flight}
                          </span>
                        ))}

                      </span>
                    ) : null}
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}>
                    <strong>{fmtCents(trip.totalCents)} {openTrip === trip.id ? '▾' : '›'}</strong>
                    {fullMonth ? (
                      <button
                        type="button"
                        className="btn btn-ghost btn-small"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditTrip(trip, fullMonth);
                        }}
                      >
                        Edit
                      </button>
                    ) : null}
                  </span>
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
          </div>
        ) : null}
        </div>
        );
      })}
    </div>
  );
}
