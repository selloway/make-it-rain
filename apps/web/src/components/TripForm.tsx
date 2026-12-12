/**
 * Shared trip Review form used by Add a Trip and the saved-trip editor.
 * Screenshot parsing stays in CurrentMonth; this file owns the editable
 * pay figures, conversion to the API shape, validation, and live pricing.
 */
import { calculateTripPay, type PremiumMultiplier, type TripPayResult } from '@make-it-rain/pay-engine';
import type { ParsedTrip } from '@make-it-rain/parser';
import { fmtMinutes, type TripInput, type TripRecord } from '../api';

export interface PremiumSegmentForm {
  multiplier: PremiumMultiplier;
  /** Blank means price on base TFP minus guarantee pay. */
  baseText: string;
}

export interface TripFormState {
  tripNumber: string;
  tripDate: string;
  baseTfp: number;
  mprTopUpTfp: number;
  sits: number;
  boardings: number;
  tafbText: string;
  premiumMultiplier: PremiumMultiplier;
  premiumBaseText: string;
  premiumSegments: PremiumSegmentForm[];
  aPayTfp: number;
  intlTfp: number;
  reserveOn: boolean;
  reserveFlownTfp: number;
  reassignOn: boolean;
  reassignActual: number;
  reassignScheduled: number;
  blockDelayMinutes: number;
  groundDelayMinutes: number;
  strandedMinutes: number;
  strandedSitReductionTfp: number;
}

