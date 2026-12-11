/**
 * Make It Rain — Add a Trip tab.
 *
 * The main flow, front and center: upload a trip screenshot → read it on
 * your device → review and correct the parsed trip → save → month totals.
 * Clean, minimal, calculator first.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { calculateTripPay, getStepRate, stepForDate } from '@make-it-rain/pay-engine';
import { parseTripTexts } from '@make-it-rain/parser';
import type { ParsedTrip } from '@make-it-rain/parser';
import { readFile } from '../ocr';
import Contract from './Contract';
import {
  api,
  bidMonthLabel,
  bidMonthOf,
  detailsFromParsed,
  fmtCents, fmtDate,
  fmtMinutes,
  type MonthState,
  type Profile,
  type TripInput,
} from '../api';

interface TripForm {
  tripNumber: string;
  tripDate: string;
  baseTfp: number;
  mprTopUpTfp: number;
  sits: number;
  boardings: number;
  tafbText: string;
  premiumMultiplier: number;
  premiumBaseTfp: string;
  premiumSegments: { multiplier: 1 | 1.5 | 2 | 2.5 | 3; baseTfp?: number }[];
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

function tafbTextToMinutes(text: string): number {
  const m = text.trim().match(/^(\d+):([0-5]?\d)$/);
  if (!m) return 0;
  return Number(m[1]) * 60 + Number(m[2]);
}

function formToTripInput(form: TripForm, rate: number): TripInput {
  const out: TripInput = {
    tripNumber: form.tripNumber,
    tripDate: form.tripDate,
    baseTfp: form.baseTfp,
    mprTopUpTfp: form.mprTopUpTfp,
    sits: form.sits,
    boardings: form.boardings,
    tafbMinutes: tafbTextToMinutes(form.tafbText),
    premiumMultiplier: form.premiumMultiplier as 1 | 1.5 | 2 | 2.5 | 3,
    premiumSegments: form.premiumSegments.length > 0 ? form.premiumSegments : undefined,
    aPayTfp: form.aPayTfp,
    intlTfp: form.intlTfp,
    // Reserve premium (§11.G.2): the flag covers the whole trip — when
    // it is on and no override is entered, price it on the whole trip's
    // flown TFP (base minus MPR top-up, which isn't flown). The field
    // is only an override for a partial-reserve / APSB trip.
    reserveFlownTfp: form.reserveOn
      ? (form.reserveFlownTfp > 0
          ? form.reserveFlownTfp
          : Math.max(0, Math.round((form.baseTfp - form.mprTopUpTfp) * 10) / 10))
      : 0,
    blockDelayMinutes: form.blockDelayMinutes,
    groundDelayMinutes: form.groundDelayMinutes,
    strandedMinutes: form.strandedMinutes,
    strandedSitReductionTfp: form.strandedSitReductionTfp,
  };
  const pb = Number(form.premiumBaseTfp);
  if (form.premiumMultiplier > 1 && Number.isFinite(pb) && pb > 0) {
    out.premiumBaseTfp = pb;
  }
  if (form.reassignOn) {
    out.reassignment = {
      actualFlyingTfp: form.reassignActual,
      scheduledFlyingTfp: form.reassignScheduled,
    };
  }
  return out;
}

function parsedToForm(parsed: ParsedTrip): TripForm {
  return {
    tripNumber: parsed.tripNumber,
    tripDate: parsed.tripDate,
    baseTfp: parsed.baseTfp,
    mprTopUpTfp: parsed.mprTopUpTfp ?? 0,
    sits: parsed.sits,
    boardings: parsed.boardings,
    tafbText: fmtMinutes(parsed.tafbMinutes),
    premiumMultiplier: parsed.premiumMultiplier ?? 1,
    premiumBaseTfp:
      parsed.premiumBaseTfp !== undefined && parsed.premiumBaseTfp !== null
        ? String(parsed.premiumBaseTfp)
        : '',
    premiumSegments: parsed.premiumSegments ?? [],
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

function blankForm(date: string): TripForm {
  return {
    tripNumber: '',
    tripDate: date,
    baseTfp: 0,
    mprTopUpTfp: 0,
    sits: 0,
    boardings: 0,
    tafbText: '0:00',
    premiumMultiplier: 1,
    premiumBaseTfp: '',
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

type StepState = 'done' | 'current' | 'todo';

/** Guided flow: upload → review → totals. States follow the month's progress. */
function Steps({ hasFiles, hasParsed, hasSaved }: { hasFiles: boolean; hasParsed: boolean; hasSaved: boolean }) {
  const steps: { label: string; sub: string; state: StepState }[] = [
    { label: 'Upload', sub: 'Trip screenshot', state: hasFiles || hasParsed || hasSaved ? 'done' : 'current' },
    { label: 'Review', sub: 'Check the details', state: hasSaved ? 'done' : hasParsed ? 'current' : 'todo' },
    { label: 'Save', sub: 'Add it to your month', state: hasSaved ? 'done' : hasParsed ? 'current' : 'todo' },
  ];
  return (
    <ol className="steps" aria-label="How it works">
      {steps.map((s, i) => (
        <li key={s.label} className={`step ${s.state}`}>
          <span className="step-dot">{s.state === 'done' ? '✓' : i + 1}</span>
          <span className="step-label">{s.label}</span>
          <span className="step-sub">{s.sub}</span>
        </li>
      ))}
    </ol>
  );
}

