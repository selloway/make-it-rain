/**
 * Make It Rain API — routes (Phase 2, contract §2).
 *
 * Every query is scoped by the session's user_id (data isolation is a
 * correctness requirement). Money is integer cents; TFP is a number with
 * at most 1 decimal. Errors are always `{error: "…"}` JSON — never a
 * stack trace or SQL.
 *
 * Trips are priced server-side with @make-it-rain/pay-engine
 * `calculateTripPay`, using the rate from the month row.
 */
import { Router, type Request, type Response, type NextFunction } from 'express';
import type { Pool, QueryResultRow } from 'pg';
import {
  calculateTripPay,
  getStepRate,
  stepForDate,
  type PayLine,
  type PremiumMultiplier,
  type PremiumSegment,
} from '@make-it-rain/pay-engine';
import { getPool } from './db.js';
import {
  createSession,
  deleteSession,
  generateRecoveryCode,
  hashPassword,
  requestToken,
  requireAuth,
  verifyPassword,
  verifyRecoveryCode,
} from './auth.js';

// ---------------------------------------------------------------- errors

class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function badRequest(message: string): ApiError {
  return new ApiError(400, message);
}

function notFound(message = 'Not found.'): ApiError {
  return new ApiError(404, message);
}

type AsyncHandler = (req: Request, res: Response, next: NextFunction) => Promise<void>;

type SyncHandler = (req: Request, res: Response, next: NextFunction) => void;

function wrap(fn: AsyncHandler): SyncHandler {
  return (req, res, next) => {
    fn(req, res, next).catch(next);
  };
}

/** Single path param as a plain string (@types/express v5 types it string | string[]). */
function param(req: Request, name: string): string {
  const value = req.params[name];
  return Array.isArray(value) ? value[0] : value;
}

// ------------------------------------------------------------ validation

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** First present (not undefined/null) value under any of the given keys. */
function pick(body: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    const value = body[key];
    if (value !== undefined && value !== null) return value;
  }
  return undefined;
}

function asNumber(value: unknown, field: string): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) {
    throw badRequest(`"${field}" must be a number.`);
  }
  return n;
}

function asOptionalNumber(value: unknown, field: string): number | null {
  if (value === undefined || value === null) return null;
  return asNumber(value, field);
}

function asInt(value: unknown, field: string, min = 0): number {
  const n = asNumber(value, field);
  if (!Number.isInteger(n) || n < min || n > 2147483647) {
    throw badRequest(`"${field}" must be a whole number between ${min} and 2147483647.`);
  }
  return n;
}

function asOptionalInt(value: unknown, field: string, min = 0): number {
  if (value === undefined || value === null) return 0;
  return asInt(value, field, min);
}

function asNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw badRequest(`"${field}" is required.`);
  }
  return value.trim();
}

function asBidMonth(value: unknown, field: string): string {
  const s = asNonEmptyString(value, field);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) {
    throw badRequest(`"${field}" must look like "YYYY-MM".`);
  }
  return s;
}

function asTripDate(value: unknown, field: string): string {
  const s = asNonEmptyString(value, field);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw badRequest(`"${field}" must be a valid date like "2026-11-02".`);
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw badRequest(`"${field}" must be a valid date like "2026-11-02".`);
  }
  return s;
}

function asNonnegativeNumber(value: unknown, field: string, max = 99999.9): number {
  const n = asNumber(value, field);
  if (n < 0 || n > max) {
    throw badRequest(`"${field}" must be between 0 and ${max}.`);
  }
  // TFP columns store one decimal; round before pricing so the saved
  // total and a reopened editor agree.
  return Math.round(n * 10) / 10;
}

function asOptionalNonnegativeNumber(
  value: unknown,
  field: string,
  max = 99999.9,
): number | null {
  if (value === undefined || value === null) return null;
  return asNonnegativeNumber(value, field, max);
}

function asPremiumMultiplier(value: unknown): PremiumMultiplier {
  if (value === undefined || value === null) return 1;
  const n = asNumber(value, 'premiumMultiplier');
  if (n !== 1 && n !== 1.5 && n !== 2 && n !== 2.5 && n !== 3) {
    throw badRequest('"premiumMultiplier" must be 1, 1.5, 2, 2.5 or 3.');
  }
  return n;
}

// ------------------------------------------------------------- row shapes

interface TripRecord {
  id: string;
  monthId: string;
  tripNumber: string;
  tripDate: string;
  baseTfp: number;
  mprTopUpTfp: number;
  sits: number;
  boardings: number;
  tafbMinutes: number;
  premiumMultiplier: number;
  premiumBaseTfp: number | null;
  aPayTfp: number;
  intlTfp: number;
  reserveFlownTfp: number;
  blockDelayMinutes: number;
  groundDelayMinutes: number;
  strandedMinutes: number;
  strandedSitReductionTfp: number;
  reassignment: { actualFlyingTfp: number; scheduledFlyingTfp: number } | null;
  manuallyEdited: boolean;
  totalCents: number;
  lines: PayLine[];
  details: TripDetails | null;
}

interface CreditRecord {
  id: string;
  monthId: string;
  label: string;
  tfp: number;
  kind: string;
}

interface MonthSummary {
  id: string;
  bidMonth: string;
  rate: number;
  netPct: number;
  tripCount: number;
  tfpTotal: number;
  grossCents: number;
}

interface ProfileShape {
  seniorityStep: number | null;
  anniversaryDate: string | null;
  customRate: number | null;
  netPctMode: 'preset' | 'custom';
  netPct: number;
}

const TRIP_COLUMNS = `t.id, t.month_id, to_char(t.trip_date, 'YYYY-MM-DD') AS trip_date,
  t.trip_number, t.base_tfp, t.mpr_top_up_tfp, t.sits, t.boardings,
  t.tafb_minutes, t.premium_multiplier, t.premium_base_tfp, t.a_pay_tfp,
  t.intl_tfp, t.reserve_flown_tfp, t.block_delay_minutes,
  t.ground_delay_minutes, t.stranded_minutes, t.stranded_sit_reduction_tfp,
  t.reassignment_actual_tfp, t.reassignment_scheduled_tfp, t.manually_edited,
  t.total_cents, t.lines, t.details`;

function toTripRecord(row: QueryResultRow): TripRecord {
  return {
    id: row.id as string,
    monthId: row.month_id as string,
    tripNumber: row.trip_number as string,
    tripDate: row.trip_date as string,
    baseTfp: Number(row.base_tfp),
    mprTopUpTfp: Number(row.mpr_top_up_tfp),
    sits: Number(row.sits),
    boardings: Number(row.boardings),
    tafbMinutes: Number(row.tafb_minutes),
    premiumMultiplier: Number(row.premium_multiplier),
    premiumBaseTfp: row.premium_base_tfp === null ? null : Number(row.premium_base_tfp),
    aPayTfp: Number(row.a_pay_tfp),
    intlTfp: Number(row.intl_tfp),
    reserveFlownTfp: Number(row.reserve_flown_tfp),
    blockDelayMinutes: Number(row.block_delay_minutes),
    groundDelayMinutes: Number(row.ground_delay_minutes),
    strandedMinutes: Number(row.stranded_minutes),
    strandedSitReductionTfp: Number(row.stranded_sit_reduction_tfp ?? 0),
    reassignment:
      row.reassignment_actual_tfp === null || row.reassignment_actual_tfp === undefined ||
      row.reassignment_scheduled_tfp === null || row.reassignment_scheduled_tfp === undefined
        ? null
        : {
            actualFlyingTfp: Number(row.reassignment_actual_tfp),
            scheduledFlyingTfp: Number(row.reassignment_scheduled_tfp),
          },
    manuallyEdited: row.manually_edited === true,
    totalCents: Number(row.total_cents),
    lines: (row.lines ?? []) as PayLine[],
    details: (row.details ?? null) as TripDetails | null,
  };
}