export function tafbTextToMinutes(text: string): number | null {
  const m = text.trim().match(/^(\d+):([0-5]?\d)$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function flownTfp(form: Pick<TripFormState, 'baseTfp' | 'mprTopUpTfp'>): number {
  return Math.max(0, Math.round((form.baseTfp - form.mprTopUpTfp) * 10) / 10);
}

export function formToTripInput(form: TripFormState): TripInput {
  const out: TripInput = {
    tripNumber: form.tripNumber.trim(),
    tripDate: form.tripDate,
    baseTfp: round1(form.baseTfp),
    mprTopUpTfp: round1(form.mprTopUpTfp),
    sits: form.sits,
    boardings: form.boardings,
    tafbMinutes: tafbTextToMinutes(form.tafbText) ?? 0,
    premiumMultiplier: form.premiumMultiplier,
    // Always send the array: [] is how the editor clears saved segments.
    premiumSegments: form.premiumSegments.map((seg) => ({
      multiplier: seg.multiplier,
      baseTfp: seg.baseText.trim() === '' ? undefined : round1(Number(seg.baseText)),
    })),
    aPayTfp: round1(form.aPayTfp),
    intlTfp: round1(form.intlTfp),
    reserveFlownTfp: form.reserveOn ? round1(form.reserveFlownTfp) : 0,
    blockDelayMinutes: form.blockDelayMinutes,
    groundDelayMinutes: form.groundDelayMinutes,
    strandedMinutes: form.strandedMinutes,
    strandedSitReductionTfp: round1(form.strandedSitReductionTfp),
    reassignment: form.reassignOn
      ? {
          actualFlyingTfp: round1(form.reassignActual),
          scheduledFlyingTfp: round1(form.reassignScheduled),
        }
      : null,
  };
  if (form.premiumMultiplier > 1 && form.premiumBaseText.trim() !== '') {
    out.premiumBaseTfp = round1(Number(form.premiumBaseText));
  } else {
    out.premiumBaseTfp = null;
  }
  return out;
}

export function parsedToForm(parsed: ParsedTrip): TripFormState {
  return {
    tripNumber: parsed.tripNumber,
    tripDate: parsed.tripDate,
    baseTfp: parsed.baseTfp,
    mprTopUpTfp: parsed.mprTopUpTfp ?? 0,
    sits: parsed.sits,
    boardings: parsed.boardings,
    tafbText: fmtMinutes(parsed.tafbMinutes),
    premiumMultiplier: (parsed.premiumMultiplier ?? 1) as PremiumMultiplier,
    premiumBaseText:
      parsed.premiumBaseTfp !== undefined && parsed.premiumBaseTfp !== null
        ? String(parsed.premiumBaseTfp)
        : '',
    premiumSegments: (parsed.premiumSegments ?? []).map((seg) => ({
      multiplier: seg.multiplier as PremiumMultiplier,
      baseText: seg.baseTfp === undefined ? '' : String(seg.baseTfp),
    })),
    aPayTfp: parsed.aPayTfp ?? 0,
    intlTfp: parsed.intlTfp ?? 0,
    reserveOn: (parsed.reserveFlownTfp ?? 0) > 0,
    reserveFlownTfp: parsed.reserveFlownTfp ?? 0,
    reassignOn: Boolean(parsed.reassignment),
    reassignActual: parsed.reassignment?.actualFlyingTfp ?? 0,
    reassignScheduled: parsed.reassignment?.scheduledFlyingTfp ?? 0,
    blockDelayMinutes: parsed.blockDelayMinutes ?? 0,
    groundDelayMinutes: parsed.groundDelayMinutes ?? 0,
    strandedMinutes: parsed.strandedMinutes ?? 0,
    strandedSitReductionTfp: parsed.strandedSitReductionTfp ?? 0,
  };
}

export function savedTripToForm(trip: TripRecord): TripFormState {
  return {
    tripNumber: trip.tripNumber,
    tripDate: trip.tripDate,
    baseTfp: trip.baseTfp,
    mprTopUpTfp: trip.mprTopUpTfp,
    sits: trip.sits,
    boardings: trip.boardings,
    tafbText: fmtMinutes(trip.tafbMinutes),
    premiumMultiplier: trip.premiumMultiplier as PremiumMultiplier,
    premiumBaseText: trip.premiumBaseTfp === null ? '' : String(trip.premiumBaseTfp),
    premiumSegments: (trip.details?.premiumSegments ?? []).map((seg) => ({
      multiplier: seg.multiplier as PremiumMultiplier,
      baseText: seg.baseTfp === undefined ? '' : String(seg.baseTfp),
    })),
    aPayTfp: trip.aPayTfp,
    intlTfp: trip.intlTfp,
    reserveOn: trip.reserveFlownTfp > 0,
    reserveFlownTfp: trip.reserveFlownTfp,
    // Only stored reassignment inputs turn this on. A plain 1.5x premium
    // trip is not assumed to be a reassignment.
    reassignOn: Boolean(trip.reassignment),
    reassignActual: trip.reassignment?.actualFlyingTfp ?? 0,
    reassignScheduled: trip.reassignment?.scheduledFlyingTfp ?? 0,
    blockDelayMinutes: trip.blockDelayMinutes,
    groundDelayMinutes: trip.groundDelayMinutes,
    strandedMinutes: trip.strandedMinutes,
    strandedSitReductionTfp: trip.strandedSitReductionTfp ?? 0,
  };
}

export function blankTripForm(date: string): TripFormState {
  return {
    tripNumber: '',
    tripDate: date,
    baseTfp: 0,
    mprTopUpTfp: 0,
    sits: 0,
    boardings: 0,
    tafbText: '0:00',
    premiumMultiplier: 1,
    premiumBaseText: '',
    premiumSegments: [],
    aPayTfp: 0,
    intlTfp: 0,
    reserveOn: false,
    reserveFlownTfp: 0,
    reassignOn: false,
    reassignActual: 0,
    reassignScheduled: 0,
    blockDelayMinutes: 0,
    groundDelayMinutes: 0,
    strandedMinutes: 0,
    strandedSitReductionTfp: 0,
  };
}

function isValidDate(value: string): boolean {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function validateTripForm(form: TripFormState): string[] {
  const errors: string[] = [];
  if (!form.tripNumber.trim()) errors.push('Enter a trip number.');
  if (form.tripNumber.trim().length > 20) errors.push('Trip number must be 20 characters or fewer.');
  if (!isValidDate(form.tripDate)) errors.push('Enter a valid start date.');
  if (tafbTextToMinutes(form.tafbText) === null) {
    errors.push('TAFB must look like 41:17 (hours:minutes).');
  }

  const nonnegative: [string, number, number][] = [
    ['Base TFP', form.baseTfp, 99999.9],
    ['Guarantee pay', form.mprTopUpTfp, 99999.9],
    ['A-pay TFP', form.aPayTfp, 99999.9],
    ['International TFP', form.intlTfp, 99999.9],
    ['Stranded sit reduction', form.strandedSitReductionTfp, 999.9],
  ];
  if (form.reassignOn) {
    nonnegative.push(
      ['Actual flying TFP', form.reassignActual, 99999.9],
      ['Scheduled flying TFP', form.reassignScheduled, 99999.9],
    );
  }
  for (const [label, value, max] of nonnegative) {
    if (!Number.isFinite(value) || value < 0 || value > max) {
      errors.push(`${label} must be between 0 and ${max}.`);
    }
  }
  if (
    Number.isFinite(form.baseTfp) &&
    Number.isFinite(form.mprTopUpTfp) &&
    form.mprTopUpTfp > form.baseTfp
  ) {
    errors.push('Guarantee pay cannot be more than base TFP.');
  }

  const wholeNumbers: [string, number][] = [
    ['Sits', form.sits],
    ['Boardings', form.boardings],
    ['Block delay', form.blockDelayMinutes],
    ['Ground delay', form.groundDelayMinutes],
    ['Stranded time', form.strandedMinutes],
  ];
  for (const [label, value] of wholeNumbers) {
    if (!Number.isInteger(value) || value < 0 || value > 2147483647) {
      errors.push(`${label} must be a whole number of 0 or more.`);
    }
  }

  if (form.premiumMultiplier > 1 && form.premiumBaseText.trim() !== '') {
    const premiumBase = Number(form.premiumBaseText);
    if (!Number.isFinite(premiumBase) || premiumBase < 0 || premiumBase > 99999.9) {
      errors.push('TFP the premium applies to must be between 0 and 99999.9.');
    }
  }
  if (form.premiumSegments.length > 10) {
    errors.push('Premium segments can have at most 10 segments.');
  }
  form.premiumSegments.forEach((seg, i) => {
    if (seg.baseText.trim() === '') return;
    const base = Number(seg.baseText);
    if (!Number.isFinite(base) || base < 0 || base > 99999.9) {
      errors.push(`Premium segment ${i + 1} TFP must be between 0 and 99999.9.`);
    }
  });
  return errors;
}

export function tripFormWarnings(form: TripFormState): string[] {
  const warnings: string[] = [];
  if (form.reassignOn && form.reassignActual <= 0 && form.reassignScheduled <= 0) {
    warnings.push(
      'Reassignment is on but actual and scheduled flying are both 0, so the 1.5x premium pays $0. Enter the flying TFP, or turn reassignment off.',
    );
  }
  if (form.reassignOn && form.premiumSegments.length > 0) {
    warnings.push(
      'Reassignment replaces the over-duty premium segments — this trip prices at 1.5x on the reassignment flying, not the segment rates.',
    );
  } else if (
    !form.reassignOn &&
    form.premiumSegments.some((seg) => seg.baseText.trim() === '' || Number(seg.baseText) > 0)
  ) {
    warnings.push(
      'Premium segments are pricing this trip instead of the single premium above. Remove every segment to use the single premium.',
    );
  }
  return warnings;
}

export function priceTripForm(form: TripFormState, rate: number): TripPayResult | null {
  if (rate <= 0 || validateTripForm(form).length > 0) return null;
  try {
    const input = formToTripInput(form);
    return calculateTripPay({
      ...input,
      rate,
      premiumMultiplier: (input.premiumMultiplier ?? 1) as PremiumMultiplier,
      premiumBaseTfp: input.premiumBaseTfp ?? undefined,
      premiumSegments: input.premiumSegments as
        | { multiplier: PremiumMultiplier; baseTfp?: number }[]
        | undefined,
      reassignment: input.reassignment ?? undefined,
    });
  } catch {
    return null;
  }
}

function NumberField({
  id,
  label,
  value,
  onChange,
  step = '0.1',
  hint,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: string;
  hint?: string;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="input"
        type="number"
        inputMode="decimal"
        step={step}
        min={0}
        value={Number.isFinite(value) ? value : ''}
        onChange={(e) => onChange(e.target.value === '' ? Number.NaN : Number(e.target.value))}
      />
      {hint ? <div className="hint">{hint}</div> : null}
    </div>
  );
}

export function TripReviewFields({
  form,
  onChange,
  idPrefix = 'trip',
}: {
  form: TripFormState;
  onChange: (form: TripFormState) => void;
  idPrefix?: string;
}) {
  const set = <K extends keyof TripFormState>(key: K, value: TripFormState[K]) => {
    const next = { ...form, [key]: value };
    // Reserve covers the whole trip. Preserve the saved reserve TFP until
    // the user changes the flown-TFP inputs or turns the toggle on.
    if (next.reserveOn && (key === 'baseTfp' || key === 'mprTopUpTfp')) {
      next.reserveFlownTfp = flownTfp(next);
    }
    onChange(next);
  };

  const toggleReserve = (on: boolean) => {
    onChange({
      ...form,
      reserveOn: on,
      reserveFlownTfp: on ? flownTfp(form) : form.reserveFlownTfp,
    });
  };

  const toggleReassign = (on: boolean) => {
    onChange({
      ...form,
      reassignOn: on,
      reassignActual: on && form.reassignActual <= 0 ? flownTfp(form) : form.reassignActual,
    });
  };

  const updateSegment = (index: number, patch: Partial<PremiumSegmentForm>) => {
    onChange({
      ...form,
      premiumSegments: form.premiumSegments.map((seg, i) =>
        i === index ? { ...seg, ...patch } : seg,
      ),
    });
  };

  const segmentsPriceTrip =
    !form.reassignOn &&
    form.premiumSegments.some((seg) => seg.baseText.trim() === '' || Number(seg.baseText) > 0);

  return (
    <>
      <div className="field-row">
        <div className="field">
          <label htmlFor={`${idPrefix}-number`}>Trip number</label>
          <input
            id={`${idPrefix}-number`}
            className="input"
            value={form.tripNumber}
            onChange={(e) => set('tripNumber', e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-date`}>Start date</label>
          <input
            id={`${idPrefix}-date`}
            className="input"
            type="date"
            value={form.tripDate}
            onChange={(e) => set('tripDate', e.target.value)}
          />
        </div>
      </div>

      <div className="field-row">
        <NumberField
          id={`${idPrefix}-base`}
          label="Base TFP"
          value={form.baseTfp}
          onChange={(v) => set('baseTfp', v)}
          hint="Credited TFP, including any guarantee pay, not counting sit + boarding."
        />
        <NumberField
          id={`${idPrefix}-guarantee`}
          label="Guarantee pay (TFP)"
          value={form.mprTopUpTfp}
          onChange={(v) => set('mprTopUpTfp', v)}
          hint="Extra TFP added when a trip pays less than the minimum guarantee. Premium doesn’t multiply it."
        />
      </div>

      <div className="field-row">
        <NumberField
          id={`${idPrefix}-sits`}
          label="Sits"
          value={form.sits}
          step="1"
          onChange={(v) => set('sits', v)}
        />
        <NumberField
          id={`${idPrefix}-boardings`}
          label="Boardings"
          value={form.boardings}
          step="1"
          onChange={(v) => set('boardings', v)}
        />
        <div className="field">
          <label htmlFor={`${idPrefix}-tafb`}>TAFB (h:mm)</label>
          <input
            id={`${idPrefix}-tafb`}
            className="input"
            inputMode="numeric"
            value={form.tafbText}
            onChange={(e) => set('tafbText', e.target.value)}
          />
        </div>
      </div>

      <div className="field">
        <label>Premium</label>
        <div className="chips" aria-label="Premium multiplier">
          {([1, 1.5, 2, 2.5, 3] as PremiumMultiplier[]).map((m) => (
            <button
              key={m}
              type="button"
              disabled={segmentsPriceTrip || form.reassignOn}
              className={`chip${form.premiumMultiplier === m ? ' active' : ''}`}
              onClick={() => set('premiumMultiplier', m)}
            >
              {m}x
            </button>
          ))}
        </div>
        {segmentsPriceTrip ? (
          <div className="hint">
            Premium segments below are pricing this trip, so the single premium is paused.
          </div>
        ) : null}
        {form.reassignOn ? (
          <div className="hint">Reassignment pricing below replaces this premium.</div>
        ) : null}
        {form.premiumMultiplier > 1 ? (
          <div className="field" style={{ marginTop: 12, maxWidth: 260 }}>
            <label htmlFor={`${idPrefix}-premium-base`}>TFP the premium applies to</label>
            <input
              id={`${idPrefix}-premium-base`}
              className="input"
              type="number"
              inputMode="decimal"
              step="0.1"
              min={0}
              placeholder="auto"
              disabled={segmentsPriceTrip || form.reassignOn}
              value={form.premiumBaseText}
              onChange={(e) => set('premiumBaseText', e.target.value)}
            />
            <div className="hint">
              Leave blank and it’s figured for you. Add Trip Details for the exact number.
            </div>
          </div>
        ) : null}
      </div>

      <details className="premium-segments" open={form.premiumSegments.length > 0}>
        <summary>Over-duty premium segments</summary>
        <p className="small muted">
          Use these when different duty periods pay different premium rates. When segments are
          present, they price instead of the single premium above — unless reassignment is on.
          Leave a segment TFP blank only when that segment should price on the whole flown TFP
          (base minus guarantee pay).
        </p>
        {form.premiumSegments.map((seg, i) => (
          <div className="segment-row" key={i}>
            <div className="field">
              <label htmlFor={`${idPrefix}-segment-${i}-multiplier`}>Segment {i + 1} rate</label>
              <select
                id={`${idPrefix}-segment-${i}-multiplier`}
                className="input"
                disabled={form.reassignOn}
                value={seg.multiplier}
                onChange={(e) =>
                  updateSegment(i, { multiplier: Number(e.target.value) as PremiumMultiplier })
                }
              >
                {[1.5, 2, 2.5, 3].map((m) => (
                  <option key={m} value={m}>
                    {m}x
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${idPrefix}-segment-${i}-base`}>TFP it applies to</label>
              <input
                id={`${idPrefix}-segment-${i}-base`}
                className="input"
                type="number"
                inputMode="decimal"
                step="0.1"
                min={0}
                placeholder="auto"
                disabled={form.reassignOn}
                value={seg.baseText}
                onChange={(e) => updateSegment(i, { baseText: e.target.value })}
              />
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-small segment-remove"
              disabled={form.reassignOn}
              onClick={() =>
                onChange({
                  ...form,
                  premiumSegments: form.premiumSegments.filter((_, j) => j !== i),
                })
              }
            >
              Remove
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn btn-ghost btn-small"
          disabled={form.reassignOn || form.premiumSegments.length >= 10}
          onClick={() =>
            onChange({
              ...form,
              premiumSegments: [...form.premiumSegments, { multiplier: 2, baseText: '0' }],
            })
          }
        >
          Add segment
        </button>
        {form.reassignOn && form.premiumSegments.length > 0 ? (
          <p className="small muted">
            Segments are saved but paused while reassignment is on. Turn reassignment off to edit
            or use them.
          </p>
        ) : null}
      </details>

      <div className="field-row">
        <NumberField
          id={`${idPrefix}-a-pay`}
          label="A-pay TFP (Pos FA)"
          value={form.aPayTfp}
          onChange={(v) => set('aPayTfp', v)}
        />
        <NumberField
          id={`${idPrefix}-intl`}
          label="International TFP"
          value={form.intlTfp}
          onChange={(v) => set('intlTfp', v)}
        />
      </div>

      <div className="toggle-row">
        <div>
          <div className="t-label">Reserve premium applies</div>
          <div className="t-hint">
            Use when this trip was flown on a reserve day — $2.50 per TFP actually flown, for the
            whole trip.
          </div>
        </div>
        <input
          type="checkbox"
          className="switch"
          checked={form.reserveOn}
          onChange={(e) => toggleReserve(e.target.checked)}
          aria-label="Reserve premium applies"
        />
      </div>

      <div className="toggle-row">
        <div>
          <div className="t-label">Reassignment pay</div>
          <div className="t-hint">
            Use when the trip was reassigned — 1.5x on the greater of actual or scheduled flying.
          </div>
        </div>
        <input
          type="checkbox"
          className="switch"
          checked={form.reassignOn}
          onChange={(e) => toggleReassign(e.target.checked)}
          aria-label="Reassignment pay"
        />
      </div>
      {form.reassignOn ? (
        <div className="field-row mt-8">
          <NumberField
            id={`${idPrefix}-reassign-actual`}
            label="Actual flying TFP"
            value={form.reassignActual}
            onChange={(v) => set('reassignActual', v)}
          />
          <NumberField
            id={`${idPrefix}-reassign-scheduled`}
            label="Scheduled flying TFP"
            value={form.reassignScheduled}
            onChange={(v) => set('reassignScheduled', v)}
          />
        </div>
      ) : null}

      <details
        className="mt-8"
        open={
          form.blockDelayMinutes > 0 ||
          form.groundDelayMinutes > 0 ||
          form.strandedMinutes > 0 ||
          form.strandedSitReductionTfp > 0
        }
      >
        <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>
          Delays
        </summary>
        <div className="field-row mt-8">
          <NumberField
            id={`${idPrefix}-block-delay`}
            label="Block delay (mins)"
            value={form.blockDelayMinutes}
            step="1"
            onChange={(v) => set('blockDelayMinutes', v)}
            hint="Pays only at 11+ minutes (§21.J)."
          />
          <NumberField
            id={`${idPrefix}-ground-delay`}
            label="Ground delay (mins)"
            value={form.groundDelayMinutes}
            step="1"
            onChange={(v) => set('groundDelayMinutes', v)}
            hint="Pays only at 11+ minutes (§21.J)."
          />
          <NumberField
            id={`${idPrefix}-stranded`}
            label="Stranded (mins)"
            value={form.strandedMinutes}
            step="1"
            onChange={(v) => set('strandedMinutes', v)}
            hint="Use when stranded away from base (§21.N)."
          />
        </div>
        <div className="field" style={{ maxWidth: 300 }}>
          <label htmlFor={`${idPrefix}-stranded-reduction`}>
            Stranded sit reduction (TFP)
          </label>
          <input
            id={`${idPrefix}-stranded-reduction`}
            className="input"
            type="number"
            inputMode="decimal"
            step="0.1"
            min={0}
            value={Number.isFinite(form.strandedSitReductionTfp) ? form.strandedSitReductionTfp : ''}
            onChange={(e) =>
              set(
                'strandedSitReductionTfp',
                e.target.value === '' ? Number.NaN : Number(e.target.value),
              )
            }
          />
          <div className="hint">
            Usually 1.0 when sit pay already covered part of the same stranded wait.
          </div>
        </div>
      </details>
    </>
  );
}
