import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { decryptByokUri } from './byokCrypto';
import { BYOK_MONGO_COOKIE_NAME } from './mongodb';
import type { SessionUser } from './types';

export const SESSION_COOKIE_NAME = 'mw_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 ngày

function getSecretKey(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('Thiếu JWT_SECRET (>= 16 ký tự). Hãy cấu hình trong web/.env.local hoặc Vercel.');
  }
  return new TextEncoder().encode(secret);
}

export function isEmailAllowed(email: string): boolean {
  const raw = process.env.ALLOWED_EMAILS?.trim();
  if (!raw) return true;
  const allowList = raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (allowList.length === 0) return true;
  return allowList.includes(email.trim().toLowerCase());
}

export async function signSessionToken(user: SessionUser): Promise<string> {
  return new SignJWT({
    email: user.email,
    name: user.name,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getSecretKey());
}

export async function verifySessionToken(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (!payload.sub || typeof payload.email !== 'string' || typeof payload.name !== 'string') {
      return null;
    }
    return {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
    };
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    const verified = await verifySessionToken(token);
    if (verified) return verified;
  }

  const byokToken = cookieStore.get(BYOK_MONGO_COOKIE_NAME)?.value;
  if (byokToken && decryptByokUri(byokToken)) {
    return {
      id: 'byok',
      email: 'Cấu hình riêng',
      name: 'Cá nhân',
    };
  }
  return null;
}

export function attachSessionCookie(response: NextResponse, token: string): void {
  response.cookies.set(BYOK_MONGO_COOKIE_NAME, '', { path: '/', maxAge: 0 });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function attachByokCookie(response: NextResponse, encryptedToken: string): void {
  response.cookies.set(SESSION_COOKIE_NAME, '', { path: '/', maxAge: 0 });
  response.cookies.set(BYOK_MONGO_COOKIE_NAME, encryptedToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  response.cookies.set(BYOK_MONGO_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}

export async function requireApiUser(): Promise<
  { user: SessionUser; error: null } | { user: null; error: NextResponse }
> {
  const user = await getSessionUser();
  if (!user) {
    return {
      user: null,
      error: NextResponse.json({ error: 'Chưa đăng nhập' }, { status: 401 }),
    };
  }
  return { user, error: null };
}