function toCreditRecord(row: QueryResultRow): CreditRecord {
  return {
    id: row.id as string,
    monthId: row.month_id as string,
    label: row.label as string,
    tfp: Number(row.tfp),
    kind: row.kind as string,
  };
}

function toProfileShape(row: QueryResultRow | null): ProfileShape {
  if (!row) {
    return { seniorityStep: null, anniversaryDate: null, customRate: null, netPctMode: 'preset', netPct: 60 };
  }
  return {
    seniorityStep: row.seniority_step === null ? null : Number(row.seniority_step),
    anniversaryDate:
      row.anniversary_date === null || row.anniversary_date === undefined
        ? null
        : String(row.anniversary_date),
    customRate: row.custom_rate === null ? null : Number(row.custom_rate),
    netPctMode: row.net_pct_mode as 'preset' | 'custom',
    netPct: Number(row.net_pct),
  };
}

// ---------------------------------------------------------- scoped lookup

async function monthForUser(pool: Pool, userId: string, monthId: string) {
  const { rows } = await pool.query(
    'SELECT id, bid_month, rate, net_pct FROM months WHERE id = $1 AND user_id = $2',
    [monthId, userId],
  );
  return rows[0] as QueryResultRow | undefined;
}

// ------------------------------------------------------------ trip pricing

interface TripDetails {
  legs: { flight: string; from: string; to: string; depart: string; arrive: string; pos: string }[];
  layovers: string[];
  dutyMinutes: number | null;
  tripDays: number | null;
  premiumSegments?: { multiplier: number; baseTfp?: number | undefined }[];
}

interface ParsedTripInput {
  tripNumber: string;
  tripDate: string;
  baseTfp: number;
  mprTopUpTfp: number;
  sits: number;
  boardings: number;
  tafbMinutes: number;
  premiumMultiplier: PremiumMultiplier;
  premiumBaseTfp: number | null;
  premiumSegments: { multiplier: PremiumMultiplier; baseTfp?: number | undefined }[];
  aPayTfp: number;
  intlTfp: number;
  reserveFlownTfp: number;
  blockDelayMinutes: number;
  groundDelayMinutes: number;
  strandedMinutes: number;
  strandedSitReductionTfp: number;
  reassignment: { actualFlyingTfp: number; scheduledFlyingTfp: number } | null;
  details: TripDetails | null;
}

function parsePremiumSegments(raw: unknown, field: string): ParsedTripInput['premiumSegments'] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw badRequest(`"${field}" must be an array.`);
  if (raw.length > 10) throw badRequest(`"${field}" can have at most 10 segments.`);
  return raw.map((seg, i) => {
    if (!isRecord(seg)) throw badRequest(`"${field}[${i}]" must be an object.`);
    const multiplier = asPremiumMultiplier(pick(seg, 'multiplier'));
    if (multiplier <= 1) {
      throw badRequest(`"${field}[${i}].multiplier" must be 1.5, 2, 2.5 or 3.`);
    }
    const baseTfp = asOptionalNonnegativeNumber(
      pick(seg, 'baseTfp', 'base_tfp'),
      `${field}[${i}].baseTfp`,
    );
    return { multiplier, baseTfp: baseTfp ?? undefined };
  });
}

function parseReassignment(body: Record<string, unknown>): ParsedTripInput['reassignment'] {
  const raw = pick(body, 'reassignment');
  if (raw === undefined || raw === null) {
    const actual = pick(body, 'reassignmentActualTfp', 'reassignment_actual_tfp');
    const scheduled = pick(body, 'reassignmentScheduledTfp', 'reassignment_scheduled_tfp');
    if (actual === undefined && scheduled === undefined) return null;
    return {
      actualFlyingTfp: asNonnegativeNumber(actual, 'reassignmentActualTfp'),
      scheduledFlyingTfp: asNonnegativeNumber(scheduled, 'reassignmentScheduledTfp'),
    };
  }
  if (!isRecord(raw)) throw badRequest('"reassignment" must be an object or null.');
  return {
    actualFlyingTfp: asNonnegativeNumber(
      pick(raw, 'actualFlyingTfp', 'actual_flying_tfp', 'actualTfp', 'actual_tfp'),
      'reassignment.actualFlyingTfp',
    ),
    scheduledFlyingTfp: asNonnegativeNumber(
      pick(raw, 'scheduledFlyingTfp', 'scheduled_flying_tfp', 'scheduledTfp', 'scheduled_tfp'),
      'reassignment.scheduledFlyingTfp',
    ),
  };
}

/** Parse a trip body (camelCase or snake_case) — the ParsedTrip pay fields. */
function parseTripBody(body: unknown): ParsedTripInput {
  if (!isRecord(body)) throw badRequest('Trip body must be a JSON object.');
  const tripNumber = asNonEmptyString(pick(body, 'tripNumber', 'trip_number'), 'tripNumber');
  if (tripNumber.length > 20) throw badRequest('"tripNumber" must be 20 characters or fewer.');
  const tripDate = asTripDate(pick(body, 'tripDate', 'trip_date'), 'tripDate');
  const baseTfp = asNonnegativeNumber(pick(body, 'baseTfp', 'base_tfp'), 'baseTfp');
  const mprTopUpTfp =
    asOptionalNonnegativeNumber(pick(body, 'mprTopUpTfp', 'mpr_top_up_tfp'), 'mprTopUpTfp') ?? 0;
  if (mprTopUpTfp > baseTfp) {
    throw badRequest('"mprTopUpTfp" must be between 0 and baseTfp.');
  }
  const details = parseTripDetails(body.details);
  const hasTopLevelSegments =
    Object.prototype.hasOwnProperty.call(body, 'premiumSegments') ||
    Object.prototype.hasOwnProperty.call(body, 'premium_segments');
  const premiumSegments = hasTopLevelSegments
    ? parsePremiumSegments(pick(body, 'premiumSegments', 'premium_segments'), 'premiumSegments')
    : parsePremiumSegments(details?.premiumSegments, 'details.premiumSegments');
  return {
    tripNumber,
    tripDate,
    baseTfp,
    mprTopUpTfp,
    sits: asOptionalInt(pick(body, 'sits'), 'sits'),
    boardings: asOptionalInt(pick(body, 'boardings'), 'boardings'),
    tafbMinutes: asOptionalInt(pick(body, 'tafbMinutes', 'tafb_minutes'), 'tafbMinutes'),
    premiumMultiplier: asPremiumMultiplier(pick(body, 'premiumMultiplier', 'premium_multiplier')),
    premiumBaseTfp: asOptionalNonnegativeNumber(
      pick(body, 'premiumBaseTfp', 'premium_base_tfp'),
      'premiumBaseTfp',
    ),
    premiumSegments,
    aPayTfp: asOptionalNonnegativeNumber(pick(body, 'aPayTfp', 'a_pay_tfp'), 'aPayTfp') ?? 0,
    intlTfp: asOptionalNonnegativeNumber(pick(body, 'intlTfp', 'intl_tfp'), 'intlTfp') ?? 0,
    reserveFlownTfp:
      asOptionalNonnegativeNumber(
        pick(body, 'reserveFlownTfp', 'reserve_flown_tfp'),
        'reserveFlownTfp',
      ) ?? 0,
    blockDelayMinutes: asOptionalInt(
      pick(body, 'blockDelayMinutes', 'block_delay_minutes'),
      'blockDelayMinutes',
    ),
    groundDelayMinutes: asOptionalInt(
      pick(body, 'groundDelayMinutes', 'ground_delay_minutes'),
      'groundDelayMinutes',
    ),
    strandedMinutes: asOptionalInt(
      pick(body, 'strandedMinutes', 'stranded_minutes'),
      'strandedMinutes',
    ),
    strandedSitReductionTfp:
      asOptionalNonnegativeNumber(
        pick(body, 'strandedSitReductionTfp', 'stranded_sit_reduction_tfp'),
        'strandedSitReductionTfp',
        999.9,
      ) ?? 0,
    reassignment: parseReassignment(body),
    details,
  };
}

