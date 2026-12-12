/**
 * Make It Rain — API client for the standalone web app.
 *
 * Talks to the Express API (contract §2 in PHASE2-CONTRACT.md).
 * In dev, Vite proxies /api to localhost:3001. In production the static
 * site is a separate Render service, so the build-time VITE_API_URL
 * points at the API service (see docs/DEPLOY.md).
 * Session token lives in localStorage only.
 */

const API_BASE: string =
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (import.meta as any).env?.VITE_API_URL ?? '/api';

const TOKEN_KEY = 'mir_token';

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable — session just won't persist */
  }
}

export interface PayLine {
  label: string;
  tfp: number;
  amount: number;
}

export interface TripRecord {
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
  details?: TripDetails | null;
  /** True when the save updated an existing copy of the same trip. */
  updated?: boolean;
}

export interface CreditRecord {
  id: string;
  label: string;
  tfp: number;
  kind: string;
}

export interface MonthState {
  id: string;
  bidMonth: string;
  rate: number;
  netPct: number;
  trips: TripRecord[];
  credits: CreditRecord[];
}

export interface Profile {
  seniorityStep: number | null;
  anniversaryDate: string | null;
  customRate: number | null;
  netPctMode: 'preset' | 'custom';
  netPct: number;
}

export interface StateResponse {
  profile: Profile;
  months: MonthState[];
}

export interface MonthSummary {
  id: string;
  bidMonth: string;
  rate: number;
  netPct: number;
  tripCount: number;
  tfpTotal: number;
  grossCents: number;
}

export interface PaystubLine {
  description: string;
  rate: number | null;
  hours: number | null;
  amountCents: number;
}

export interface PaystubRecord {
  id: string;
  tripMonth: string;
  payMonth: string | null;
  lines: PaystubLine[];
  totalGrossCents: number | null;
  totalNetCents: number | null;
}

export interface TripDetails {
  legs: { flight: string; from: string; to: string; depart: string; arrive: string; pos: string }[];
  layovers: string[];
  dutyMinutes: number | null;
  tripDays: number | null;
  /** Per-duty-period premium segments (§8.F), when the parser derived them. */
  premiumSegments?: { multiplier: number; baseTfp?: number }[];
}

export function detailsFromParsed(p: {
  legs: { flight: string; from: string; to: string; depart: string; arrive: string; pos: string }[];
  layovers: string[];
  dutyMinutes: number | null;
  tripDays: number | null;
  premiumSegments?: { multiplier: number; baseTfp?: number }[];
}): TripDetails {
  return {
    legs: p.legs.map((l) => ({
      flight: l.flight, from: l.from, to: l.to, depart: l.depart, arrive: l.arrive, pos: l.pos,
    })),
    layovers: p.layovers,
    dutyMinutes: p.dutyMinutes,
    tripDays: p.tripDays,
    premiumSegments: p.premiumSegments?.length ? p.premiumSegments : undefined,
  };
}

export interface TripInput {
  tripNumber: string;
  tripDate: string;
  baseTfp: number;
  mprTopUpTfp?: number;
  sits: number;
  boardings: number;
  tafbMinutes: number;
  premiumMultiplier?: number;
  premiumBaseTfp?: number | null;
  premiumSegments?: { multiplier: number; baseTfp?: number }[];
  aPayTfp?: number;
  intlTfp?: number;
  reserveFlownTfp?: number;
  blockDelayMinutes?: number;
  groundDelayMinutes?: number;
  strandedMinutes?: number;
  strandedSitReductionTfp?: number;
  reassignment?: { actualFlyingTfp: number; scheduledFlyingTfp: number } | null;
  details?: TripDetails | null;
}

