/**
 * Make It Rain API — auth (Phase 2, contract §2).
 *
 * Passwords: crypto.scrypt (N=16384, r=8, p=1, 64-byte key) with a random
 * 16-byte salt, stored as `scrypt$<salt-hex>$<key-hex>`. No other scheme.
 * Sessions: 32 random bytes, hex-encoded for the client, stored as a
 * SHA-256 hash in `sessions` with a 30-day expiry. The raw token is never
 * stored and never logged.
 */
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Pool } from 'pg';
import { getPool } from './db.js';

function scryptAsync(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(
      password,
      salt,
      KEY_LEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P },
      (err, key) => {
        if (err) reject(err);
        else resolve(key as Buffer);
      },
    );
  });
}

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 64;
const SALT_LEN = 16;
const SESSION_TTL_DAYS = 30;

export interface SessionUser {
  id: string;
  username: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LEN);
  const key = await scryptAsync(password, salt);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expected = Buffer.from(parts[2], 'hex');
  if (salt.length !== SALT_LEN || expected.length !== KEY_LEN) return false;
  const key = await scryptAsync(password, salt);
  return timingSafeEqual(key, expected);
}

function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Create a session row and return the raw bearer token (shown once). */
export async function createSession(pool: Pool, userId: string): Promise<string> {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000);
  await pool.query(
    'INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
    [userId, hashToken(token), expiresAt.toISOString()],
  );
  return token;
}

export async function deleteSession(pool: Pool, token: string): Promise<void> {
  await pool.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)]);
}

/** Look up a bearer token; returns the user or null (unknown/expired). */
export async function userForToken(pool: Pool, token: string): Promise<SessionUser | null> {
  const { rows } = await pool.query(
    `SELECT u.id, u.username FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  if (rows.length === 0) return null;
  return { id: rows[0].id as string, username: rows[0].username as string };
}

function bearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

/**
 * Auth middleware for every route except /health, /api/auth/signup and
 * /api/auth/signin. Missing/invalid/expired token → 401 with a generic
 * message. On success, `req.user` is the session's user.
 */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const token = bearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Sign in required.' });
    return;
  }
  userForToken(getPool(), token)
    .then((user) => {
      if (!user) {
        res.status(401).json({ error: 'Sign in required.' });
        return;
      }
      req.user = user;
      next();
    })
    .catch(next);
}

/** The raw bearer token on this request, for signout. Null when absent. */
export function requestToken(req: Request): string | null {
  return bearerToken(req);
}

// ---------------------------------------------------------- recovery codes
//
// Shown once at signup (and rotated after every password reset). Stored
// as a SHA-256 hash of the normalized code; the code itself has ~79
// bits of entropy, so a fast hash is fine (same reasoning as sessions).

const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no I/L/O/0/1
const RECOVERY_GROUPS = 4;
const RECOVERY_GROUP_LEN = 4;

/** Generate a recovery code like `K7QX-9MDP-4RTA-8WZE` plus its hash. */
export function generateRecoveryCode(): { code: string; hash: string } {
  const total = RECOVERY_GROUPS * RECOVERY_GROUP_LEN;
  const chars: string[] = [];
  // Rejection sampling so every character is equally likely.
  const limit = 256 - (256 % RECOVERY_ALPHABET.length);
  while (chars.length < total) {
    for (const b of randomBytes(total)) {
      if (b < limit && chars.length < total) chars.push(RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]);
    }
  }
  const groups: string[] = [];
  for (let i = 0; i < RECOVERY_GROUPS; i++) {
    groups.push(chars.slice(i * RECOVERY_GROUP_LEN, (i + 1) * RECOVERY_GROUP_LEN).join(''));
  }
  const code = groups.join('-');
  return { code, hash: hashRecoveryCode(code) };
}

/** Normalize user input (case/dashes/spaces don't matter) and hash it. */
export function hashRecoveryCode(input: string): string {
  const normalized = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

export function verifyRecoveryCode(input: string, storedHash: string): boolean {
  const candidate = Buffer.from(hashRecoveryCode(input), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}