/** Whitelist trip details — legs/layovers only, never names or free text. */
function parseTripDetails(raw: unknown): TripDetails | null {
  if (!isRecord(raw)) return null;
  const str = (v: unknown, max = 12) => (typeof v === 'string' ? v.slice(0, max) : '');
  const legs = Array.isArray(raw.legs)
    ? raw.legs.slice(0, 20).filter(isRecord).map((l) => ({
        flight: str(l.flight),
        from: str(l.from, 4),
        to: str(l.to, 4),
        depart: str(l.depart, 5),
        arrive: str(l.arrive, 5),
        pos: str(l.pos, 4),
      }))
    : [];
  const layovers = Array.isArray(raw.layovers)
    ? raw.layovers.slice(0, 10).map((x) => str(x, 4)).filter(Boolean)
    : [];
  const num = (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
  const premiumSegments = parsePremiumSegments(raw.premiumSegments, 'details.premiumSegments');
  if (legs.length === 0 && layovers.length === 0 && premiumSegments.length === 0) return null;
  return {
    legs,
    layovers,
    dutyMinutes: num(raw.dutyMinutes),
    tripDays: num(raw.tripDays),
    premiumSegments: premiumSegments.length > 0 ? premiumSegments : undefined,
  };
}

function priceTrip(input: ParsedTripInput, rate: number): { totalCents: number; lines: PayLine[] } {
  const result = calculateTripPay({
    tripNumber: input.tripNumber,
    tripDate: input.tripDate,
    rate,
    baseTfp: input.baseTfp,
    mprTopUpTfp: input.mprTopUpTfp,
    sits: input.sits,
    boardings: input.boardings,
    tafbMinutes: input.tafbMinutes,
    premiumMultiplier: input.premiumMultiplier,
    premiumBaseTfp: input.premiumBaseTfp ?? undefined,
    premiumSegments: input.premiumSegments as PremiumSegment[],
    aPayTfp: input.aPayTfp,
    intlTfp: input.intlTfp,
    reserveFlownTfp: input.reserveFlownTfp,
    blockDelayMinutes: input.blockDelayMinutes,
    groundDelayMinutes: input.groundDelayMinutes,
    strandedMinutes: input.strandedMinutes,
    strandedSitReductionTfp: input.strandedSitReductionTfp,
    reassignment: input.reassignment ?? undefined,
  });
  return { totalCents: Math.round(result.total * 100), lines: result.lines };
}

/**
 * Keep leg details and premium segments in one stored details object.
 * Manual edits preserve the saved legs and only replace/clear segments;
 * screenshot saves use the new screenshot details when supplied, otherwise
 * preserve the old legs while still syncing the newly priced segments.
 */
function detailsWithSegments(
  base: TripDetails | null,
  segments: ParsedTripInput['premiumSegments'],
): TripDetails | null {
  if (!base && segments.length === 0) return null;
  const details: TripDetails = base
    ? { ...base, legs: [...base.legs], layovers: [...base.layovers] }
    : { legs: [], layovers: [], dutyMinutes: null, tripDays: null };
  if (segments.length > 0) details.premiumSegments = segments;
  else delete details.premiumSegments;
  if (details.legs.length === 0 && details.layovers.length === 0 && segments.length === 0) {
    return null;
  }
  return details;
}

async function insertTrip(
  pool: Pool,
  monthId: string,
  rate: number,
  input: ParsedTripInput,
): Promise<TripRecord & { updated: boolean }> {
  const { totalCents, lines } = priceTrip(input, rate);
  // Re-uploading a trip (e.g. after it completes and delay pay lands)
  // updates the saved copy instead of duplicating it. Same trip number
  // on the same start date in the same month = same trip.
  const existing = await pool.query(
    'SELECT id, details FROM trips WHERE month_id = $1 AND trip_number = $2 AND trip_date = $3',
    [monthId, input.tripNumber, input.tripDate],
  );
  const existingDetails = (existing.rows[0]?.details ?? null) as TripDetails | null;
  const details = detailsWithSegments(input.details ?? existingDetails, input.premiumSegments);
  const values = [
    monthId,
    input.tripNumber,
    input.tripDate,
    input.baseTfp,
    input.mprTopUpTfp,
    input.sits,
    input.boardings,
    input.tafbMinutes,
    input.premiumMultiplier,
    input.premiumBaseTfp,
    input.aPayTfp,
    input.intlTfp,
    input.reserveFlownTfp,
    input.blockDelayMinutes,
    input.groundDelayMinutes,
    input.strandedMinutes,
    input.strandedSitReductionTfp,
    input.reassignment?.actualFlyingTfp ?? null,
    input.reassignment?.scheduledFlyingTfp ?? null,
    totalCents,
    JSON.stringify(lines),
    details ? JSON.stringify(details) : null,
  ];
  if (existing.rows.length > 0) {
    const { rows } = await pool.query(
      `UPDATE trips SET base_tfp = $1, mpr_top_up_tfp = $2, sits = $3,
         boardings = $4, tafb_minutes = $5, premium_multiplier = $6,
         premium_base_tfp = $7, a_pay_tfp = $8, intl_tfp = $9,
         reserve_flown_tfp = $10, block_delay_minutes = $11,
         ground_delay_minutes = $12, stranded_minutes = $13,
         stranded_sit_reduction_tfp = $14,
         reassignment_actual_tfp = $15, reassignment_scheduled_tfp = $16,
         manually_edited = false,
         total_cents = $17, lines = $18::jsonb, details = $19::jsonb, updated_at = now()
       WHERE id = $20
       RETURNING ${TRIP_COLUMNS.replaceAll('t.', '')}`,
      [...values.slice(3), existing.rows[0].id],
    );
    return { ...toTripRecord(rows[0]), updated: true };
  }
  const { rows } = await pool.query(
    `INSERT INTO trips (month_id, trip_number, trip_date, base_tfp, mpr_top_up_tfp,
       sits, boardings, tafb_minutes, premium_multiplier, premium_base_tfp,
       a_pay_tfp, intl_tfp, reserve_flown_tfp, block_delay_minutes,
       ground_delay_minutes, stranded_minutes, stranded_sit_reduction_tfp,
       reassignment_actual_tfp, reassignment_scheduled_tfp, manually_edited,
       total_cents, lines, details)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,false,$20,$21,$22)
     RETURNING ${TRIP_COLUMNS.replaceAll('t.', '')}`,
    values,
  );
  return { ...toTripRecord(rows[0]), updated: false };
}

// ------------------------------------------------------------------ router

export function createApiRouter(): Router {
  const router = Router();
  const pool: Pool = getPool();

  // ------------------------------------------------------------ auth
  router.post(
    '/auth/signup',
    wrap(async (req, res) => {
      if (!isRecord(req.body)) throw badRequest('Body must be a JSON object.');
      const username = asNonEmptyString(req.body.username, 'username');
      if (username.length < 3 || username.length > 30 || /\s/.test(username)) {
        throw badRequest('Username must be 3–30 characters with no spaces.');
      }
      const password = req.body.password;
      if (typeof password !== 'string' || password.length < 8) {
        throw badRequest('Password must be at least 8 characters.');
      }
      const passwordHash = await hashPassword(password);
      const recovery = generateRecoveryCode();
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows } = await client.query(
          'INSERT INTO users (username, password_hash, recovery_code_hash) VALUES ($1, $2, $3) RETURNING id, username',
          [username, passwordHash, recovery.hash],
        );
        const userId = rows[0].id as string;
        // New accounts are comped (Sera's rule: owner + friends-code users).
        await client.query(
          `INSERT INTO subscriptions (user_id, status, discount_percent)
           VALUES ($1, 'comped', 100)`,
          [userId],
        );
        await client.query('COMMIT');
        const token = await createSession(pool, userId);
        // The recovery code is shown once, here; only its hash is stored.
        res.status(201).json({
          token,
          username: rows[0].username as string,
          recoveryCode: recovery.code,
        });
      } catch (err) {
        await client.query('ROLLBACK');
        if ((err as { code?: string }).code === '23505') {
          throw new ApiError(409, 'That username is already taken.');
        }
        throw err;
      } finally {
        client.release();
      }
    }),
  );

  router.post(
    '/auth/signin',
    wrap(async (req, res) => {
      if (!isRecord(req.body)) throw badRequest('Body must be a JSON object.');
      const username = asNonEmptyString(req.body.username, 'username');
      const password = req.body.password;
      if (typeof password !== 'string') throw badRequest('Password is required.');
      const { rows } = await pool.query(
        'SELECT id, username, password_hash, recovery_code_hash FROM users WHERE username = $1',
        [username],
      );
      const user = rows[0] as QueryResultRow | undefined;
      if (!user || !(await verifyPassword(password, user.password_hash as string))) {
        throw new ApiError(401, 'Incorrect username or password.');
      }
      const token = await createSession(pool, user.id as string);
      // Accounts created before recovery codes existed get one issued
      // on their next sign-in, shown once in the response.
      let recoveryCode: string | undefined;
      if (!user.recovery_code_hash) {
        const recovery = generateRecoveryCode();
        await pool.query('UPDATE users SET recovery_code_hash = $1 WHERE id = $2', [
          recovery.hash,
          user.id as string,
        ]);
        recoveryCode = recovery.code;
      }
      res.json({ token, username: user.username as string, recoveryCode });
    }),
  );

  router.post(
    '/auth/reset-password',
    wrap(async (req, res) => {
      if (!isRecord(req.body)) throw badRequest('Body must be a JSON object.');
      const username = asNonEmptyString(req.body.username, 'username');
      const recoveryCode = req.body.recoveryCode;
      if (typeof recoveryCode !== 'string' || recoveryCode.trim().length === 0) {
        throw badRequest('Recovery code is required.');
      }
      const newPassword = req.body.newPassword;
      if (typeof newPassword !== 'string' || newPassword.length < 8) {
        throw badRequest('Password must be at least 8 characters.');
      }
      const { rows } = await pool.query(
        'SELECT id, username, recovery_code_hash FROM users WHERE username = $1',
        [username],
      );
      const user = rows[0] as QueryResultRow | undefined;
      // Generic error: don't reveal whether the username exists.
      if (
        !user ||
        !user.recovery_code_hash ||
        !verifyRecoveryCode(recoveryCode, user.recovery_code_hash as string)
      ) {
        throw new ApiError(401, 'Incorrect username or recovery code.');
      }
      const passwordHash = await hashPassword(newPassword);
      const recovery = generateRecoveryCode();
      await pool.query(
        'UPDATE users SET password_hash = $1, recovery_code_hash = $2 WHERE id = $3',
        [passwordHash, recovery.hash, user.id as string],
      );
      // A reset signs out every existing session.
      await pool.query('DELETE FROM sessions WHERE user_id = $1', [user.id as string]);
      const token = await createSession(pool, user.id as string);
      res.json({
        token,
        username: user.username as string,
        recoveryCode: recovery.code,
      });
    }),
  );

  router.post(
    '/auth/signout',
    requireAuth,
    wrap(async (req, res) => {
      const token = requestToken(req);
      if (token) await deleteSession(pool, token);
      res.json({ ok: true });
    }),
  );

  router.get(
    '/auth/me',
    requireAuth,
    wrap(async (req, res) => {
      res.json({ username: req.user!.username });
    }),
  );

  router.get(
    '/admin/stats',
    requireAuth,
    wrap(async (req, res) => {
      if (req.user!.username.trim().toLowerCase() !== 'selloway') throw new ApiError(403, 'Admin only.');
      const { rows } = await pool.query(
        `SELECT (SELECT count(*) FROM users)::int AS users,
                (SELECT count(*) FROM trips)::int AS trips,
                (SELECT count(*) FROM months)::int AS months,
                (SELECT count(DISTINCT m.user_id) FROM trips t JOIN months m ON m.id = t.month_id)::int AS active_users`,
      );
      const names = await pool.query('SELECT username, created_at FROM users ORDER BY created_at');
      res.json({ ...rows[0], usernames: names.rows.map((r) => r.username) });
    }),
  );

  router.delete(
    '/admin/users/:username',
    requireAuth,
    wrap(async (req, res) => {
      if (req.user!.username.trim().toLowerCase() !== 'selloway') throw new ApiError(403, 'Admin only.');
      const target = String(req.params.username).trim().toLowerCase();
      if (target === 'selloway') throw new ApiError(400, 'Cannot remove yourself.');
      const { rowCount } = await pool.query('DELETE FROM users WHERE lower(username) = $1', [target]);
      if (!rowCount) throw new ApiError(404, 'No such user.');
      res.json({ removed: target });
    }),
  );

  // ------------------------------------------------------------ state
  router.get(
    '/state',
    requireAuth,
    wrap(async (req, res) => {
      const userId = req.user!.id;
      const profileRows = await pool.query(
        'SELECT seniority_step, anniversary_date, custom_rate, net_pct_mode, net_pct FROM profiles WHERE user_id = $1',
        [userId],
      );
      const monthRows = await pool.query(
        'SELECT id, bid_month, rate, net_pct FROM months WHERE user_id = $1 ORDER BY bid_month',
        [userId],
      );
      const months = [];
      for (const m of monthRows.rows) {
        const tripRows = await pool.query(
          `SELECT ${TRIP_COLUMNS} FROM trips t WHERE t.month_id = $1 ORDER BY t.trip_date, t.trip_number`,
          [m.id],
        );
        const creditRows = await pool.query(
          'SELECT id, month_id, label, tfp, kind FROM credits WHERE month_id = $1 ORDER BY created_at',
          [m.id],
        );
        months.push({
          id: m.id as string,
          bidMonth: m.bid_month as string,
          rate: Number(m.rate),
          netPct: Number(m.net_pct),
          trips: tripRows.rows.map(toTripRecord),
          credits: creditRows.rows.map(toCreditRecord),
        });
      }
      res.json({ profile: toProfileShape(profileRows.rows[0] ?? null), months });
    }),
  );

  // ------------------------------------------------------------ profile
  router.post(
    '/profile',
    requireAuth,
    wrap(async (req, res) => {
      if (!isRecord(req.body)) throw badRequest('Body must be a JSON object.');
      const seniorityStepRaw = pick(req.body, 'seniorityStep', 'seniority_step');
      const seniorityStep =
        seniorityStepRaw === undefined || seniorityStepRaw === null
          ? null
          : asInt(seniorityStepRaw, 'seniorityStep', 1);
      if (seniorityStep !== null && seniorityStep > 14) {
        throw badRequest('"seniorityStep" must be between 1 and 14.');
      }
      const anniversaryRaw = pick(req.body, 'anniversaryDate', 'anniversary_date');
      const anniversaryDate =
        anniversaryRaw === undefined || anniversaryRaw === null || anniversaryRaw === ''
          ? null
          : String(anniversaryRaw);
      if (anniversaryDate !== null && !/^(\d{4}-)?\d{2}-\d{2}$/.test(anniversaryDate)) {
        throw badRequest('"anniversaryDate" must be YYYY-MM-DD.');
      }
      const customRateRaw = pick(req.body, 'customRate', 'custom_rate');
      const customRate =
        customRateRaw === undefined || customRateRaw === null
          ? null
          : asNumber(customRateRaw, 'customRate');
      if (customRate !== null && customRate <= 0) {
        throw badRequest('"customRate" must be a positive number.');
      }
      const netPctModeRaw = pick(req.body, 'netPctMode', 'net_pct_mode');
      const netPctMode =
        netPctModeRaw === undefined || netPctModeRaw === null ? 'preset' : netPctModeRaw;
      if (netPctMode !== 'preset' && netPctMode !== 'custom') {
        throw badRequest('"netPctMode" must be "preset" or "custom".');
      }
      const netPctRaw = pick(req.body, 'netPct', 'net_pct');
      const netPct = netPctRaw === undefined || netPctRaw === null ? 60 : asNumber(netPctRaw, 'netPct');
      if (netPct < 0 || netPct > 100) throw badRequest('"netPct" must be between 0 and 100.');
      const { rows } = await pool.query(
        `INSERT INTO profiles (user_id, seniority_step, anniversary_date, custom_rate, net_pct_mode, net_pct, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6, now())
         ON CONFLICT (user_id) DO UPDATE
           SET seniority_step = EXCLUDED.seniority_step,
               anniversary_date = EXCLUDED.anniversary_date,
               custom_rate = EXCLUDED.custom_rate,
               net_pct_mode = EXCLUDED.net_pct_mode,
               net_pct = EXCLUDED.net_pct,
               updated_at = now()
         RETURNING seniority_step, anniversary_date, custom_rate, net_pct_mode, net_pct`,
        [req.user!.id, seniorityStep, anniversaryDate, customRate, netPctMode, netPct],
      );
      res.json(toProfileShape(rows[0]));
    }),
  );

  // ------------------------------------------------------------ months
  router.post(
    '/months',
    requireAuth,
    wrap(async (req, res) => {
      if (!isRecord(req.body)) throw badRequest('Body must be a JSON object.');
      const bidMonth = asBidMonth(pick(req.body, 'bidMonth', 'bid_month'), 'bidMonth');
      const rate = asNumber(pick(req.body, 'rate'), 'rate');
      if (rate <= 0) throw badRequest('"rate" must be a positive number.');
      const netPctRaw = pick(req.body, 'netPct', 'net_pct');
      const netPct = netPctRaw === undefined || netPctRaw === null ? 60 : asNumber(netPctRaw, 'netPct');
      if (netPct < 0 || netPct > 100) throw badRequest('"netPct" must be between 0 and 100.');
      const { rows } = await pool.query(
        `INSERT INTO months (user_id, bid_month, rate, net_pct, updated_at)
         VALUES ($1,$2,$3,$4, now())
         ON CONFLICT (user_id, bid_month) DO UPDATE
           SET rate = EXCLUDED.rate, net_pct = EXCLUDED.net_pct, updated_at = now()
         RETURNING id, bid_month, rate, net_pct`,
        [req.user!.id, bidMonth, rate, netPct],
      );
      const m = rows[0];
      res.json({
        id: m.id as string,
        bidMonth: m.bid_month as string,
        rate: Number(m.rate),
        netPct: Number(m.net_pct),
      });
    }),
  );

  router.get(
    '/months',
    requireAuth,
    wrap(async (req, res) => {
      const { rows } = await pool.query(
        `SELECT m.id, m.bid_month, m.rate, m.net_pct,
           COALESCE((SELECT COUNT(*) FROM trips t WHERE t.month_id = m.id), 0) AS trip_count,
           COALESCE((SELECT SUM(t.base_tfp + t.sits + t.boardings * 0.5)
                       FROM trips t WHERE t.month_id = m.id), 0)
             + COALESCE((SELECT SUM(c.tfp) FROM credits c WHERE c.month_id = m.id), 0) AS tfp_total,
           COALESCE((SELECT SUM(t.total_cents) FROM trips t WHERE t.month_id = m.id), 0)
             + COALESCE((SELECT SUM(c.tfp) FROM credits c WHERE c.month_id = m.id), 0)
               * m.rate * 100 AS gross_cents
           FROM months m WHERE m.user_id = $1 ORDER BY m.bid_month DESC`,
        [req.user!.id],
      );
      const summaries: MonthSummary[] = rows.map((m) => ({
        id: m.id as string,
        bidMonth: m.bid_month as string,
        rate: Number(m.rate),
        netPct: Number(m.net_pct),
        tripCount: Number(m.trip_count),
        tfpTotal: Math.round(Number(m.tfp_total) * 10) / 10,
        grossCents: Math.round(Number(m.gross_cents)),
      }));
      res.json(summaries);
    }),
  );

  router.delete(
    '/months/:id',
    requireAuth,
    wrap(async (req, res) => {
      const { rowCount } = await pool.query(
        'DELETE FROM months WHERE id = $1 AND user_id = $2',
        [param(req, 'id'), req.user!.id],
      );
      if (rowCount === 0) throw notFound('Month not found.');
      res.json({ ok: true });
    }),
  );

  // ------------------------------------------------------------ trips
  router.post(
    '/months/:id/trips',
    requireAuth,
    wrap(async (req, res) => {
      const month = await monthForUser(pool, req.user!.id, param(req, 'id'));
      if (!month) throw notFound('Month not found.');
      const input = parseTripBody(req.body);
      const record = await insertTrip(pool, month.id as string, Number(month.rate), input);
      res.status(201).json(record);
    }),
  );

  router.put(
    '/trips/:id',
    requireAuth,
    wrap(async (req, res) => {
      const input = parseTripBody(req.body);
      const userId = req.user!.id;
      const tripId = param(req, 'id');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const existingResult = await client.query(
          `SELECT ${TRIP_COLUMNS}, m.bid_month AS current_bid_month,
                  m.rate AS current_rate, m.net_pct AS current_net_pct
             FROM trips t
             JOIN months m ON m.id = t.month_id
            WHERE t.id = $1 AND m.user_id = $2
            FOR UPDATE OF t, m`,
          [tripId, userId],
        );
        const existing = existingResult.rows[0] as QueryResultRow | undefined;
        if (!existing) throw notFound('Trip not found.');

        const targetBidMonth = input.tripDate.slice(0, 7);
        let targetMonth: QueryResultRow;
        if (targetBidMonth === existing.current_bid_month) {
          targetMonth = {
            id: existing.month_id,
            bid_month: existing.current_bid_month,
            rate: existing.current_rate,
            net_pct: existing.current_net_pct,
          };
        } else {
          const found = await client.query(
            `SELECT id, bid_month, rate, net_pct FROM months
              WHERE user_id = $1 AND bid_month = $2
              FOR UPDATE`,
            [userId, targetBidMonth],
          );
          if (found.rows.length > 0) {
            targetMonth = found.rows[0];
          } else {
            const profileResult = await client.query(
              `SELECT seniority_step, anniversary_date, custom_rate, net_pct
                 FROM profiles WHERE user_id = $1`,
              [userId],
            );
            const profile = profileResult.rows[0] as QueryResultRow | undefined;
            let rate = Number(existing.current_rate);
            if (profile?.custom_rate !== null && profile?.custom_rate !== undefined) {
              rate = Number(profile.custom_rate);
            } else if (profile?.seniority_step !== null && profile?.seniority_step !== undefined) {
              try {
                const today = new Date().toISOString().slice(0, 10);
                const anniversary =
                  profile.anniversary_date === null || profile.anniversary_date === undefined
                    ? null
                    : String(profile.anniversary_date);
                rate = getStepRate(
                  stepForDate(Number(profile.seniority_step), anniversary, today, input.tripDate),
                  input.tripDate,
                );
              } catch {
                // Dates outside the current CBA scale keep the source month rate.
                rate = Number(existing.current_rate);
              }
            }
            const netPct =
              profile?.net_pct === null || profile?.net_pct === undefined
                ? Number(existing.current_net_pct)
                : Number(profile.net_pct);
            const inserted = await client.query(
              `INSERT INTO months (user_id, bid_month, rate, net_pct, updated_at)
               VALUES ($1,$2,$3,$4, now())
               ON CONFLICT (user_id, bid_month) DO NOTHING
               RETURNING id, bid_month, rate, net_pct`,
              [userId, targetBidMonth, rate, netPct],
            );
            if (inserted.rows.length > 0) {
              targetMonth = inserted.rows[0];
            } else {
              const raced = await client.query(
                `SELECT id, bid_month, rate, net_pct FROM months
                  WHERE user_id = $1 AND bid_month = $2`,
                [userId, targetBidMonth],
              );
              targetMonth = raced.rows[0];
            }
          }
        }

        const duplicate = await client.query(
          `SELECT id FROM trips
            WHERE month_id = $1 AND trip_number = $2 AND trip_date = $3 AND id <> $4
            LIMIT 1`,
          [targetMonth.id, input.tripNumber, input.tripDate, tripId],
        );
        if (duplicate.rows.length > 0) {
          throw new ApiError(
            409,
            `Trip ${input.tripNumber} on ${input.tripDate} is already saved in ${targetBidMonth}. Change the trip number or date, or edit that saved trip instead.`,
          );
        }

        const { totalCents, lines } = priceTrip(input, Number(targetMonth.rate));
        const existingDetails = (existing.details ?? null) as TripDetails | null;
        const details = detailsWithSegments(existingDetails, input.premiumSegments);
        const { rows } = await client.query(
          `UPDATE trips SET month_id = $2, trip_number = $3, trip_date = $4,
             base_tfp = $5, mpr_top_up_tfp = $6, sits = $7, boardings = $8,
             tafb_minutes = $9, premium_multiplier = $10, premium_base_tfp = $11,
             a_pay_tfp = $12, intl_tfp = $13, reserve_flown_tfp = $14,
             block_delay_minutes = $15, ground_delay_minutes = $16,
             stranded_minutes = $17, stranded_sit_reduction_tfp = $18,
             reassignment_actual_tfp = $19, reassignment_scheduled_tfp = $20,
             manually_edited = true,
             total_cents = $21, lines = $22::jsonb, details = $23::jsonb,
             updated_at = now()
           WHERE id = $1
           RETURNING ${TRIP_COLUMNS.replaceAll('t.', '')}`,
          [
            tripId,
            targetMonth.id,
            input.tripNumber,
            input.tripDate,
            input.baseTfp,
            input.mprTopUpTfp,
            input.sits,
            input.boardings,
            input.tafbMinutes,
            input.premiumMultiplier,
            input.premiumBaseTfp,
            input.aPayTfp,
            input.intlTfp,
            input.reserveFlownTfp,
            input.blockDelayMinutes,
            input.groundDelayMinutes,
            input.strandedMinutes,
            input.strandedSitReductionTfp,
            input.reassignment?.actualFlyingTfp ?? null,
            input.reassignment?.scheduledFlyingTfp ?? null,
            totalCents,
            JSON.stringify(lines),
            details ? JSON.stringify(details) : null,
          ],
        );
        await client.query('COMMIT');
        res.json(toTripRecord(rows[0]));
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }),
  );

  router.delete(
    '/trips/:id',
    requireAuth,
    wrap(async (req, res) => {
      const { rowCount } = await pool.query(
        `DELETE FROM trips t USING months m
          WHERE t.id = $1 AND t.month_id = m.id AND m.user_id = $2`,
        [param(req, 'id'), req.user!.id],
      );
      if (rowCount === 0) throw notFound('Trip not found.');
      res.json({ ok: true });
    }),
  );

  // ------------------------------------------------------------ credits
  const CREDIT_KINDS = new Set(['sick', 'vacation', 'pay_protected', 'training', 'other']);

  router.post(
    '/months/:id/credits',
    requireAuth,
    wrap(async (req, res) => {
      const month = await monthForUser(pool, req.user!.id, param(req, 'id'));
      if (!month) throw notFound('Month not found.');
      if (!isRecord(req.body)) throw badRequest('Body must be a JSON object.');
      const label = asNonEmptyString(req.body.label, 'label');
      const tfp = asNumber(pick(req.body, 'tfp'), 'tfp');
      if (tfp <= 0) throw badRequest('"tfp" must be a positive number.');
      const kindRaw = pick(req.body, 'kind');
      const kind = kindRaw === undefined || kindRaw === null ? 'other' : String(kindRaw);
      if (!CREDIT_KINDS.has(kind)) {
        throw badRequest('"kind" must be sick, vacation, pay_protected, training or other.');
      }
      const { rows } = await pool.query(
        `INSERT INTO credits (month_id, label, tfp, kind)
         VALUES ($1,$2,$3,$4) RETURNING id, month_id, label, tfp, kind`,
        [month.id, label, tfp, kind],
      );
      res.status(201).json(toCreditRecord(rows[0]));
    }),
  );

  router.delete(
    '/credits/:id',
    requireAuth,
    wrap(async (req, res) => {
      const { rowCount } = await pool.query(
        `DELETE FROM credits c USING months m
          WHERE c.id = $1 AND c.month_id = m.id AND m.user_id = $2`,
        [param(req, 'id'), req.user!.id],
      );
      if (rowCount === 0) throw notFound('Credit not found.');
      res.json({ ok: true });
    }),
  );

  // ------------------------------------------------------------ paystubs
  interface PaystubLineInput {
    description: string;
    rate: number | null;
    hours: number | null;
    amountCents: number;
  }

  function parsePaystubLines(value: unknown): PaystubLineInput[] {
    if (!Array.isArray(value)) throw badRequest('"lines" must be an array.');
    return value.map((line, i) => {
      if (!isRecord(line)) throw badRequest(`"lines[${i}]" must be an object.`);
      return {
        description: asNonEmptyString(line.description, `lines[${i}].description`),
        rate: asOptionalNumber(pick(line, 'rate'), `lines[${i}].rate`),
        hours: asOptionalNumber(pick(line, 'hours'), `lines[${i}].hours`),
        // Amounts may be negative: payroll adjustments, not errors.
        amountCents: (() => {
          const n = asNumber(pick(line, 'amountCents', 'amount_cents'), `lines[${i}].amountCents`);
          if (!Number.isInteger(n)) {
            throw badRequest(`"lines[${i}].amountCents" must be a whole number of cents.`);
          }
          return n;
        })(),
      };
    });
  }

  function toPaystubRecord(row: QueryResultRow) {
    return {
      id: row.id as string,
      tripMonth: row.trip_month as string,
      payMonth: (row.pay_month as string | null) ?? null,
      lines: (row.lines ?? []) as PaystubLineInput[],
      totalGrossCents:
        row.total_gross_cents === null ? null : Number(row.total_gross_cents),
      totalNetCents: row.total_net_cents === null ? null : Number(row.total_net_cents),
    };
  }

  router.post(
    '/paystubs',
    requireAuth,
    wrap(async (req, res) => {
      if (!isRecord(req.body)) throw badRequest('Body must be a JSON object.');
      const tripMonth = asBidMonth(pick(req.body, 'tripMonth', 'trip_month'), 'tripMonth');
      const payMonthRaw = pick(req.body, 'payMonth', 'pay_month');
      const payMonth =
        payMonthRaw === undefined || payMonthRaw === null
          ? null
          : asBidMonth(payMonthRaw, 'payMonth');
      const lines = parsePaystubLines(pick(req.body, 'lines') ?? []);
      const totalGrossCents = asOptionalInt(
        pick(req.body, 'totalGrossCents', 'total_gross_cents'),
        'totalGrossCents',
      );
      const totalNetCents = asOptionalInt(
        pick(req.body, 'totalNetCents', 'total_net_cents'),
        'totalNetCents',
      );
      // asOptionalInt returns 0 for missing — distinguish null from 0.
      const gross =
        pick(req.body, 'totalGrossCents', 'total_gross_cents') == null
          ? null
          : totalGrossCents;
      const net =
        pick(req.body, 'totalNetCents', 'total_net_cents') == null ? null : totalNetCents;
      const { rows } = await pool.query(
        `INSERT INTO paystubs (user_id, trip_month, pay_month, lines, total_gross_cents, total_net_cents)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (user_id, trip_month) DO UPDATE
           SET pay_month = EXCLUDED.pay_month, lines = EXCLUDED.lines,
               total_gross_cents = EXCLUDED.total_gross_cents,
               total_net_cents = EXCLUDED.total_net_cents
         RETURNING id, trip_month, pay_month, lines, total_gross_cents, total_net_cents`,
        [req.user!.id, tripMonth, payMonth, JSON.stringify(lines), gross, net],
      );
      res.json(toPaystubRecord(rows[0]));
    }),
  );

  router.get(
    '/paystubs',
    requireAuth,
    wrap(async (req, res) => {
      const { rows } = await pool.query(
        `SELECT id, trip_month, pay_month, lines, total_gross_cents, total_net_cents
           FROM paystubs WHERE user_id = $1 ORDER BY trip_month DESC`,
        [req.user!.id],
      );
      res.json(rows.map(toPaystubRecord));
    }),
  );

  router.delete(
    '/paystubs/:id',
    requireAuth,
    wrap(async (req, res) => {
      const { rowCount } = await pool.query(
        'DELETE FROM paystubs WHERE id = $1 AND user_id = $2',
        [param(req, 'id'), req.user!.id],
      );
      if (rowCount === 0) throw notFound('Paystub not found.');
      res.json({ ok: true });
    }),
  );

  // ------------------------------------------------------------ import
  router.post(
    '/import',
    requireAuth,
    wrap(async (req, res) => {
      if (!isRecord(req.body)) throw badRequest('Body must be a JSON object.');
      const state = pick(req.body, 'state');
      if (!isRecord(state)) throw badRequest('"state" must be the getstate export object.');
      const userId = req.user!.id;
      let importedMonths = 0;
      let importedTrips = 0;
      let importedCredits = 0;

      // Profile — tolerant field names (contract §5).
      const profileRaw = pick(state, 'profile');
      if (isRecord(profileRaw)) {
        const seniorityStepRaw = pick(profileRaw, 'seniorityStep', 'seniority_step');
        const customRateRaw = pick(profileRaw, 'customRate', 'custom_rate');
        const netPctModeRaw = pick(profileRaw, 'netPctMode', 'net_pct_mode');
        const netPctRaw = pick(profileRaw, 'netPct', 'net_pct');
        const existing = await pool.query(
          'SELECT seniority_step, anniversary_date, custom_rate, net_pct_mode, net_pct FROM profiles WHERE user_id = $1',
          [userId],
        );
        const current = toProfileShape(existing.rows[0] ?? null);
        const seniorityStep =
          seniorityStepRaw === undefined
            ? current.seniorityStep
            : seniorityStepRaw === null
              ? null
              : asInt(seniorityStepRaw, 'profile.seniorityStep', 1);
        if (seniorityStep !== null && seniorityStep > 14) {
          throw badRequest('"profile.seniorityStep" must be between 1 and 14.');
        }
        const customRate =
          customRateRaw === undefined
            ? current.customRate
            : customRateRaw === null
              ? null
              : asNumber(customRateRaw, 'profile.customRate');
        const netPctMode =
          netPctModeRaw === undefined
            ? current.netPctMode
            : (String(netPctModeRaw) as 'preset' | 'custom');
        if (netPctMode !== 'preset' && netPctMode !== 'custom') {
          throw badRequest('"profile.netPctMode" must be "preset" or "custom".');
        }
        const netPct =
          netPctRaw === undefined ? current.netPct : asNumber(netPctRaw, 'profile.netPct');
        await pool.query(
          `INSERT INTO profiles (user_id, seniority_step, custom_rate, net_pct_mode, net_pct, updated_at)
           VALUES ($1,$2,$3,$4,$5, now())
           ON CONFLICT (user_id) DO UPDATE
             SET seniority_step = EXCLUDED.seniority_step,
                 custom_rate = EXCLUDED.custom_rate,
                 net_pct_mode = EXCLUDED.net_pct_mode,
                 net_pct = EXCLUDED.net_pct,
                 updated_at = now()`,
          [userId, seniorityStep, customRate, netPctMode, netPct],
        );
      }

      // Months — an array, or an object keyed by bid month (contract §5).
      const monthsRaw = pick(state, 'months');
      const monthEntries: { key: string | null; value: unknown }[] = [];
      if (Array.isArray(monthsRaw)) {
        for (const m of monthsRaw) monthEntries.push({ key: null, value: m });
      } else if (isRecord(monthsRaw)) {
        for (const [key, value] of Object.entries(monthsRaw)) {
          monthEntries.push({ key, value });
        }
      } else if (monthsRaw !== undefined && monthsRaw !== null) {
        throw badRequest('"state.months" must be an array or an object keyed by bid month.');
      }

      for (const { key, value } of monthEntries) {
        if (!isRecord(value)) continue;
        const bidMonth = asBidMonth(
          pick(value, 'bidMonth', 'bid_month') ?? key,
          'month.bidMonth',
        );
        const rate = asNumber(pick(value, 'rate'), `month ${bidMonth} rate`);
        if (rate <= 0) throw badRequest(`Month ${bidMonth}: "rate" must be positive.`);
        const netPctRaw = pick(value, 'netPct', 'net_pct');
        const netPct =
          netPctRaw === undefined || netPctRaw === null ? 60 : asNumber(netPctRaw, 'netPct');
        const { rows: monthRows } = await pool.query(
          `INSERT INTO months (user_id, bid_month, rate, net_pct, updated_at)
           VALUES ($1,$2,$3,$4, now())
           ON CONFLICT (user_id, bid_month) DO UPDATE
             SET rate = EXCLUDED.rate, net_pct = EXCLUDED.net_pct, updated_at = now()
           RETURNING id, rate`,
          [userId, bidMonth, rate, netPct],
        );
        const monthId = monthRows[0].id as string;
        const monthRate = Number(monthRows[0].rate);
        importedMonths += 1;

        // Trips — upsert by trip number within the month. Re-priced
        // server-side so stored totals always match the pay engine.
        const tripsRaw = pick(value, 'trips');
        if (Array.isArray(tripsRaw)) {
          for (const tripRaw of tripsRaw) {
            if (!isRecord(tripRaw)) continue;
            const tripNumberRaw = pick(tripRaw, 'tripNumber', 'trip_number');
            const tripDateRaw = pick(tripRaw, 'tripDate', 'trip_date');
            const baseTfpRaw = pick(tripRaw, 'baseTfp', 'base_tfp');
            // A trip without its identifying pay fields cannot be priced;
            // skip it rather than aborting the whole import.
            if (
              typeof tripNumberRaw !== 'string' ||
              tripNumberRaw.trim() === '' ||
              typeof tripDateRaw !== 'string' ||
              (typeof baseTfpRaw !== 'number' && typeof baseTfpRaw !== 'string')
            ) {
              continue;
            }
            const input = parseTripBody(tripRaw);
            const { rows: existingTrips } = await pool.query(
              'SELECT id, details FROM trips WHERE month_id = $1 AND trip_number = $2',
              [monthId, input.tripNumber],
            );
            if (existingTrips.length > 0) {
              const { totalCents, lines } = priceTrip(input, monthRate);
              const existingDetails = (existingTrips[0].details ?? null) as TripDetails | null;
              const details = detailsWithSegments(
                input.details ?? existingDetails,
                input.premiumSegments,
              );
              await pool.query(
                `UPDATE trips SET trip_date = $2, base_tfp = $3, mpr_top_up_tfp = $4,
                   sits = $5, boardings = $6, tafb_minutes = $7,
                   premium_multiplier = $8, premium_base_tfp = $9, a_pay_tfp = $10,
                   intl_tfp = $11, reserve_flown_tfp = $12, block_delay_minutes = $13,
                   ground_delay_minutes = $14, stranded_minutes = $15,
                   stranded_sit_reduction_tfp = $16,
                   reassignment_actual_tfp = $17, reassignment_scheduled_tfp = $18,
                   manually_edited = false,
                   total_cents = $19, lines = $20::jsonb, details = $21::jsonb,
                   updated_at = now()
                 WHERE id = $1`,
                [
                  existingTrips[0].id,
                  input.tripDate,
                  input.baseTfp,
                  input.mprTopUpTfp,
                  input.sits,
                  input.boardings,
                  input.tafbMinutes,
                  input.premiumMultiplier,
                  input.premiumBaseTfp,
                  input.aPayTfp,
                  input.intlTfp,
                  input.reserveFlownTfp,
                  input.blockDelayMinutes,
                  input.groundDelayMinutes,
                  input.strandedMinutes,
                  input.strandedSitReductionTfp,
                  input.reassignment?.actualFlyingTfp ?? null,
                  input.reassignment?.scheduledFlyingTfp ?? null,
                  totalCents,
                  JSON.stringify(lines),
                  details ? JSON.stringify(details) : null,
                ],
              );
            } else {
              await insertTrip(pool, monthId, monthRate, input);
            }
            importedTrips += 1;
          }
        }

        // Credits — the export is the month's full credit list, so replace
        // the month's credits with the imported ones.
        const creditsRaw = pick(value, 'credits');
        if (Array.isArray(creditsRaw)) {
          await pool.query('DELETE FROM credits WHERE month_id = $1', [monthId]);
          for (const creditRaw of creditsRaw) {
            if (!isRecord(creditRaw)) continue;
            const label = pick(creditRaw, 'label');
            const tfp = pick(creditRaw, 'tfp');
            if (typeof label !== 'string' || label.trim() === '') continue;
            if (typeof tfp !== 'number' || !(tfp > 0)) continue;
            const kindRaw = pick(creditRaw, 'kind');
            const kind =
              typeof kindRaw === 'string' && CREDIT_KINDS.has(kindRaw) ? kindRaw : 'other';
            await pool.query(
              'INSERT INTO credits (month_id, label, tfp, kind) VALUES ($1,$2,$3,$4)',
              [monthId, label.trim(), tfp, kind],
            );
            importedCredits += 1;
          }
        }
      }

      res.json({ importedMonths, importedTrips, importedCredits });
    }),
  );

  return router;
}

/** Error handler: `{error}` JSON, proper status, no stacks or SQL. */
export function apiErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ApiError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: 'Request body is not valid JSON.' });
    return;
  }
  const code = (err as { code?: string }).code;
  if (code === '23505') {
    res.status(409).json({ error: 'That already exists.' });
    return;
  }
  if (code === '23503') {
    res.status(400).json({ error: 'Referenced record does not exist.' });
    return;
  }
  console.error('API error:', err);
  res.status(500).json({ error: 'Something went wrong.' });
}
