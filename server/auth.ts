import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { UserProfile } from '../src/shared/types.js';
import {
  createAuthSession,
  createUser,
  deleteAuthSession,
  findUserByEmail,
  findUserBySession,
} from './db.js';

const SESSION_COOKIE_NAME = 'freshsense_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PASSWORD_HASH_COST = 12;
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(randomBytes(32).toString('hex'), PASSWORD_HASH_COST);

declare global {
  namespace Express {
    interface Request {
      authUser?: UserProfile;
    }
  }
}

function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function readSessionCookie(req: Request): string | null {
  const cookiePrefix = `${SESSION_COOKIE_NAME}=`;
  for (const part of (req.headers.cookie || '').split(';')) {
    const cookie = part.trim();
    if (!cookie.startsWith(cookiePrefix)) continue;
    const token = cookie.slice(cookiePrefix.length);
    return /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
  }
  return null;
}

export function setSessionCookie(res: Response, token: string): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(
      SESSION_TTL_MS / 1000
    )}${secure}`
  );
}

export function clearSessionCookie(res: Response): void {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.append(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secure}`
  );
}

export async function registerAccount(
  name: string,
  email: string,
  password: string
): Promise<{ user: UserProfile; token: string }> {
  const passwordHash = await bcrypt.hash(password, PASSWORD_HASH_COST);
  const user = await createUser(name, email, passwordHash);
  return { user, token: await createSession(user.id) };
}

async function createSession(userId: number): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  await createAuthSession(hashSessionToken(token), userId, expiresAt);
  return token;
}

export async function signIn(
  email: string,
  password: string
): Promise<{ user: UserProfile; token: string } | null> {
  const user = await findUserByEmail(email);
  const passwordMatches = await bcrypt.compare(password, user?.password_hash ?? DUMMY_PASSWORD_HASH);
  if (!user || !passwordMatches) return null;
  return { user, token: await createSession(user.id) };
}

export async function signOut(req: Request): Promise<void> {
  const token = readSessionCookie(req);
  if (token) await deleteAuthSession(hashSessionToken(token));
}

export const requireAuthenticatedUser: RequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  res.setHeader('Cache-Control', 'no-store');
  const token = readSessionCookie(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  void findUserBySession(hashSessionToken(token))
    .then((user) => {
      if (!user) {
        clearSessionCookie(res);
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      req.authUser = user;
      next();
    })
    .catch(next);
};

export function authenticatedUser(req: Request): UserProfile {
  if (!req.authUser) {
    throw new Error('Authenticated API route is missing its verified user context.');
  }
  return req.authUser;
}

export function createRateLimiter(limit: number, windowMs: number): RequestHandler {
  const attempts = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    let entry = attempts.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      attempts.set(key, entry);
    }

    if (entry.count >= limit) {
      res.setHeader('Retry-After', Math.max(1, Math.ceil((entry.resetAt - now) / 1000)));
      res.status(429).json({ error: 'Too many attempts. Please try again later.' });
      return;
    }

    entry.count += 1;

    if (attempts.size > 5000) {
      for (const [attemptKey, attempt] of attempts) {
        if (attempt.resetAt <= now) attempts.delete(attemptKey);
      }
    }
    next();
  };
}
