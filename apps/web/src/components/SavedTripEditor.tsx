/**
 * Saved-trip editor: the shared Review form prefilled from a saved trip.
 * Legs stay read-only; pay figures, premium segments, toggles, and delays
 * can be corrected without re-uploading a screenshot.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { getStepRate, stepForDate } from '@make-it-rain/pay-engine';
import {
  api,
  bidMonthLabel,
  fmtCents,
  fmtDate,
  type MonthState,
  type Profile,
  type TripRecord,
} from '../api';
import {
  formToTripInput,
  priceTripForm,
  savedTripToForm,
  tripFormWarnings,
  validateTripForm,
  TripReviewFields,
  type TripFormState,
} from './TripForm';

function profileRateForDate(profile: Profile, tripDate: string): number | null {
  if (profile.customRate) return profile.customRate;
  if (!profile.seniorityStep) return null;
  try {
    const today = new Date().toISOString().slice(0, 10);
    return getStepRate(
      stepForDate(profile.seniorityStep, profile.anniversaryDate, today, tripDate),
      tripDate,
    );
  } catch {
    return null;
  }
}

export default function SavedTripEditor({
  trip,
  sourceMonth,
  months,
  profile,
  onCancel,
  onSaved,
}: {
  trip: TripRecord;
  sourceMonth: MonthState;
  months: MonthState[];
  profile: Profile;
  onCancel: () => void;
  onSaved: (trip: TripRecord) => Promise<void>;
}) {
  const initialForm = useMemo(() => savedTripToForm(trip), [trip]);
  const [form, setForm] = useState<TripFormState>(initialForm);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  const dirty = JSON.stringify(form) !== JSON.stringify(initialForm);
  const targetBidMonth = /^\d{4}-\d{2}-\d{2}$/.test(form.tripDate)
    ? form.tripDate.slice(0, 7)
    : sourceMonth.bidMonth;
  const targetMonth = months.find((m) => m.bidMonth === targetBidMonth);
  const rate =
    targetMonth?.rate ?? profileRateForDate(profile, form.tripDate) ?? sourceMonth.rate;
  const errors = validateTripForm(form);
  const warnings = tripFormWarnings(form);
  const priced = priceTripForm(form, rate);
  const pricedCents = priced ? Math.round(priced.total * 100) : null;
  const differenceCents = pricedCents === null ? null : pricedCents - trip.totalCents;
  const duplicate = targetMonth?.trips.find(
    (other) =>
      other.id !== trip.id &&
      other.tripNumber === form.tripNumber.trim() &&
      other.tripDate === form.tripDate,
  );

  useEffect(() => {
    sheetRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  function requestCancel() {
    if (saving) return;
    if (dirty && !window.confirm('Discard your changes to this trip?')) return;
    onCancel();
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') requestCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // requestCancel reads the latest dirty/saving state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, saving]);

  async function save() {
    if (errors.length > 0 || duplicate || !priced) return;
    setSaving(true);
    setSaveError(null);
    try {
      const saved = await api.updateTrip(trip.id, formToTripInput(form));
      await onSaved(saved);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save these changes.');
      setSaving(false);
    }
  }

  return (
    <div
      className="editor-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) requestCancel();
      }}
    >
      <div
        ref={sheetRef}
        className="editor-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`Edit trip ${trip.tripNumber}`}
        tabIndex={-1}
      >
        <div className="editor-header">
          <div>
            <p className="section-label" style={{ marginBottom: 4 }}>
              Edit saved trip
            </p>
            <h2>
              Trip {trip.tripNumber}
              {trip.manuallyEdited ? <span className="edited-badge">Edited</span> : null}
            </h2>
            <p className="small muted">
              {fmtDate(trip.tripDate)} · saved in {bidMonthLabel(sourceMonth.bidMonth)} ·{' '}
              {fmtCents(trip.totalCents)}
            </p>
          </div>
          <button
            type="button"
            className="editor-close"
            aria-label="Close editor"
            onClick={requestCancel}
          >
            ✕
          </button>
        </div>

        {targetBidMonth !== sourceMonth.bidMonth ? (
          <div className="notice notice-warn">
            <p>
              Saving will move this trip to {bidMonthLabel(targetBidMonth)} and price it at that
              month’s rate (${rate.toFixed(2)}/TFP).
            </p>
          </div>
        ) : null}
        {duplicate ? (
          <div className="notice notice-error">
            <p>
              Trip {form.tripNumber.trim()} on {form.tripDate} is already saved in{' '}
              {bidMonthLabel(targetBidMonth)}. Change the trip number or date, or edit that saved
              trip instead.
            </p>
          </div>
        ) : null}
        {warnings.length > 0 ? (
          <div className="notice notice-warn">
            {warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        ) : null}

        <TripReviewFields form={form} onChange={setForm} idPrefix="edit-trip" />

        {trip.details && trip.details.legs.length > 0 ? (
          <div className="editor-legs">
            <p className="section-label">Legs</p>
            {trip.details.legs.map((leg, i) => (
              <div className="kv" key={`${leg.flight}-${leg.from}-${leg.to}-${i}`}>
                <span className="k">
                  {leg.from}→{leg.to} {leg.depart}–{leg.arrive}
                  {leg.pos && leg.pos !== 'FB' ? ` (${leg.pos})` : ''}
                </span>
                <span className="v">
                  {/^\d+$/.test(leg.flight) ? `AS ${Number(leg.flight)}` : leg.flight}
                </span>
              </div>
            ))}
            <p className="small muted">
              Legs are read-only here. Re-upload a screenshot if the legs themselves are wrong.
            </p>
          </div>
        ) : null}

        <div className="editor-total mt-16">
          <p className="section-label">This trip pays</p>
          {priced ? (
            <>
              {priced.lines.map((line, i) => (
                <div className="kv" key={`${line.label}-${i}`}>
                  <span className="k">
                    {line.label}
                    {line.tfp > 0 ? ` · ${line.tfp} TFP` : ''}
                  </span>
                  <span className="v money">{fmtCents(Math.round(line.amount * 100))}</span>
                </div>
              ))}
              <div className="totals-row editor-grand-total">
                <span className="k">Trip total</span>
                <span className="v money money-big">{fmtCents(pricedCents ?? 0)}</span>
              </div>
              <p className="small muted editor-difference">
                {differenceCents === 0
                  ? 'Same as the saved total.'
                  : `${differenceCents !== null && differenceCents > 0 ? '+' : '−'}${fmtCents(
                      Math.abs(differenceCents ?? 0),
                    )} from the saved total.`}
              </p>
            </>
          ) : (
            <div className="notice notice-warn">
              <p>Fix the highlighted figures below to price this trip.</p>
            </div>
          )}
        </div>

        {errors.length > 0 ? (
          <div className="notice notice-error mt-16" role="alert">
            {errors.map((error) => (
              <p key={error}>{error}</p>
            ))}
          </div>
        ) : null}
        {saveError ? (
          <div className="notice notice-error mt-16" role="alert">
            <p>{saveError}</p>
          </div>
        ) : null}

        <div className="editor-actions">
          <button
            type="button"
            className="btn btn-accent"
            disabled={saving || !dirty || errors.length > 0 || Boolean(duplicate) || !priced}
            onClick={() => void save()}
          >
            {saving ? 'Saving…' : 'Save changes'}
          </button>
          <button type="button" className="btn btn-ghost" disabled={saving} onClick={requestCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
