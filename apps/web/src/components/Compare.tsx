/**
 * Make It Rain — Trip Compare.
 *
 * Drop in screenshots of open trips you're eyeing; each is read on the
 * device and priced at your rate, then ranked by efficiency — pay per
 * hour away from base first, because a shorter trip at slightly less
 * money usually wins. Nothing is saved unless you add a trip to its
 * month.
 */
import { useMemo, useRef, useState } from 'react';
import { calculateTripPay, getStepRate, stepForDate } from '@make-it-rain/pay-engine';
import { mergeParsedTrips, parseTripText, parseTripTexts, type ParsedTrip } from '@make-it-rain/parser';
import { readFile } from '../ocr';
import { api, fmtCents, fmtDate, type MonthState, type Profile,
  detailsFromParsed,
} from '../api';

type SortKey = 'perAway' | 'total' | 'perDuty' | 'tfpPerDay' | 'totalTfp' | 'payPerDay' | 'tfpPerDuty';

interface Candidate {
  key: string;
  trip: ParsedTrip;
  rate: number;
  total: number;
  perAway: number;
  perDuty: number | null;
  tfpPerDay: number | null;
  added: string | null;
  text?: string;
}

function fmtHours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h}:${String(m).padStart(2, '0')}` : `${h}:00`;
}

export default function Compare({
  profile,
  months,
  onRefresh,
}: {
  profile: Profile;
  months: MonthState[];
  onRefresh: () => Promise<void>;
}) {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [status, setStatus] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>('perAway');
  const fileRef = useRef<HTMLInputElement>(null);

  const rateFor = (tripDate: string) =>
    profile.customRate ??
    (profile.seniorityStep
      ? getStepRate(
          stepForDate(
            profile.seniorityStep,
            profile.anniversaryDate,
            new Date().toISOString().slice(0, 10),
            tripDate,
          ),
          tripDate,
        )
      : 0);

  function toCandidate(trip: ParsedTrip, text?: string): Candidate {
    const rate = rateFor(trip.tripDate);
    const total = rate > 0 ? calculateTripPay({ ...trip, rate }).total : 0;
    return {
      key: `${trip.tripNumber}-${trip.tripDate}`,
      trip,
      rate,
      total,
      perAway: trip.tafbMinutes > 0 ? total / (trip.tafbMinutes / 60) : 0,
      perDuty:
        trip.dutyMinutes && trip.dutyMinutes > 0 ? total / (trip.dutyMinutes / 60) : null,
      tfpPerDay:
        trip.tripDays && trip.tripDays > 0 ? trip.headlineTfp / trip.tripDays : null,
      added: null,
      text,
    };
  }

  async function addFiles(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0) return;
    const newErrors: string[] = [];
    let next = [...candidates];
    let queue = [...list];
    for (let pass = 0; pass < 2; pass++) {
    const retry: File[] = [];
    for (let i = 0; i < queue.length; i++) {
      setStatus(`Reading ${i + 1} of ${queue.length}…`);
      try {
        let parsed: ParsedTrip;
        let text = await readFile(queue[i]);
        try {
          parsed = parseTripText(text);
        } catch {
          try {
            parsed = parseTripText(await readFile(queue[i], undefined, false));
          } catch (err) {
            // Scrolled second piece with no header: attach to previous trip.
            const pieceLegs = [...text.matchAll(/AS\s*(\d+)[\s\S]{0,40}?([A-Z]{3})[-.\s]?([A-Z]{3})/g)];
            const scored = next
              .map((c) => ({
                c,
                score: pieceLegs.filter((m) => (c.text ?? '').includes(text.match(/Dec \d+/)?.[0] ?? 'zzz') &&
                  (c.text ?? '').includes(`${m[2]} - ${m[3]}`) || c.trip.legs.some((l) => l.from === m[2] && l.to === m[3]),
                ).length,
              }))
              .filter((x) => x.score >= 1)
              .sort((a, b) => b.score - a.score);
            const match = scored.length === 1 || (scored[0] && scored[0].score > (scored[1]?.score ?? 0)) ? scored[0]?.c : undefined;
            if (!match) {
              // Nothing to attach to: the "first piece" hint would be
              // wrong — this is a complete page the parser couldn't
              // read, so say what actually failed (trip 004659, Dec 10,
              // 2026: the Trip Details page threw "no flight rows
              // found" and Scout blamed the missing first piece).
              if (next.length === 0 && err instanceof Error) throw err;
              throw new Error("Couldn't find the trip number — add the first piece of this trip too.");
            }
            parsed = parseTripTexts([match.text ?? '', text]);
            text = (match.text ?? '') + '\n---\n' + text;
            next = next.filter((c) => c !== match);
          }
        }
        const key = `${parsed.tripNumber}-${parsed.tripDate}`;
        const existing = next.find((c) => c.key === key);
        if (existing) {
          // Same trip, second page: merge for accuracy.
          try {
            const merged = mergeParsedTrips(existing.trip, parsed);
            next = next.map((c) => (c.key === key ? toCandidate(merged) : c));
          } catch {
            if (parsed.headlineTfp > existing.trip.headlineTfp) {
              next = next.map((c) => (c.key === key ? toCandidate(parsed) : c));
            }
          }
        } else {
          next = [...next, toCandidate(parsed, text)];
        }
      } catch (err) {
        if (pass === 0) { retry.push(queue[i]); }
        else newErrors.push(
          `${queue[i].name}: ${err instanceof Error ? err.message : 'could not read this screenshot.'}`,
        );
      }
      setCandidates(next);
    }
    queue = retry;
    }
    setErrors((prev) => [...prev, ...newErrors]);
    setStatus(null);
  }

  const ranked = useMemo(() => {
    const value = (c: Candidate) =>
      sort === 'total'
        ? c.total
        : sort === 'perDuty'
          ? (c.perDuty ?? -1)
          : sort === 'tfpPerDay'
            ? (c.tfpPerDay ?? -1)
            : sort === 'totalTfp'
              ? c.trip.headlineTfp
              : sort === 'payPerDay'
                ? (c.trip.tripDays ? c.total / c.trip.tripDays : -1)
                : sort === 'tfpPerDuty'
                  ? (c.trip.dutyMinutes ? c.trip.headlineTfp / (c.trip.dutyMinutes / 60) : -1)
                  : c.perAway;
    return [...candidates].sort((a, b) => value(b) - value(a));
  }, [candidates, sort]);

  async function addToMonth(c: Candidate) {
    const bidMonth = c.trip.tripDate.slice(0, 7);
    const existing = months.find((m) => m.bidMonth === bidMonth);
    const matching = existing?.trips.find(
      (t) => t.tripNumber === c.trip.tripNumber && t.tripDate === c.trip.tripDate,
    );
    if (
      matching?.manuallyEdited &&
      !window.confirm(
        `Trip ${matching.tripNumber} was manually edited. Adding this screenshot will replace those edits with the screenshot figures. Continue?`,
      )
    ) {
      return;
    }
    const month = existing ?? (await api.ensureMonth(bidMonth, c.rate, profile.netPct));
    const saved = await api.addTrip(month.id, { ...c.trip, details: detailsFromParsed(c.trip) });
    setCandidates((prev) =>
      prev.map((x) =>
        x.key === c.key
          ? { ...x, added: saved.updated ? 'Updated in its month' : 'Added to its month' }
          : x,
      ),
    );
    await onRefresh();
  }

  return (
    <div>
      <p className="section-label section-label-center">
        Trip Scout
      </p>
      <p className="page-desc">
        Eyeing open trips? Drop screenshots and Trip Scout prices each one —
        total pay, $/hour away, TFP/day — ranked best money for your time
        first. Decide to pick one up? Add it to your month with one click.
      </p>
      <div
        className="dropzone"
        onClick={() => fileRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void addFiles(e.dataTransfer.files);
        }}
      >
        <input
          ref={fileRef}
          type="file"
          accept="image/*,.pdf"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) void addFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <p className="dz-title">
          {candidates.length > 0 ? 'Add more trips' : 'Drop open-trip screenshots here'}
        </p>
        <p className="dz-sub">
          or tap to choose. One screenshot per trip.
        </p>
      </div>

      {status ? <p className="small muted mt-16">{status}</p> : null}
      {errors.map((e) => (
        <div className="notice notice-error mt-16" key={e}>
          <p>{e}</p>
        </div>
      ))}

      {candidates.length > 0 ? (
        <>
          <div className="field-row mt-24" style={{ alignItems: 'center' }}>
            <label className="field">
              <span style={{ fontWeight: 700, color: 'var(--ink)' }}>Rank by</span>
              <select
                className="input rank-select"
                style={{ width: '100%', fontWeight: 600 }}
                value={sort}
                onChange={(e) => setSort(e.target.value as SortKey)}
              >
                <option value="perAway">Pay per hour away</option>
                <option value="total">Total pay</option>
                <option value="perDuty">Pay per duty hour</option>
                <option value="tfpPerDay">TFP per day</option>
                <option value="totalTfp">Total TFP</option>
                <option value="payPerDay">Pay per day</option>
                <option value="tfpPerDuty">TFP per duty hour</option>
              </select>
            </label>
            <button
              className="btn btn-ghost btn-small"
              onClick={() => {
                setCandidates([]);
                setErrors([]);
              }}
            >
              Clear all
            </button>
          </div>

          {ranked.map((c, i) => (
            <div className="card mt-16" key={c.key}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <strong style={{ fontSize: 19 }}>
                  #{i + 1} · {c.trip.layovers.length > 0 ? [...new Set(c.trip.layovers)].join(' · ') : `Trip ${c.trip.tripNumber}`}
                  {c.trip.premiumMultiplier && c.trip.premiumMultiplier > 1
                    ? ` · ${c.trip.premiumMultiplier}x`
                    : ''}
                </strong>
                <strong>{fmtCents(Math.round(c.total * 100))}</strong>
              </div>
              <p className="small muted" style={{ margin: '4px 0 0' }}>
                {fmtDate(c.trip.tripDate)}
                {c.trip.tripDays ? ` · ${c.trip.tripDays} day${c.trip.tripDays > 1 ? 's' : ''}` : ''}
                {c.trip.layovers.length > 0 ? ` · Trip ${c.trip.tripNumber}` : ''}
                {' · '}{sort === 'totalTfp' ? <strong style={{ color: 'var(--gold-dark)' }}>{c.trip.headlineTfp} TFP</strong> : `${c.trip.headlineTfp} TFP`}
              </p>
              <button className="btn btn-ghost btn-small" onClick={() => void navigator.clipboard?.writeText(c.text ?? '')}>Copy details</button>
              {c.trip.legs.length > 0 ? (
                <details className="derivation">
                  <summary>Legs</summary>
                  <ul>
                    {c.trip.legs.map((l, j) => (
                      <li key={j} style={j > 0 && ((Number(l.depart.slice(0,2))*60+Number(l.depart.slice(3,5))) - (Number(c.trip.legs[j-1].arrive.slice(0,2))*60+Number(c.trip.legs[j-1].arrive.slice(3,5))) + 1440) % 1440 > 360 ? { borderTop: '1px dashed var(--border)', paddingTop: 4, marginTop: 4 } : undefined}>
                        {l.from}→{l.to} {l.depart}–{l.arrive}
                        {l.pos && l.pos !== 'FB' ? ` (${l.pos})` : ''} · {/^\d+$/.test(l.flight) ? `AS ${Number(l.flight)}` : l.flight}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
                  gap: 10,
                  marginTop: 12,
                }}
              >
                <div style={{ order: sort === 'perAway' ? -1 : 0 }}>
                  <div className="small muted" style={{ color: sort === 'perAway' ? 'var(--gold-dark)' : undefined, fontWeight: sort === 'perAway' ? 700 : undefined }}>Per hour away</div>
                  <strong>${c.perAway.toFixed(2)}</strong>
                  <div className="small muted">{fmtHours(c.trip.tafbMinutes)} away</div>
                </div>
                <div style={{ order: sort === 'perDuty' ? -1 : 0 }}>
                  <div className="small muted" style={{ color: sort === 'perDuty' ? 'var(--gold-dark)' : undefined, fontWeight: sort === 'perDuty' ? 700 : undefined }}>Per duty hour</div>
                  <strong>{c.perDuty !== null ? `$${c.perDuty.toFixed(2)}` : '—'}</strong>
                  <div className="small muted">
                    {c.trip.dutyMinutes ? `${fmtHours(c.trip.dutyMinutes)} duty` : ''}
                  </div>
                </div>
                <div style={{ order: sort === 'tfpPerDay' ? -1 : 0 }}>
                  <div className="small muted" style={{ color: sort === 'tfpPerDay' ? 'var(--gold-dark)' : undefined, fontWeight: sort === 'tfpPerDay' ? 700 : undefined }}>TFP per day</div>
                  <strong>{c.tfpPerDay !== null ? c.tfpPerDay.toFixed(1) : '—'}</strong>
                </div>
                <div style={{ order: sort === 'payPerDay' ? -1 : 0 }}>
                  <div className="small muted" style={{ color: sort === 'payPerDay' ? 'var(--gold-dark)' : undefined, fontWeight: sort === 'payPerDay' ? 700 : undefined }}>Pay per day</div>
                  <strong>{c.trip.tripDays ? `$${(c.total / c.trip.tripDays).toFixed(2)}` : '—'}</strong>
                </div>
                <div style={{ order: sort === 'tfpPerDuty' ? -1 : 0 }}>
                  <div className="small muted" style={{ color: sort === 'tfpPerDuty' ? 'var(--gold-dark)' : undefined, fontWeight: sort === 'tfpPerDuty' ? 700 : undefined }}>TFP / duty hour</div>
                  <strong>{c.trip.dutyMinutes ? (c.trip.headlineTfp / (c.trip.dutyMinutes / 60)).toFixed(2) : '—'}</strong>
                </div>
                <div>
                  <div className="small muted">Block time</div>
                  <strong>{fmtHours(c.trip.legs.filter((l) => !l.isDeadhead).reduce((sum, l) => sum + (l.blockMinutes ?? 0), 0))}</strong>
                </div>
                <div>
                  <div className="small muted">Sits</div>
                  <strong>{c.trip.sits}</strong>
                </div>
                <div>
                  <div className="small muted">Boardings</div>
                  <strong>{c.trip.boardings}</strong>
                </div>
              </div>
              {c.trip.warnings.length > 0 ? (
                <p className="small" style={{ marginTop: 10 }}>
                  {c.trip.warnings[0]}
                </p>
              ) : null}
              <div style={{ display: 'flex', gap: 10, marginTop: 12, alignItems: 'center' }}>
                <button
                  className="btn btn-accent btn-small"
                  disabled={c.added !== null || c.rate === 0}
                  onClick={() => void addToMonth(c)}
                >
                  {c.added ?? 'Add to month'}
                </button>
                <button
                  className="btn btn-ghost btn-small"
                  onClick={() => setCandidates((prev) => prev.filter((x) => x.key !== c.key))}
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
          <p className="small muted mt-16">
            Priced at your rate. Duty time is report to release (15 mins after last arrival) each day.
          </p>
        </>
      ) : null}
    </div>
  );
}
