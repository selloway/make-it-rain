/**
 * Make It Rain API — integration tests (Phase 2).
 *
 * Hits the real Express app (supertest, no listening socket) against a
 * real PostgreSQL 16 database (make_it_rain_test). Tables are truncated
 * before every test and usernames are unique per test.
 *
 * Run: npm test --workspace=@make-it-rain/api
 *   with DATABASE_URL=postgres://postgres@localhost:5432/make_it_rain_test
 *   (defaults to that URL when unset — local dev only).
 */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { closePool, getPool } from '../db.js';
import { runMigrations } from '../migrate.js';

process.env.DATABASE_URL ??=
  'postgres://postgres:postgres@localhost:5432/make_it_rain_test';

const app = createApp();

function uniqueUsername(prefix: string): string {
  return `${prefix}_${randomUUID().slice(0, 8)}`;
}

async function signup(username: string, password = 'correct-horse-1'): Promise<string> {
  const res = await request(app)
    .post('/api/auth/signup')
    .send({ username, password });
  expect(res.status).toBe(201);
  expect(typeof res.body.token).toBe('string');
  return res.body.token as string;
}

const TRIP_30030 = {
  tripNumber: '30030',
  tripDate: '2026-11-02',
  baseTfp: 10.0,
  sits: 1,
  boardings: 3,
  tafbMinutes: 41 * 60 + 17,
};

const TRIP_011397 = {
  tripNumber: '011397',
  tripDate: '2026-11-23',
  baseTfp: 11.1,
  mprTopUpTfp: 2.2,
  sits: 0,
  boardings: 2,
  tafbMinutes: 30 * 60 + 24,
  premiumMultiplier: 2,
};

beforeAll(async () => {
  await runMigrations(process.env.DATABASE_URL!);
});

beforeEach(async () => {
  await getPool().query(
    'TRUNCATE users, sessions, months, trips, paystubs, subscriptions, profiles, credits CASCADE',
  );
});

afterAll(async () => {
  await closePool();
});

describe('health', () => {
  it('reports db ok against the test database', async () => {
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ service: 'make-it-rain-api', status: 'ok', db: 'ok' });
  });
});

