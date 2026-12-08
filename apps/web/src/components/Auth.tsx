/**
 * Make It Rain — sign-in / sign-up screen.
 */
import { useState } from 'react';
import { api, ApiError } from '../api';

export default function Auth({ onSignedIn }: { onSignedIn: (username: string) => void }) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const out =
        mode === 'signin'
          ? await api.signin(username.trim(), password)
          : await api.signup(username.trim(), password);
      onSignedIn(out.username);
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
      else setError('Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-card">
      <div className="card">
        <img src="/logo.webp" alt="Make It Rain logo" className="auth-logo" />
        <h1>
          Make It <span className="rain">Rain</span>
        </h1>
        <p className="lede">
          Alaska Airlines flight attendant pay, from trip screenshot to
          paycheck — with the contract math behind every number.
        </p>
        <form onSubmit={submit}>
          <div className="field">
            <label htmlFor="auth-user">Username</label>
            <input
              id="auth-user"
              className="input"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={mode === 'signin' ? 'Your username' : 'Choose a username'}
              minLength={3}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="auth-pass">Password</label>
            <input
              id="auth-pass"
              className="input"
              type="password"
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'signin' ? 'Your password' : 'At least 8 characters'}
              minLength={8}
              required
            />
          </div>
          {error ? (
            <div className="notice notice-error">
              <p>{error}</p>
            </div>
          ) : null}
          <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>
        <p className="center small muted mt-16 mb-0">
          {mode === 'signin' ? (
            <>
              New here?{' '}
              <button type="button" className="link-btn" onClick={() => setMode('signup')}>
                Create an account
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button type="button" className="link-btn" onClick={() => setMode('signin')}>
                Sign in
              </button>
            </>
          )}
        </p>
      </div>
      <p className="center small muted">
        Your screenshots are read on your device and never uploaded. Only the
        pay figures are saved.
      </p>
    </div>
  );
}
