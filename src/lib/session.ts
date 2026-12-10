import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';

const cookieName = 'etax_session';
const lifetime = 8 * 60 * 60;

export function sandboxEnabled() {
  return process.env.ETAX_SANDBOX === 'true' && process.env.VERCEL_ENV !== 'production';
}

function signature(payload: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32 || secret.startsWith('replace-')) {
    throw new Error('AUTH_SECRET must be configured with a random secret.');
  }
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function setSession(response: NextResponse, id: string, request: NextRequest) {
  const payload = id + '.' + (Math.floor(Date.now() / 1000) + lifetime);
  response.cookies.set(cookieName, payload + '.' + signature(payload), {
    httpOnly: true, secure: !sandboxEnabled() || request.nextUrl.protocol === 'https:',
    sameSite: 'lax', path: '/', maxAge: lifetime,
  });
  return response;
}

export function sessionUser(request: NextRequest) {
  const value = request.cookies.get(cookieName)?.value;
  const match = value?.match(/^([a-z0-9]+)\.(\d+)\.([a-f0-9]{64})$/);
  if (!match || Number(match[2]) <= Date.now() / 1000) return null;
  const expected = signature(match[1] + '.' + match[2]);
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(match[3])) ? match[1] : null;
}

