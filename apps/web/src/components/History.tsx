/**
 * Make It Rain — History tab.
 *
 * Past bid months, each with TFP, gross, and take-home. Tap a month to
 * open it in Current Month.
 */
import { useEffect, useState } from 'react';
import { api, bidMonthLabel, fmtCents, type MonthSummary } from '../api';

export default function History({ onOpenMonth }: { onOpenMonth: (bidMonth: string) => void }) {
  const [months, setMonths] = useState<MonthSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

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
          <div>Save your first trip in Current Month and it will show up here.</div>
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <p className="section-label">Saved months</p>
      {months.map((m) => (
        <div key={m.id} className="trip-row" onClick={() => onOpenMonth(m.bidMonth)}>
          <div>
            <div className="t-num">{bidMonthLabel(m.bidMonth)}</div>
            <div className="t-meta">
              {m.tripCount} {m.tripCount === 1 ? 'trip' : 'trips'} · {m.tfpTotal} TFP · take-home{' '}
              {fmtCents(Math.round((m.grossCents * m.netPct) / 100))}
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
      ))}
    </div>
  );
}