class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(
  path: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.auth !== false) {
    const token = getToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
  }
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    // One retry — deploys briefly drop connections.
    await new Promise((r) => setTimeout(r, 2500));
    try {
      res = await fetch(`${API_BASE}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      });
    } catch {
      throw new Error("Couldn't reach the server. Check your connection and try again.");
    }
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, (data as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return data as T;
}

export interface AuthResult {
  token: string;
  username: string;
  /** Present when a recovery code was just issued; shown once. */
  recoveryCode?: string;
}

export interface AdminStats { users: number; trips: number; months: number; active_users: number; usernames?: string[] }
export const api = {
  adminStats(): Promise<AdminStats> { return request<AdminStats>('/admin/stats'); },
  removeUser(username: string): Promise<{ removed: string }> {
    return request<{ removed: string }>(`/admin/users/${encodeURIComponent(username)}`, { method: 'DELETE' });
  },
  async signup(username: string, password: string): Promise<AuthResult> {
    const out = await request<AuthResult>('/auth/signup', {
      method: 'POST',
      body: { username, password },
      auth: false,
    });
    setToken(out.token);
    return out;
  },
  async signin(username: string, password: string): Promise<AuthResult> {
    const out = await request<AuthResult>('/auth/signin', {
      method: 'POST',
      body: { username, password },
      auth: false,
    });
    setToken(out.token);
    return out;
  },
  async resetPassword(
    username: string,
    recoveryCode: string,
    newPassword: string,
  ): Promise<AuthResult> {
    const out = await request<AuthResult>('/auth/reset-password', {
      method: 'POST',
      body: { username, recoveryCode, newPassword },
      auth: false,
    });
    setToken(out.token);
    return out;
  },
  async signout(): Promise<void> {
    try {
      await request('/auth/signout', { method: 'POST' });
    } catch {
      /* ignore — token is being discarded either way */
    }
    setToken(null);
  },
  me(): Promise<{ username: string }> {
    return request('/auth/me');
  },
  getState(): Promise<StateResponse> {
    return request('/state');
  },
  getMonths(): Promise<MonthSummary[]> {
    return request('/months');
  },
  saveProfile(profile: Profile): Promise<{ ok: boolean }> {
    return request('/profile', { method: 'POST', body: profile });
  },
  ensureMonth(bidMonth: string, rate: number, netPct: number): Promise<{ id: string; bidMonth: string; rate: number; netPct: number }> {
    return request('/months', { method: 'POST', body: { bidMonth, rate, netPct } });
  },
  deleteMonth(id: string): Promise<{ ok: boolean }> {
    return request(`/months/${id}`, { method: 'DELETE' });
  },
  addTrip(monthId: string, trip: TripInput): Promise<TripRecord> {
    return request(`/months/${monthId}/trips`, { method: 'POST', body: trip });
  },
  updateTrip(id: string, trip: TripInput): Promise<TripRecord> {
    return request(`/trips/${id}`, { method: 'PUT', body: trip });
  },
  deleteTrip(id: string): Promise<{ ok: boolean }> {
    return request(`/trips/${id}`, { method: 'DELETE' });
  },
  addCredit(monthId: string, credit: { label: string; tfp: number; kind: string }): Promise<CreditRecord> {
    return request(`/months/${monthId}/credits`, { method: 'POST', body: credit });
  },
  deleteCredit(id: string): Promise<{ ok: boolean }> {
    return request(`/credits/${id}`, { method: 'DELETE' });
  },
  savePaystub(stub: {
    tripMonth: string;
    payMonth: string | null;
    lines: PaystubLine[];
    totalGrossCents: number | null;
    totalNetCents: number | null;
  }): Promise<PaystubRecord> {
    return request('/paystubs', { method: 'POST', body: stub });
  },
  getPaystubs(): Promise<PaystubRecord[]> {
    return request('/paystubs');
  },
  deletePaystub(id: string): Promise<{ ok: boolean }> {
    return request(`/paystubs/${id}`, { method: 'DELETE' });
  },
  importState(state: unknown): Promise<{ importedMonths: number; importedTrips: number; importedCredits: number }> {
    return request('/import', { method: 'POST', body: { state } });
  },
};

export { ApiError };

/** Format integer cents as dollars, e.g. 66284 → "$662.84". */
export function fmtCents(cents: number): string {
  const sign = cents < 0 ? '−' : '';
  const abs = Math.abs(cents);
  return `${sign}$${(abs / 100).toFixed(2)}`;
}

/** Format dollars as "$662.84". */
export function fmtDollars(amount: number): string {
  return fmtCents(Math.round(amount * 100));
}

/** "2026-11" for a Date. */
export function bidMonthOf(d: Date): string {
  const m = d.getMonth() + 1;
  return `${d.getFullYear()}-${m < 10 ? '0' : ''}${m}`;
}

/** Previous bid month, e.g. "2026-10" → "2026-09". */
export function prevBidMonth(bidMonth: string): string {
  const [y, m] = bidMonth.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return bidMonthOf(d);
}

/** "Nov 2026" for "2026-11". */
export function bidMonthLabel(bidMonth: string): string {
  const [y, m] = bidMonth.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

/** Minutes → "41:17". */
export function fmtMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return `${h}:${m < 10 ? '0' : ''}${m}`;
}

/** '2026-12-19' → '12/19' */
export function fmtDate(iso: string): string {
  const m = iso.match(/^\d{4}-(\d{2})-(\d{2})$/);
  return m ? `${m[1]}/${m[2]}` : iso;
}