describe('auth', () => {
  it('signup → signin → me round-trip, and signup creates a comped subscription', async () => {
    const username = uniqueUsername('sera');
    const token = await signup(username);
    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(200);
    expect(me.body).toEqual({ username });

    const signin = await request(app)
      .post('/api/auth/signin')
      .send({ username, password: 'correct-horse-1' });
    expect(signin.status).toBe(200);
    expect(signin.body.username).toBe(username);
    expect(typeof signin.body.token).toBe('string');

    const { rows } = await getPool().query(
      `SELECT s.status, s.discount_percent FROM subscriptions s
         JOIN users u ON u.id = s.user_id WHERE u.username = $1`,
      [username],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('comped');
    expect(rows[0].discount_percent).toBe(100);
  });

  it('duplicate username → 409 (case-insensitive)', async () => {
    const username = uniqueUsername('dup');
    await signup(username);
    const again = await request(app)
      .post('/api/auth/signup')
      .send({ username: username.toUpperCase(), password: 'correct-horse-1' });
    expect(again.status).toBe(409);
    expect(again.body.error).toMatch(/already taken/);
  });

  it('wrong password → 401 with a generic message', async () => {
    const username = uniqueUsername('wrongpw');
    await signup(username);
    const res = await request(app)
      .post('/api/auth/signin')
      .send({ username, password: 'not-the-password' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Incorrect username or password.');
  });

  it('unknown username → 401 with the same generic message', async () => {
    const res = await request(app)
      .post('/api/auth/signin')
      .send({ username: 'nobody-here', password: 'whatever-123' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Incorrect username or password.');
  });

  it('signout invalidates the token', async () => {
    const username = uniqueUsername('bye');
    const token = await signup(username);
    const out = await request(app)
      .post('/api/auth/signout')
      .set('Authorization', `Bearer ${token}`);
    expect(out.status).toBe(200);
    expect(out.body).toEqual({ ok: true });
    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);
    expect(me.status).toBe(401);
  });

  it('missing token → 401', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Sign in required.');
  });

  it('rejects a short username and a short password', async () => {
    const shortUser = await request(app)
      .post('/api/auth/signup')
      .send({ username: 'ab', password: 'correct-horse-1' });
    expect(shortUser.status).toBe(400);
    const shortPw = await request(app)
      .post('/api/auth/signup')
      .send({ username: uniqueUsername('ok'), password: 'short' });
    expect(shortPw.status).toBe(400);
  });
});

describe('data isolation', () => {
  it('user B cannot read user A’s months, trips, or state', async () => {
    const tokenA = await signup(uniqueUsername('alice'));
    const tokenB = await signup(uniqueUsername('bob'));
    const month = await request(app)
      .post('/api/months')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ bidMonth: '2026-11', rate: 43.78, netPct: 60 });
    expect(month.status).toBe(200);
    const monthId = month.body.id as string;

    const bList = await request(app)
      .get('/api/months')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(bList.status).toBe(200);
    expect(bList.body).toEqual([]);

    const bTrip = await request(app)
      .post(`/api/months/${monthId}/trips`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send(TRIP_30030);
    expect(bTrip.status).toBe(404);

    const bState = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(bState.status).toBe(200);
    expect(bState.body.months).toEqual([]);

    const bDelete = await request(app)
      .delete(`/api/months/${monthId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(bDelete.status).toBe(404);
  });
});

describe('months and trips', () => {
  it('month ensure + trip add prices Trip 30030 at $662.84 (66284 cents)', async () => {
    const token = await signup(uniqueUsername('trip'));
    const month = await request(app)
      .post('/api/months')
      .set('Authorization', `Bearer ${token}`)
      .send({ bidMonth: '2026-11', rate: 43.78, netPct: 60 });
    expect(month.status).toBe(200);
    const monthId = month.body.id as string;

    // Ensure-or-get: posting the same month again returns the same id.
    const again = await request(app)
      .post('/api/months')
      .set('Authorization', `Bearer ${token}`)
      .send({ bidMonth: '2026-11', rate: 43.78, netPct: 60 });
    expect(again.body.id).toBe(monthId);

    const trip = await request(app)
      .post(`/api/months/${monthId}/trips`)
      .set('Authorization', `Bearer ${token}`)
      .send(TRIP_30030);
    expect(trip.status).toBe(201);
    expect(trip.body.totalCents).toBe(66284);
    expect(trip.body.tripNumber).toBe('30030');
    expect(trip.body.monthId).toBe(monthId);
    expect(Array.isArray(trip.body.lines)).toBe(true);
    expect(trip.body.lines.length).toBeGreaterThan(0);

    // Month summary: TFP = base 10.0 + 1 sit + 3 × 0.5 boarding = 12.5.
    const list = await request(app)
      .get('/api/months')
      .set('Authorization', `Bearer ${token}`);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].tripCount).toBe(1);
    expect(list.body[0].tfpTotal).toBe(12.5);
    expect(list.body[0].grossCents).toBe(66284);
  });

  it('Trip 011397 prices at $1,004.50 with the 2x premium base', async () => {
    const token = await signup(uniqueUsername('prem'));
    const month = await request(app)
      .post('/api/months')
      .set('Authorization', `Bearer ${token}`)
      .send({ bidMonth: '2026-11', rate: 43.78 });
    const trip = await request(app)
      .post(`/api/months/${month.body.id}/trips`)
      .set('Authorization', `Bearer ${token}`)
      .send(TRIP_011397);
    expect(trip.status).toBe(201);
    expect(trip.body.totalCents).toBe(100450);
  });

  it('trip update re-prices and delete removes', async () => {
    const token = await signup(uniqueUsername('upd'));
    const month = await request(app)
      .post('/api/months')
      .set('Authorization', `Bearer ${token}`)
      .send({ bidMonth: '2026-11', rate: 43.78 });
    const trip = await request(app)
      .post(`/api/months/${month.body.id}/trips`)
      .set('Authorization', `Bearer ${token}`)
      .send(TRIP_30030);
    const tripId = trip.body.id as string;

    const updated = await request(app)
      .put(`/api/trips/${tripId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...TRIP_30030, boardings: 2 });
    expect(updated.status).toBe(200);
    // One fewer boarding = 0.5 TFP × $43.78 = $21.89 less.
    expect(updated.body.totalCents).toBe(66284 - 2189);

    const deleted = await request(app)
      .delete(`/api/trips/${tripId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ ok: true });
    const gone = await request(app)
      .put(`/api/trips/${tripId}`)
      .set('Authorization', `Bearer ${token}`)
      .send(TRIP_30030);
    expect(gone.status).toBe(404);
  });
});

describe('saved-trip editor', () => {
  async function setupTrip(prefix: string, trip: Record<string, unknown> = TRIP_30030) {
    const token = await signup(uniqueUsername(prefix));
    const month = await request(app)
      .post('/api/months')
      .set('Authorization', `Bearer ${token}`)
      .send({ bidMonth: '2026-11', rate: 43.78, netPct: 60 });
    expect(month.status).toBe(200);
    const saved = await request(app)
      .post(`/api/months/${month.body.id}/trips`)
      .set('Authorization', `Bearer ${token}`)
      .send(trip);
    expect(saved.status).toBe(201);
    return { token, monthId: month.body.id as string, trip: saved.body };
  }

  it('manual edit sets Edited, preserves legs, and edits then clears premium segments', async () => {
    const details = {
      legs: [
        { flight: '123', from: 'SEA', to: 'ANC', depart: '08:00', arrive: '11:30', pos: 'FA' },
      ],
      layovers: ['ANC'],
      dutyMinutes: 600,
      tripDays: 2,
      premiumSegments: [
        { multiplier: 2, baseTfp: 2 },
        { multiplier: 3, baseTfp: 1 },
      ],
    };
    const { token, trip } = await setupTrip('editseg', { ...TRIP_30030, details });
    // Segments price instead of a single premium: 2x on 2 + 3x on 1
    // adds (2 + 2) × $43.78 = $175.12 to the $662.84 base trip.
    expect(trip.totalCents).toBe(83796);
    expect(trip.manuallyEdited).toBe(false);
    expect(trip.details.legs).toEqual(details.legs);

    const edited = await request(app)
      .put(`/api/trips/${trip.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...TRIP_30030,
        premiumSegments: [{ multiplier: 2.5, baseTfp: 4 }],
      });
    expect(edited.status).toBe(200);
    expect(edited.body.manuallyEdited).toBe(true);
    // 2.5x on 4 adds 1.5 × 4 × $43.78 = $262.68.
    expect(edited.body.totalCents).toBe(92552);
    expect(edited.body.details.legs).toEqual(details.legs);
    expect(edited.body.details.premiumSegments).toEqual([{ multiplier: 2.5, baseTfp: 4 }]);

    const cleared = await request(app)
      .put(`/api/trips/${trip.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...TRIP_30030, premiumSegments: [] });
    expect(cleared.status).toBe(200);
    expect(cleared.body.manuallyEdited).toBe(true);
    expect(cleared.body.totalCents).toBe(66284);
    expect(cleared.body.details.legs).toEqual(details.legs);
    expect(cleared.body.details.premiumSegments).toBeUndefined();

    const state = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${token}`);
    expect(state.body.months[0].trips[0].manuallyEdited).toBe(true);
    expect(state.body.months[0].trips[0].details.legs).toEqual(details.legs);
  });

  it('reassignment prices and persists on add, edit, and clear; plain 1.5x is not inferred', async () => {
    const plain = await setupTrip('plain15', { ...TRIP_30030, premiumMultiplier: 1.5 });
    expect(plain.trip.reassignment).toBeNull();

    const { token, trip } = await setupTrip('reassign', {
      ...TRIP_30030,
      reassignment: { actualFlyingTfp: 8, scheduledFlyingTfp: 10 },
    });
    // Greater flying is 10; reassignment adds 0.5 × 10 × $43.78 = $218.90.
    expect(trip.totalCents).toBe(88174);
    expect(trip.reassignment).toEqual({ actualFlyingTfp: 8, scheduledFlyingTfp: 10 });
    expect(trip.manuallyEdited).toBe(false);

    const edited = await request(app)
      .put(`/api/trips/${trip.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...TRIP_30030,
        reassignment: { actualFlyingTfp: 12, scheduledFlyingTfp: 10 },
      });
    expect(edited.status).toBe(200);
    expect(edited.body.manuallyEdited).toBe(true);
    expect(edited.body.reassignment).toEqual({ actualFlyingTfp: 12, scheduledFlyingTfp: 10 });
    // 0.5 × 12 × $43.78 = $262.68 over the base trip.
    expect(edited.body.totalCents).toBe(92552);

    const cleared = await request(app)
      .put(`/api/trips/${trip.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...TRIP_30030, reassignment: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.reassignment).toBeNull();
    expect(cleared.body.totalCents).toBe(66284);
  });

  it('date edit moves months at the target rate and rejects a duplicate', async () => {
    const { token, monthId, trip } = await setupTrip('move');
    const december = await request(app)
      .post('/api/months')
      .set('Authorization', `Bearer ${token}`)
      .send({ bidMonth: '2026-12', rate: 50, netPct: 70 });
    expect(december.status).toBe(200);

    const moved = await request(app)
      .put(`/api/trips/${trip.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...TRIP_30030, tripDate: '2026-12-02' });
    expect(moved.status).toBe(200);
    expect(moved.body.monthId).toBe(december.body.id);
    expect(moved.body.manuallyEdited).toBe(true);
    // At $50/TFP: base $500 + sit $50 + boarding $75 + per diem $115.59.
    expect(moved.body.totalCents).toBe(74059);

    const duplicateSource = await request(app)
      .post(`/api/months/${monthId}/trips`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...TRIP_30030, tripNumber: '30031' });
    expect(duplicateSource.status).toBe(201);
    const duplicate = await request(app)
      .put(`/api/trips/${duplicateSource.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...TRIP_30030, tripNumber: '30030', tripDate: '2026-12-02' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error).toMatch(/already saved in 2026-12/);

    const state = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${token}`);
    const november = state.body.months.find((m: { bidMonth: string }) => m.bidMonth === '2026-11');
    const decemberState = state.body.months.find(
      (m: { bidMonth: string }) => m.bidMonth === '2026-12',
    );
    expect(november.trips.map((t: { tripNumber: string }) => t.tripNumber)).toEqual(['30031']);
    expect(decemberState.trips.map((t: { tripNumber: string }) => t.tripNumber)).toEqual(['30030']);
  });

  it('date edit creates a missing target month from the profile rate and net', async () => {
    const { token, trip } = await setupTrip('movecreate');
    const profile = await request(app)
      .post('/api/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ seniorityStep: null, customRate: 50, netPctMode: 'custom', netPct: 70 });
    expect(profile.status).toBe(200);

    const moved = await request(app)
      .put(`/api/trips/${trip.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...TRIP_30030, tripDate: '2027-01-02' });
    expect(moved.status).toBe(200);
    expect(moved.body.totalCents).toBe(74059);

    const state = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${token}`);
    const january = state.body.months.find((m: { bidMonth: string }) => m.bidMonth === '2027-01');
    expect(january.rate).toBe(50);
    expect(january.netPct).toBe(70);
    expect(january.trips).toHaveLength(1);
  });

  it('screenshot re-upload resets Edited and clears stored reassignment', async () => {
    const { token, monthId, trip } = await setupTrip('reupload');
    const edited = await request(app)
      .put(`/api/trips/${trip.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        ...TRIP_30030,
        boardings: 2,
        reassignment: { actualFlyingTfp: 10, scheduledFlyingTfp: 9 },
      });
    expect(edited.body.manuallyEdited).toBe(true);
    expect(edited.body.reassignment).not.toBeNull();

    const reuploaded = await request(app)
      .post(`/api/months/${monthId}/trips`)
      .set('Authorization', `Bearer ${token}`)
      .send(TRIP_30030);
    expect(reuploaded.status).toBe(201);
    expect(reuploaded.body.updated).toBe(true);
    expect(reuploaded.body.id).toBe(trip.id);
    expect(reuploaded.body.manuallyEdited).toBe(false);
    expect(reuploaded.body.reassignment).toBeNull();
    expect(reuploaded.body.totalCents).toBe(66284);
  });

  it('import resets Edited while persisting imported reassignment', async () => {
    const { token, trip } = await setupTrip('importedit');
    const edited = await request(app)
      .put(`/api/trips/${trip.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ ...TRIP_30030, boardings: 2 });
    expect(edited.body.manuallyEdited).toBe(true);

    const imported = await request(app)
      .post('/api/import')
      .set('Authorization', `Bearer ${token}`)
      .send({
        state: {
          months: [
            {
              bidMonth: '2026-11',
              rate: 43.78,
              netPct: 60,
              trips: [
                {
                  ...TRIP_30030,
                  reassignment: { actualFlyingTfp: 8, scheduledFlyingTfp: 10 },
                },
              ],
              credits: [],
            },
          ],
        },
      });
    expect(imported.status).toBe(200);

    const state = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${token}`);
    const saved = state.body.months[0].trips[0];
    expect(saved.manuallyEdited).toBe(false);
    expect(saved.reassignment).toEqual({ actualFlyingTfp: 8, scheduledFlyingTfp: 10 });
    expect(saved.totalCents).toBe(88174);
  });

  it('rejects invalid manual-edit figures', async () => {
    const { token, trip } = await setupTrip('editvalid');
    for (const body of [
      { ...TRIP_30030, tripDate: '2026-02-30' },
      { ...TRIP_30030, baseTfp: 5, mprTopUpTfp: 6 },
      { ...TRIP_30030, aPayTfp: -1 },
      { ...TRIP_30030, premiumMultiplier: 2, premiumBaseTfp: -1 },
      { ...TRIP_30030, premiumSegments: [{ multiplier: 2, baseTfp: -1 }] },
      { ...TRIP_30030, reassignment: { actualFlyingTfp: -1, scheduledFlyingTfp: 10 } },
      { ...TRIP_30030, strandedMinutes: -5 },
      { ...TRIP_30030, baseTfp: 100000 },
      { ...TRIP_30030, strandedSitReductionTfp: 1000 },
      {
        ...TRIP_30030,
        premiumSegments: Array.from({ length: 11 }, () => ({ multiplier: 2, baseTfp: 1 })),
      },
    ]) {
      const res = await request(app)
        .put(`/api/trips/${trip.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send(body);
      expect(res.status).toBe(400);
    }
  });
});

describe('credits', () => {
  it('credit add prices at the month rate and counts toward TFP and gross', async () => {
    const token = await signup(uniqueUsername('cred'));
    const month = await request(app)
      .post('/api/months')
      .set('Authorization', `Bearer ${token}`)
      .send({ bidMonth: '2026-11', rate: 43.78 });
    const monthId = month.body.id as string;
    await request(app)
      .post(`/api/months/${monthId}/trips`)
      .set('Authorization', `Bearer ${token}`)
      .send(TRIP_30030);

    const credit = await request(app)
      .post(`/api/months/${monthId}/credits`)
      .set('Authorization', `Bearer ${token}`)
      .send({ label: 'Sick', tfp: 5.0, kind: 'sick' });
    expect(credit.status).toBe(201);
    expect(credit.body.label).toBe('Sick');
    expect(credit.body.kind).toBe('sick');
    expect(credit.body.tfp).toBe(5);

    // 5.0 TFP × $43.78 = $218.90 → gross 66284 + 21890 = 88174; TFP 17.5.
    const list = await request(app)
      .get('/api/months')
      .set('Authorization', `Bearer ${token}`);
    expect(list.body[0].tfpTotal).toBe(17.5);
    expect(list.body[0].grossCents).toBe(88174);

    const removed = await request(app)
      .delete(`/api/credits/${credit.body.id}`)
      .set('Authorization', `Bearer ${token}`);
    expect(removed.status).toBe(200);
  });
});

describe('profile and state', () => {
  it('profile upsert round-trips through /api/state', async () => {
    const token = await signup(uniqueUsername('prof'));
    const saved = await request(app)
      .post('/api/profile')
      .set('Authorization', `Bearer ${token}`)
      .send({ seniorityStep: 5, customRate: null, netPctMode: 'custom', netPct: 70 });
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({
      seniorityStep: 5,
      customRate: null,
      netPctMode: 'custom',
      netPct: 70,
    });
    const state = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${token}`);
    expect(state.body.profile).toEqual(saved.body);
    expect(state.body.months).toEqual([]);
  });
});

describe('paystubs', () => {
  it('upsert by trip month, list, delete', async () => {
    const token = await signup(uniqueUsername('stub'));
    const stub = {
      tripMonth: '2026-10',
      payMonth: '2026-11',
      lines: [
        { description: 'Trip Pay', rate: 43.78, hours: null, amountCents: 500000 },
        { description: 'Per Diem', rate: 2.8, hours: 40, amountCents: 11200 },
      ],
      totalGrossCents: 673320,
      totalNetCents: 384168,
    };
    const first = await request(app)
      .post('/api/paystubs')
      .set('Authorization', `Bearer ${token}`)
      .send(stub);
    expect(first.status).toBe(200);
    expect(first.body.tripMonth).toBe('2026-10');
    expect(first.body.totalGrossCents).toBe(673320);
    const stubId = first.body.id as string;

    // Same trip month again → same row, updated.
    const second = await request(app)
      .post('/api/paystubs')
      .set('Authorization', `Bearer ${token}`)
      .send({ ...stub, totalGrossCents: 673400 });
    expect(second.body.id).toBe(stubId);
    expect(second.body.totalGrossCents).toBe(673400);

    const list = await request(app)
      .get('/api/paystubs')
      .set('Authorization', `Bearer ${token}`);
    expect(list.body).toHaveLength(1);

    const removed = await request(app)
      .delete(`/api/paystubs/${stubId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(removed.status).toBe(200);
    const empty = await request(app)
      .get('/api/paystubs')
      .set('Authorization', `Bearer ${token}`);
    expect(empty.body).toEqual([]);
  });
});

describe('import', () => {
  it('imports a getstate-shaped export (snake_case, months keyed by bid month)', async () => {
    const token = await signup(uniqueUsername('imp'));
    // Sample export built from the spec's Trip 30030 (Nov 2026) and
    // Trip 40033 (Dec 2026, $620.05), with snake_case field names.
    const getstate = {
      state: {
        profile: {
          seniority_step: 5,
          custom_rate: null,
          net_pct_mode: 'preset',
          net_pct: 60,
        },
        months: {
          '2026-11': {
            bid_month: '2026-11',
            rate: 43.78,
            net_pct: 60,
            trips: [
              {
                trip_number: '30030',
                trip_date: '2026-11-02',
                base_tfp: 10.0,
                sits: 1,
                boardings: 3,
                tafb_minutes: 41 * 60 + 17,
              },
            ],
            credits: [{ label: 'Sick', tfp: 5.0, kind: 'sick' }],
          },
          '2026-12': {
            bid_month: '2026-12',
            rate: 43.78,
            net_pct: 60,
            trips: [
              {
                trip_number: '40033',
                trip_date: '2026-12-16',
                base_tfp: 10.0,
                sits: 1,
                boardings: 3,
                tafb_minutes: 26 * 60,
              },
            ],
            credits: [],
          },
        },
      },
    };
    const res = await request(app)
      .post('/api/import')
      .set('Authorization', `Bearer ${token}`)
      .send(getstate);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ importedMonths: 2, importedTrips: 2, importedCredits: 1 });

    const state = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${token}`);
    expect(state.body.profile.seniorityStep).toBe(5);
    expect(state.body.months).toHaveLength(2);
    const nov = state.body.months.find((m: { bidMonth: string }) => m.bidMonth === '2026-11');
    const dec = state.body.months.find((m: { bidMonth: string }) => m.bidMonth === '2026-12');
    expect(nov.trips).toHaveLength(1);
    expect(nov.trips[0].totalCents).toBe(66284);
    expect(nov.credits).toHaveLength(1);
    expect(nov.credits[0].label).toBe('Sick');
    expect(dec.trips).toHaveLength(1);
    expect(dec.trips[0].totalCents).toBe(62005);

    // Re-import is idempotent: same counts, no duplicate trips.
    const again = await request(app)
      .post('/api/import')
      .set('Authorization', `Bearer ${token}`)
      .send(getstate);
    expect(again.body).toEqual({ importedMonths: 2, importedTrips: 2, importedCredits: 1 });
    const state2 = await request(app)
      .get('/api/state')
      .set('Authorization', `Bearer ${token}`);
    expect(state2.body.months[0].trips).toHaveLength(1);
    expect(state2.body.months[1].trips).toHaveLength(1);
  });
});
