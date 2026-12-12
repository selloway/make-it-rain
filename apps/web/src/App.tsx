/**
 * Make It Rain — app shell.
 *
 * Sign-in gate, tab navigation, and the shared state (profile + saved
 * months) every tab reads from. The Contract tab follows the trip in the
 * calculator, or the most recent saved trip that month.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Auth from './components/Auth';
import Compare from './components/Compare';
import Contract from './components/Contract';
import CurrentMonth from './components/CurrentMonth';
import Dashboard from './components/Dashboard';
import History from './components/History';
import PaystubTab from './components/PaystubTab';
import SavedTripEditor from './components/SavedTripEditor';
import {
  api,
  bidMonthLabel,
  bidMonthOf,
  getToken,
  type AdminStats,
  type MonthState,
  type Profile,
  type TripInput,
  type TripRecord,
} from './api';

type Tab = 'dashboard' | 'current' | 'compare' | 'history' | 'paystub';

const DEFAULT_PROFILE: Profile = {
  seniorityStep: null,
  anniversaryDate: null,
  customRate: null,
  netPctMode: 'preset',
  netPct: 60,
};

export default function App() {
  const [username, setUsername] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [profile, setProfile] = useState<Profile>(DEFAULT_PROFILE);
  const [months, setMonths] = useState<MonthState[]>([]);
  const [bidMonth, setBidMonth] = useState(bidMonthOf(new Date()));
  const [tab, setTab] = useState<Tab>('dashboard');
  const [contractTrip, setContractTrip] = useState<TripInput | null>(null);
  const [historyFocus, setHistoryFocus] = useState<string | null>(null);
  const [contractRate, setContractRate] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [adminStats, setAdminStats] = useState<AdminStats | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ trip: TripRecord; month: MonthState } | null>(null);
  const [editorNote, setEditorNote] = useState<string | null>(null);
  const contractKeyRef = useRef('');

  useEffect(() => {
    if (!username) return;
    let tries = 0;
    const load = () => {
      api.adminStats().then(setAdminStats).catch((e) => {
        tries += 1;
        if (tries < 3) setTimeout(load, 2000);
        else setAdminError(e instanceof Error ? e.message : 'stats failed');
      });
    };
    load();
  }, [username]);

  const refresh = useCallback(async () => {
    const state = await api.getState();
    setProfile(state.profile);
    setMonths(state.months);
  }, []);

  useEffect(() => {
    (async () => {
      if (!getToken()) {
        setChecking(false);
        return;
      }
      try {
        const me = await api.me();
        setUsername(me.username);
        await refresh();
      } catch {
        setUsername(null);
      } finally {
        setChecking(false);
      }
    })();
  }, [refresh]);

  // Guarded: CurrentMonth reports its trip on every render; only store
  // it when it actually changed, or the two components ping-pong.
  const handleTripLoaded = useCallback((trip: TripInput | null, rate: number) => {
    const key = JSON.stringify([trip, rate]);
    if (key !== contractKeyRef.current) {
      contractKeyRef.current = key;
      setContractTrip(trip);
      setContractRate(rate);
    }
  }, []);

  async function handleSignedIn(name: string) {
    setUsername(name);
    setLoadError(null);
    try {
      await refresh();
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load your saved months.');
    }
  }

  async function handleSignOut() {
    await api.signout();
    setUsername(null);
    setMonths([]);
    setProfile(DEFAULT_PROFILE);
    setEditing(null);
    setEditorNote(null);
    setTab('dashboard');
  }

  function handleEditTrip(trip: TripRecord, month: MonthState) {
    setEditorNote(null);
    setEditing({ trip, month });
  }

  async function handleEditorSaved(saved: TripRecord) {
    const targetBidMonth = saved.tripDate.slice(0, 7);
    await refresh();
    setBidMonth(targetBidMonth);
    setHistoryFocus(targetBidMonth);
    setEditing(null);
    setEditorNote(
      `Trip ${saved.tripNumber} updated in ${bidMonthLabel(targetBidMonth)}.`,
    );
  }

  if (checking) {
    return (
      <div className="app">
        <p className="muted center" style={{ marginTop: 80 }}>
          Loading…
        </p>
      </div>
    );
  }

  if (!username) {
    return (
      <div className="app">
        <Auth onSignedIn={(name) => void handleSignedIn(name)} />
      </div>
    );
  }

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <img src="/logo.webp?v=3" alt="Make It Rain logo" className="logo-mark" />
          <div>
            <h1 className="app-title">
              Make It Rain
            </h1>
            <p className="app-sub">Alaska FA pay, screenshot to paycheck.</p>
          </div>
        </div>
        <span className="account">
          {username}
          <button type="button" onClick={() => void handleSignOut()}>
            Sign out
          </button>
          {adminStats ? (
            <span className="small muted">
              {adminStats.users} users · {adminStats.trips} trips
              {(adminStats.usernames ?? []).filter((u) => u.toLowerCase() !== 'selloway').length > 0 ? (
                <details className="admin-manage">
                  <summary>Manage users</summary>
                  {(adminStats.usernames ?? []).filter((u) => u.toLowerCase() !== 'selloway').map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => {
                        if (window.confirm(`Remove ${u} and all their trips?`)) {
                          void api.removeUser(u).then(() => api.adminStats().then(setAdminStats));
                        }
                      }}
                    >
                      Remove {u}
                    </button>
                  ))}
                </details>
              ) : null}
            </span>
          ) : username.trim().toLowerCase() === 'selloway' && adminError ? (
            <span className="small muted">stats: {adminError}</span>
          ) : null}
        </span>
      </header>

      {loadError ? (
        <div className="notice notice-error">
          <p>{loadError}</p>
        </div>
      ) : null}
      {editorNote ? (
        <div className="notice notice-info" role="status">
          <p>{editorNote}</p>
        </div>
      ) : null}

      <nav className="tabs" aria-label="Sections">
        <button className={`tab${tab === 'dashboard' ? ' active' : ''}`} onClick={() => setTab('dashboard')}>
          Dashboard
        </button>
        <button className={`tab${tab === 'current' ? ' active' : ''}`} onClick={() => setTab('current')}>
          Add a Trip
        </button>
        <button className={`tab${tab === 'compare' ? ' active' : ''}`} onClick={() => setTab('compare')}>
          Trip Scout
        </button>
        <button className={`tab${tab === 'history' ? ' active' : ''}`} onClick={() => setTab('history')}>
          History
        </button>
        <button className={`tab${tab === 'paystub' ? ' active' : ''}`} onClick={() => setTab('paystub')}>
          Paycheck
        </button>
      </nav>

      {tab === 'dashboard' ? (
        <Dashboard
          months={months}
          bidMonth={bidMonth}
          onBidMonthChange={setBidMonth}
          onAddTrip={() => setTab('current')}
          onOpenHistory={(m) => {
            setBidMonth(m);
            setHistoryFocus(m);
            setTab('history');
          }}
          onEditTrip={handleEditTrip}
        />
      ) : null}
      {tab === 'current' ? (
        <CurrentMonth
          profile={profile}
          months={months}
          bidMonth={bidMonth}
          onBidMonthChange={setBidMonth}
          onProfileChange={setProfile}
          onRefresh={refresh}
          onTripLoaded={handleTripLoaded}
          onEditTrip={handleEditTrip}
        />
      ) : null}
      {tab === 'compare' ? (
        <Compare profile={profile} months={months} onRefresh={refresh} />
      ) : null}
      {tab === 'history' ? (
        <History
          fullMonths={months}
          focusMonth={historyFocus}
          onEditTrip={handleEditTrip}
          onRefresh={refresh}
          onOpenMonth={(m) => {
            setBidMonth(m);
            setTab('current');
          }}
        />
      ) : null}
      {tab === 'paystub' ? (
        <PaystubTab
          months={months}
          profile={profile}
          bidMonth={bidMonth}
          onProfileChange={setProfile}
          onRefresh={refresh}
        />
      ) : null}
      {editing ? (
        <SavedTripEditor
          trip={editing.trip}
          sourceMonth={editing.month}
          months={months}
          profile={profile}
          onCancel={() => setEditing(null)}
          onSaved={handleEditorSaved}
        />
      ) : null}
    </div>
  );
}
