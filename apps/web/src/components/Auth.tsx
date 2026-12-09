/**
 * Make It Rain — sign-in / sign-up screen, with recovery-code password
 * reset. A recovery code is issued at signup (and rotated after every
 * reset), shown once on the save-your-code screen.
 */
import { useState } from 'react';
import { api, ApiError, type AuthResult } from '../api';

type Mode = 'signin' | 'signup' | 'reset';

export default function Auth({ onSignedIn }: { onSignedIn: (username: string) => void }) {
  const [mode, setMode] = useState<Mode>('signin');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingCode, setPendingCode] = useState<{ username: string; code: string } | null>(null);
  const [copied, setCopied] = useState(false);

  function finish(out: AuthResult) {
    if (out.recoveryCode) {
      setPendingCode({ username: out.username, code: out.recoveryCode });
    } else {
      onSignedIn(out.username);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'signin') finish(await api.signin(username.trim(), password));
      else if (mode === 'signup') finish(await api.signup(username.trim(), password));
      else finish(await api.resetPassword(username.trim(), recoveryCode.trim(), password));
    } catch (err) {
      if (err instanceof ApiError) setError(err.message);
      else setError('Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setPassword('');
    setRecoveryCode('');
  }

  if (pendingCode) {
    return (
      <div className="auth-card">
        <div className="card">
          <img src="/logo.webp?v=3" alt="Make It Rain logo" className="auth-logo" />
          <h1>Save your recovery code</h1>
          <p className="lede">
            This is the only way back into your account if you forget your
            password. It won't be shown again — save it somewhere safe.
          </p>
          <p className="recovery-code">{pendingCode.code}</p>
          <button
            type="button"
            className="btn btn-ghost btn-block"
            onClick={() => {
              void navigator.clipboard?.writeText(pendingCode.code).then(() => setCopied(true));
            }}
          >
            {copied ? 'Copied' : 'Copy code'}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-block mt-16"
            onClick={() => onSignedIn(pendingCode.username)}
          >
            I've saved it
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-card">
      <div className="card">
        <img src="/logo.webp?v=3" alt="Make It Rain logo" className="auth-logo" />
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
              placeholder={mode === 'signup' ? 'Choose a username' : 'Your username'}
              minLength={3}
              required
            />
          </div>
          {mode === 'reset' ? (
            <div className="field">
              <label htmlFor="auth-code">Recovery code</label>
              <input
                id="auth-code"
                className="input"
                autoComplete="off"
                autoCapitalize="characters"
                value={recoveryCode}
                onChange={(e) => setRecoveryCode(e.target.value)}
                placeholder="XXXX-XXXX-XXXX-XXXX"
                required
              />
            </div>
          ) : null}
          <div className="field">
            <label htmlFor="auth-pass">{mode === 'reset' ? 'New password' : 'Password'}</label>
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
            {busy
              ? 'Please wait…'
              : mode === 'signin'
                ? 'Sign in'
                : mode === 'signup'
                  ? 'Create account'
                  : 'Reset password'}
          </button>
        </form>
        <p className="center small muted mt-16 mb-0">
          {mode === 'signin' ? (
            <>
              New here?{' '}
              <button type="button" className="link-btn" onClick={() => switchMode('signup')}>
                Create an account
              </button>
              {' · '}
              <button type="button" className="link-btn" onClick={() => switchMode('reset')}>
                Forgot password?
              </button>
            </>
          ) : mode === 'signup' ? (
            <>
              Already have an account?{' '}
              <button type="button" className="link-btn" onClick={() => switchMode('signin')}>
                Sign in
              </button>
            </>
          ) : (
            <>
              Remembered it?{' '}
              <button type="button" className="link-btn" onClick={() => switchMode('signin')}>
                Sign in
              </button>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