export interface CurrentMonthProps {
  profile: Profile;
  months: MonthState[];
  bidMonth: string;
  onBidMonthChange: (m: string) => void;
  onProfileChange: (p: Profile) => void;
  onRefresh: () => Promise<void>;
  onTripLoaded: (trip: TripInput | null, rate: number) => void;
}

export default function CurrentMonth(props: CurrentMonthProps) {
  const { profile, months, bidMonth, onBidMonthChange, onProfileChange, onRefresh, onTripLoaded } = props;
  const month = months.find((m) => m.bidMonth === bidMonth) ?? null;

  const [items, setItems] = useState<{ file: File; url: string | null }[]>([]);
  const files = items.map((i) => i.file);
  const [ocrStatus, setOcrStatus] = useState<string | null>(null);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrText, setOcrText] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedTrip | null>(null);
  const [form, setForm] = useState<TripForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [customRateInput, setCustomRateInput] = useState('');
  const [showCustomRate, setShowCustomRate] = useState(false);
  const [creditLabel, setCreditLabel] = useState('');
  const [creditTfp, setCreditTfp] = useState('');
  const [creditKind, setCreditKind] = useState('sick');
  const fileRef = useRef<HTMLInputElement>(null);

  // Effective rate for this month: the month's stored rate, else the
  // profile's step/custom rate, else blank (user picks).
  const profileRate = useMemo(() => {
    if (profile.customRate) return profile.customRate;
    if (profile.seniorityStep) {
      try {
        const today = new Date().toISOString().slice(0, 10);
        return getStepRate(
          stepForDate(profile.seniorityStep, profile.anniversaryDate, today, `${bidMonth}-01`),
          `${bidMonth}-01`,
        );
      } catch {
        return null;
      }
    }
    return null;
  }, [profile, bidMonth]);
  const rate = month?.rate ?? profileRate ?? 0;

  // Tell the Contract tab what trip is being viewed.
  useEffect(() => {
    if (form && rate > 0) onTripLoaded(formToTripInput(form, rate), rate);
    else if (month && month.trips.length > 0) {
      const last = month.trips[month.trips.length - 1];
      onTripLoaded(
        {
          tripNumber: last.tripNumber,
          tripDate: last.tripDate,
          baseTfp: last.baseTfp,
          mprTopUpTfp: last.mprTopUpTfp,
          sits: last.sits,
          boardings: last.boardings,
          tafbMinutes: last.tafbMinutes,
          premiumMultiplier: last.premiumMultiplier as 1 | 1.5 | 2 | 2.5 | 3,
          premiumBaseTfp: last.premiumBaseTfp ?? undefined,
          premiumSegments: last.details?.premiumSegments as
            | { multiplier: 1 | 1.5 | 2 | 2.5 | 3; baseTfp?: number }[]
            | undefined,
          aPayTfp: last.aPayTfp,
          intlTfp: last.intlTfp,
          reserveFlownTfp: last.reserveFlownTfp,
          blockDelayMinutes: last.blockDelayMinutes,
          groundDelayMinutes: last.groundDelayMinutes,
          strandedMinutes: last.strandedMinutes,
          strandedSitReductionTfp: last.strandedSitReductionTfp ?? 0,
        },
        rate,
      );
    } else {
      onTripLoaded(null, rate);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, month, rate]);

  const priced = useMemo(() => {
    if (!form || rate <= 0) return null;
    try {
      const input = formToTripInput(form, rate);
      return calculateTripPay({
        ...input,
        rate,
        premiumMultiplier: (input.premiumMultiplier ?? 1) as 1 | 1.5 | 2 | 2.5 | 3,
        premiumBaseTfp: input.premiumBaseTfp ?? undefined,
        premiumSegments: input.premiumSegments as
          | { multiplier: 1 | 1.5 | 2 | 2.5 | 3; baseTfp?: number }[]
          | undefined,
        reassignment: input.reassignment ?? undefined,
      });
    } catch {
      return null;
    }
  }, [form, rate]);

  const monthTotals = useMemo(() => {
    if (!month) return { tfp: 0, grossCents: 0, netCents: 0 };
    const tripTfp = month.trips.reduce(
      (s, t) => s + t.baseTfp + t.sits + t.boardings * 0.5,
      0,
    );
    const creditTfp = month.credits.reduce((s, c) => s + c.tfp, 0);
    const tripsGross = month.trips.reduce((s, t) => s + t.totalCents, 0);
    const creditsGross = Math.round(
      month.credits.reduce((s, c) => s + c.tfp, 0) * month.rate * 100,
    );
    const grossCents = tripsGross + creditsGross;
    return {
      tfp: Math.round((tripTfp + creditTfp) * 10) / 10,
      grossCents,
      netCents: Math.round((grossCents * month.netPct) / 100),
    };
  }, [month]);

  function pickFiles(list: FileList | File[] | null) {
    // Keep the current trip on screen until a new read succeeds —
    // a failed screenshot shouldn't wipe it.
    setOcrError(null);
    setSavedNote(null);
    if (!list) {
      items.forEach((i) => i.url && URL.revokeObjectURL(i.url));
      setItems([]);
      return;
    }
    // Append to the current selection (deduped), so a second pick adds
    // the other page instead of replacing the first.
    const seen = new Set(items.map((i) => `${i.file.name}|${i.file.size}|${i.file.lastModified}`));
    const added = Array.from(list)
      .filter((f) => !seen.has(`${f.name}|${f.size}|${f.lastModified}`))
      .map((file) => ({
        file,
        url: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      }));
    setItems([...items, ...added]);
  }

  function removeFile(index: number) {
    const item = items[index];
    if (item?.url) URL.revokeObjectURL(item.url);
    setItems(items.filter((_, i) => i !== index));
    setParsed(null);
    setForm(null);
    setOcrError(null);
  }

  async function readScreenshots() {
    if (files.length === 0) return;
    setOcrError(null);
    setOcrText(null);
    setOcrStatus('Loading reader…');
    setOcrProgress(0);
    const readAll = async (upscaleImage: boolean) => {
      const texts: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const label = files.length > 1 ? `Screenshot ${i + 1} of ${files.length}: ` : '';
        const text = await readFile(
          files[i],
          (status, p) => {
            setOcrStatus(`${label}${status}`);
            setOcrProgress((i + p) / files.length);
          },
          upscaleImage,
        );
        texts.push(text);
      }
      return texts;
    };
    let lastTexts: string[] = [];
    try {
      let texts = await readAll(true);
      lastTexts = texts;
      let result;
      try {
        result = parseTripTexts(texts);
      } catch {
        // Phone OCR can differ at 2x vs native size — try the other pass
        // before giving up.
        setOcrStatus('Trying a second read…');
        texts = await readAll(false);
        lastTexts = texts;
        result = parseTripTexts(texts);
      }
      setOcrText(texts.join('\n---\n'));
      setParsed(result);
      setForm(parsedToForm(result));
      // The trip belongs to the month it starts in (§21.F) — point the
      // pay month at the screenshot date so it saves to the right month.
      const tripMonth = result.tripDate.slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(tripMonth) && tripMonth !== bidMonth) {
        onBidMonthChange(tripMonth);
      }
      setOcrStatus(null);
    } catch (err) {
      setOcrStatus(null);
      setOcrText(lastTexts.length > 0 ? lastTexts.join('\n---\n') : null);
      setOcrError(
        err instanceof Error
          ? err.message
          : 'Could not read this screenshot. Try a clearer image, or enter the trip by hand below.',
      );
    }
  }

  function startManual() {
    setParsed(null);
    setForm(blankForm(`${bidMonth}-01`));
    setOcrError(null);
  }

  async function saveTrip() {
    if (!form || rate <= 0) return;
    setSaving(true);
    setSaveError(null);
    try {
      const ensured = await api.ensureMonth(bidMonth, rate, month?.netPct ?? profile.netPct);
      const saved = await api.addTrip(ensured.id, {
        ...formToTripInput(form, rate),
        details: parsed ? detailsFromParsed(parsed) : null,
      });
      setSavedNote(
        saved.updated
          ? `Trip ${form.tripNumber || ''} updated in ${bidMonthLabel(bidMonth)} — replaced the earlier copy, no duplicate.`
          : `Trip ${form.tripNumber || ''} saved to ${bidMonthLabel(bidMonth)}.`,
      );
      setForm(null);
      setParsed(null);
      pickFiles(null);
      await onRefresh();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Could not save this trip.');
    } finally {
      setSaving(false);
    }
  }

  async function changeRate(next: { seniorityStep: number | null; customRate: number | null }) {
    const nextProfile = { ...profile, ...next, anniversaryDate: null };
    onProfileChange(nextProfile);
    await api.saveProfile(nextProfile);
    const today = new Date().toISOString().slice(0, 10);
    const r =
      next.customRate ??
      (next.seniorityStep
        ? getStepRate(
            stepForDate(next.seniorityStep, null, today, `${bidMonth}-01`),
            `${bidMonth}-01`,
          )
        : 0);
    if (r > 0 && month) {
      await api.ensureMonth(bidMonth, r, month.netPct);
      await onRefresh();
    }
  }

  async function changeNetPct(next: number) {
    if (!month) return;
    await api.ensureMonth(bidMonth, month.rate, next);
    await onRefresh();
  }

  async function addCredit() {
    const tfp = Number(creditTfp);
    if (!creditLabel.trim() || !(tfp > 0)) return;
    const ensured = await api.ensureMonth(bidMonth, rate || 0, month?.netPct ?? profile.netPct);
    await api.addCredit(ensured.id, { label: creditLabel.trim(), tfp, kind: creditKind });
    setCreditLabel('');
    setCreditTfp('');
    await onRefresh();
  }

  const set = <K extends keyof TripForm>(key: K, value: TripForm[K]) =>
    setForm((f) => (f ? { ...f, [key]: value } : f));

  // Flown TFP for the reassignment comparison (§10.R.4.g.6: MPR top-up
  // and Sit Pay are excluded — base already excludes sit/boarding).
  // Actual flying is what was flown, so prefill it when the toggle is
  // switched on instead of leaving 0 and pricing a $0.00 premium.
  const flownTfp = (f: TripForm) => Math.max(0, Math.round((f.baseTfp - f.mprTopUpTfp) * 10) / 10);
  const toggleReassign = (on: boolean) => {
    setForm((f) => {
      if (!f) return f;
      if (on && f.reassignActual <= 0) {
        return { ...f, reassignOn: true, reassignActual: flownTfp(f) };
      }
      return { ...f, reassignOn: on };
    });
  };

  // Warnings the form itself can see (the parser can't): reassignment
  // left at 0 flying, and reassignment replacing an over-duty premium.
  const formWarnings: string[] = [];
  if (form?.reassignOn && form.reassignActual <= 0 && form.reassignScheduled <= 0) {
    formWarnings.push(
      'Reassignment is on but actual and scheduled flying are both 0, so the 1.5x premium pays $0. Enter the flying TFP, or turn reassignment off.',
    );
  }
  if (form?.reassignOn && (form.premiumSegments?.length ?? 0) > 0) {
    formWarnings.push(
      'Reassignment replaces the over-duty premium — this trip prices at 1.5x on the reassignment flying, not the over-duty rate.',
    );
  }

  return (
    <div>
      {previewUrl ? (
        <div
          className="lightbox"
          role="dialog"
          aria-label="Screenshot preview"
          onClick={() => setPreviewUrl(null)}
        >
          <img src={previewUrl} alt="Uploaded screenshot" />
          <span className="lightbox-close" aria-hidden="true">
            ✕
          </span>
        </div>
      ) : null}
      {/* Pay month + settings — MTD totals live on the Dashboard */}
      <div className="card card-compact">
        <div className="hero-top">
          <p className="hero-eyebrow">Pay month</p>
          <input
            className="input hero-month"
            type="month"
            value={bidMonth}
            aria-label="Bid month"
            onChange={(e) => e.target.value && onBidMonthChange(e.target.value)}
          />
        </div>
        <details className="settings-dropdown" key={rate === 0 ? 'unset' : 'set'} open={rate === 0}>
          <summary>
            Pay settings
            {rate > 0 ? (
              <span className="small muted">
                {' '}
                · ${rate.toFixed(2)}/TFP · {month?.netPct ?? profile.netPct}% take-home
              </span>
            ) : null}
          </summary>
        <div className="hero-settings">
        <div className="field-row">
          <div className="field">
            <label htmlFor="rate-step">Pay rate (per TFP)</label>
            <select
              id="rate-step"
              className="input"
              value={profile.customRate ? 'custom' : profile.anniversaryDate && profile.anniversaryDate.length === 10 ? stepForDate(profile.seniorityStep ?? 1, profile.anniversaryDate, new Date().toISOString().slice(0, 10), `${bidMonth}-01`) : (profile.seniorityStep ?? '')}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'custom') {
                  setCustomRateInput(profile.customRate ? String(profile.customRate) : '');
                  setShowCustomRate(true);
                } else if (v === '') {
                  setShowCustomRate(false);
                  void changeRate({ seniorityStep: null, customRate: null });
                } else {
                  setShowCustomRate(false);
                  void changeRate({ seniorityStep: Number(v), customRate: null });
                }
              }}
            >
              <option value="">Pick your step…</option>
              {Array.from({ length: 14 }, (_, i) => i + 1).map((s) => (
                <option key={s} value={s}>
                  Step {s} — ${getStepRate(s, `${bidMonth}-01`).toFixed(2)}
                </option>
              ))}
              <option value="custom">Custom rate…</option>
            </select>
            {showCustomRate ? (
              <div className="mt-8" style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input"
                  type="number"
                  step="0.01"
                  min={0}
                  placeholder="Custom rate per TFP ($)"
                  value={customRateInput}
                  onChange={(e) => setCustomRateInput(e.target.value)}
                />
                <button
                  className="btn btn-ghost btn-small"
                  onClick={() => {
                    const n = Number(customRateInput);
                    if (Number.isFinite(n) && n > 0) {
                      void changeRate({ seniorityStep: null, customRate: n });
                      setCustomRateInput('');
                      setShowCustomRate(false);
                    }
                  }}
                >
                  Apply
                </button>
              </div>
            ) : null}
            <div className="hint">
              {rate > 0 ? `Using $${rate.toFixed(2)} per TFP.` : 'Pick a step or a custom rate to price trips.'}
            </div>
            {profile.seniorityStep ? (
              <>
                <label htmlFor="anniv-date" style={{ marginTop: 10 }}>
                  Step anniversary (DOH)
                </label>
                <input
                  id="anniv-date"
                  className="input"
                  type="date"
                  value={profile.anniversaryDate && profile.anniversaryDate.length === 10 ? profile.anniversaryDate : ''}
                  onChange={(e) => {
                    const nextProfile = { ...profile, anniversaryDate: e.target.value || null };
                    onProfileChange(nextProfile);
                    void api.saveProfile(nextProfile);
                  }}
                />
                <div className="hint">
                  {profile.anniversaryDate && profile.anniversaryDate.length === 10
                    ? `Your step is calculated from your DOH and advances automatically each anniversary. The contract scale bump each March is separate and already included.`
                    : 'Enter your full DOH (with year) and your step calculates automatically. The contract scale bump each March is separate and already included.'}
                </div>
              </>
            ) : null}
          </div>
          <div className="field">
            <label htmlFor="net-pct">Take-home %</label>
            <select
              id="net-pct"
              className="input"
              value={month?.netPct ?? profile.netPct}
              onChange={(e) => void changeNetPct(Number(e.target.value))}
            >
              {[...new Set([50, 55, 60, 65, 70, 75, 80, month?.netPct ?? profile.netPct])]
                .sort((a, b) => a - b)
                .map((p) => (
                  <option key={p} value={p}>
                    {p}%
                  </option>
                ))}
            </select>
          </div>
        </div>
        </div>
        </details>
      </div>

      <Steps hasFiles={files.length > 0} hasParsed={!!parsed} hasSaved={!!savedNote} />

      {/* Upload */}
      <div className="section">
        <p className="section-label section-label-center">
          Trip screenshots<br />Crew Access and/or Trip Details page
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
            if (e.dataTransfer.files?.length) pickFiles(e.dataTransfer.files);
          }}
        >
          <input
            ref={fileRef}
            type="file"
            accept="image/*,.pdf"
            multiple
            onChange={(e) => {
              pickFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <p className="dz-title">
            {files.length > 0 ? 'Add another screenshot' : 'Drop trip screenshots here'}
          </p>
          <p className="dz-sub">or tap to choose. One trip at a time. Won't fit in one screenshot? Add it in parts — both pages, or scrolled pieces.</p>
        </div>
        {items.length > 0 ? (
          <ul className="file-list">
            {items.map((item, i) => (
              <li key={`${item.file.name}|${item.file.size}|${item.file.lastModified}`}>
                {item.url ? (
                  <button
                    type="button"
                    className="file-thumb-btn"
                    aria-label={`View ${item.file.name}`}
                    onClick={() => setPreviewUrl(item.url)}
                  >
                    <img src={item.url} alt="" className="file-thumb" />
                  </button>
                ) : null}
                <span className="file-name">{item.file.name}</span>
                <button
                  type="button"
                  className="file-remove"
                  aria-label={`Remove ${item.file.name}`}
                  onClick={() => removeFile(i)}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        ) : null}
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
            {ocrText ? (
              <button
                className="btn btn-ghost btn-small"
                onClick={() => void navigator.clipboard?.writeText(ocrText)}
              >
                Copy details for support
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="mt-16" style={{ display: 'flex', gap: 10 }}>
          <button
            className="btn btn-primary"
            disabled={files.length === 0 || !!ocrStatus}
            onClick={() => void readScreenshots()}
          >
            {files.length > 1 ? 'Read screenshots' : 'Read screenshot'}
          </button>
          <button className="btn btn-ghost" onClick={startManual}>
            Enter by hand
          </button>
        </div>
        <p className="small muted mt-8">
          Screenshots are read on your device. Only the pay figures are saved.
        </p>
      </div>

      {/* Review form */}
      {form ? (
        <div className="card">
          <p className="section-label">Review trip</p>
          {parsed?.warnings?.length || formWarnings.length ? (
            <div className="notice notice-warn">
              {parsed?.warnings?.map((w) => (
                <p key={w}>{w}</p>
              ))}
              {formWarnings.map((w) => (
                <p key={w}>{w}</p>
              ))}
            </div>
          ) : null}
          {parsed ? (
            <details className="derivation">
              <summary>How this was read</summary>
              <ul>
                {parsed.derivation.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
              {(
                <button
                  className="btn btn-ghost btn-small"
                  onClick={() => void navigator.clipboard?.writeText(ocrText ?? JSON.stringify(parsed, null, 2))}
                >
                  Copy details for support
                </button>
              )}
            </details>
          ) : null}
          <div className="field-row">
            <div className="field">
              <label>Trip number</label>
              <input className="input" value={form.tripNumber} onChange={(e) => set('tripNumber', e.target.value)} />
            </div>
            <div className="field">
              <label>Start date</label>
              <input
                className="input"
                type="date"
                value={form.tripDate}
                onChange={(e) => set('tripDate', e.target.value)}
              />
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label>Base TFP</label>
              <input
                className="input"
                type="number"
                step="0.1"
                value={form.baseTfp}
                onChange={(e) => set('baseTfp', Number(e.target.value))}
              />
              <div className="hint">Credited TFP, including any guarantee pay, not counting sit + boarding.</div>
            </div>
            <div className="field">
              <label>Guarantee pay (TFP)</label>
              <input
                className="input"
                type="number"
                step="0.1"
                value={form.mprTopUpTfp}
                onChange={(e) => set('mprTopUpTfp', Number(e.target.value))}
              />
              <div className="hint">Extra TFP added when a trip pays less than the minimum guarantee. Premium doesn’t multiply it.</div>
            </div>
          </div>
          <div className="field-row">
            <div className="field">
              <label>Sits</label>
              <input
                className="input"
                type="number"
                min={0}
                value={form.sits}
                onChange={(e) => set('sits', Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>Boardings</label>
              <input
                className="input"
                type="number"
                min={0}
                value={form.boardings}
                onChange={(e) => set('boardings', Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>TAFB (h:mm)</label>
              <input className="input" value={form.tafbText} onChange={(e) => set('tafbText', e.target.value)} />
            </div>
          </div>

          <div className="field">
            <label>Premium</label>
            <div className="chips">
              {[1, 1.5, 2, 2.5, 3].map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`chip${form.premiumMultiplier === m ? ' active' : ''}`}
                  onClick={() => set('premiumMultiplier', m)}
                >
                  {m}x
                </button>
              ))}
            </div>
            {form.premiumMultiplier > 1 ? (
              <div className="field" style={{ marginTop: 12, maxWidth: 260 }}>
                <label>TFP the premium applies to</label>
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  placeholder="auto"
                  value={form.premiumBaseTfp}
                  onChange={(e) => set('premiumBaseTfp', e.target.value)}
                />
                <div className="hint">Leave blank and it's figured for you. Add Trip Details for the exact number.</div>
              </div>
            ) : null}
          </div>

          <div className="field-row">
            <div className="field">
              <label>A-pay TFP (Pos FA)</label>
              <input
                className="input"
                type="number"
                step="0.1"
                value={form.aPayTfp}
                onChange={(e) => set('aPayTfp', Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>International TFP</label>
              <input
                className="input"
                type="number"
                step="0.1"
                value={form.intlTfp}
                onChange={(e) => set('intlTfp', Number(e.target.value))}
              />
            </div>
          </div>

          <div className="toggle-row">
            <div>
              <div className="t-label">Reserve premium applies</div>
              <div className="t-hint">Use when this trip was flown on a reserve day — $2.50 per TFP actually flown, for the whole trip.</div>
            </div>
            <input
              type="checkbox"
              className="switch"
              checked={form.reserveOn}
              onChange={(e) => set('reserveOn', e.target.checked)}
              aria-label="Reserve premium applies"
            />
          </div>
          {form.reserveOn ? (
            <div className="field mt-8">
              <label>TFP flown on reserve (APSB / flown) — only if part of the trip was on reserve</label>
              <input
                className="input"
                type="number"
                step="0.1"
                value={form.reserveFlownTfp || ''}
                placeholder={String(flownTfp(form))}
                onChange={(e) => set('reserveFlownTfp', Number(e.target.value))}
              />
            </div>
          ) : null}

          <div className="toggle-row">
            <div>
              <div className="t-label">Reassignment pay</div>
              <div className="t-hint">Use when the trip was reassigned — 1.5x on the greater of actual or scheduled flying.</div>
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
              <div className="field">
                <label>Actual flying TFP</label>
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  value={form.reassignActual}
                  onChange={(e) => set('reassignActual', Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label>Scheduled flying TFP</label>
                <input
                  className="input"
                  type="number"
                  step="0.1"
                  value={form.reassignScheduled}
                  onChange={(e) => set('reassignScheduled', Number(e.target.value))}
                />
              </div>
            </div>
          ) : null}

          <details
            className="mt-8"
            open={form.blockDelayMinutes > 0 || form.groundDelayMinutes > 0 || form.strandedMinutes > 0}
          >
            <summary className="small" style={{ cursor: 'pointer', fontWeight: 600 }}>
              Delays
            </summary>
          <div className="field-row mt-8">
            <div className="field">
              <label>Block delay (mins)</label>
              <input
                className="input"
                type="number"
                min={0}
                value={form.blockDelayMinutes}
                onChange={(e) => set('blockDelayMinutes', Number(e.target.value))}
              />
              <div className="hint">Pays only at 11+ minutes (§21.J).</div>
            </div>
            <div className="field">
              <label>Ground delay (mins)</label>
              <input
                className="input"
                type="number"
                min={0}
                value={form.groundDelayMinutes}
                onChange={(e) => set('groundDelayMinutes', Number(e.target.value))}
              />
              <div className="hint">Pays only at 11+ minutes (§21.J).</div>
            </div>
            <div className="field">
              <label>Stranded (mins)</label>
              <input
                className="input"
                type="number"
                min={0}
                value={form.strandedMinutes}
                onChange={(e) => set('strandedMinutes', Number(e.target.value))}
              />
              <div className="hint">Use when stranded away from base (§21.N).</div>
            </div>
          </div>
          </details>

          {priced ? (
            <div className="mt-16">
              <p className="section-label">This trip pays</p>
              {priced.lines.map((l) => (
                <div className="kv" key={l.label}>
                  <span className="k">
                    {l.label}
                    {l.tfp > 0 ? ` · ${l.tfp} TFP` : ''}
                  </span>
                  <span className="v money">{fmtCents(Math.round(l.amount * 100))}</span>
                </div>
              ))}
              <div className="totals-row" style={{ borderTop: '1px solid var(--border)', marginTop: 8 }}>
                <span className="k">Trip total</span>
                <span className="v money money-big">{fmtCents(Math.round(priced.total * 100))}</span>
              </div>
              <details className="why-dropdown" style={{ marginTop: 12 }}>
                <summary>Why?</summary>
                <Contract trip={form && rate > 0 ? formToTripInput(form, rate) : null} rate={rate} />
              </details>
            </div>
          ) : (
            <div className="notice notice-warn mt-16">
              <p>Set your pay rate above to price this trip.</p>
            </div>
          )}

          {saveError ? (
            <div className="notice notice-error mt-16">
              <p>{saveError}</p>
            </div>
          ) : null}
          {month?.trips.some(
            (t) => t.tripNumber === form.tripNumber && t.tripDate === form.tripDate,
          ) ? (
            <p className="small muted mt-16">
              Trip {form.tripNumber} is already saved in {bidMonthLabel(bidMonth)} — saving
              updates it with these figures instead of adding a duplicate.
            </p>
          ) : null}
          <div className="mt-16" style={{ display: 'flex', gap: 10 }}>
            <button className="btn btn-accent" disabled={saving || rate <= 0 || !priced} onClick={() => void saveTrip()}>
              {saving ? 'Saving…' : 'Save trip'}
            </button>
            <button
              className="btn btn-ghost"
              onClick={() => {
                setForm(null);
                setParsed(null);
              }}
            >
              Discard
            </button>
          </div>
        </div>
      ) : null}

      {savedNote ? (
        <div className="notice notice-info">
          <p>{savedNote}</p>
        </div>
      ) : null}

      {/* Saved trips */}
      {month && month.trips.length > 0 ? (
        <div className="card">
          <p className="section-label">Trips in {bidMonthLabel(bidMonth)}</p>
          {month.trips.map((t) => (
            <div key={t.id} className="trip-row">
              <div>
                <div className="t-num">Trip {t.tripNumber}</div>
                <div className="t-meta">
                  {fmtDate(t.tripDate)} · {t.baseTfp + t.sits + t.boardings * 0.5} TFP
                  {t.premiumMultiplier > 1 ? ` · ${t.premiumMultiplier}x` : ''}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="t-total money">{fmtCents(t.totalCents)}</span>
                <button
                  className="btn-danger-ghost"
                  onClick={async () => {
                    await api.deleteTrip(t.id);
                    await onRefresh();
                  }}
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {/* Manual credited-TFP rows */}
      <div className="card">
        <p className="section-label">Sick, vacation & other credited days</p>
        {month && month.credits.length > 0 ? (
          month.credits.map((c) => (
            <div className="kv" key={c.id}>
              <span className="k">{c.label}</span>
              <span>
                <span className="v money">{fmtCents(Math.round(c.tfp * month.rate * 100))}</span>{' '}
                <button
                  className="btn-danger-ghost"
                  onClick={async () => {
                    await api.deleteCredit(c.id);
                    await onRefresh();
                  }}
                >
                  Remove
                </button>
              </span>
            </div>
          ))
        ) : (
          <p className="muted small">No credited days added yet.</p>
        )}
        <div className="field-row mt-16">
          <div className="field">
            <label>Label</label>
            <input
              className="input"
              placeholder="e.g. Vacation"
              value={creditLabel}
              onChange={(e) => setCreditLabel(e.target.value)}
            />
          </div>
          <div className="field">
            <label>TFP</label>
            <input
              className="input"
              type="number"
              step="0.1"
              placeholder="28"
              value={creditTfp}
              onChange={(e) => setCreditTfp(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Activity</label>
            <select className="input" value={creditKind} onChange={(e) => setCreditKind(e.target.value)}>
              <option value="sick">Sick</option>
              <option value="vacation">Vacation</option>
              <option value="pay_protected">Pay protected</option>
              <option value="training">Training</option>
              <option value="other">Other</option>
            </select>
          </div>
        </div>
        <button className="btn btn-ghost btn-small" onClick={() => void addCredit()}>
          Add credited days
        </button>
      </div>
    </div>
  );
}
