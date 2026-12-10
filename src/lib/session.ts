import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

const cookieName = 'etax_session';
const lifetime = 8 * 60 * 60;

export function sandboxEnabled() {
  return process.env.ETAX_SANDBOX === 'true' && process.env.VERCEL_ENV !== 'production';
}

function tokenHash(token: string) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32 || secret.startsWith('replace-')) {
    throw new Error('AUTH_SECRET must be configured with a random secret.');
  }
  return crypto.createHmac('sha256', secret).update(token).digest('hex');
}

function requestToken(request: NextRequest) {
  const token = request.cookies.get(cookieName)?.value;
  return token && /^[a-f0-9]{64}$/.test(token) ? token : null;
}

export async function setSession(response: NextResponse, userId: string, request: NextRequest) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  await prisma.$transaction([
    prisma.session.deleteMany({ where: { userId, expiresAt: { lte: now } } }),
    prisma.session.create({ data: { tokenHash: tokenHash(token), userId, expiresAt: new Date(now.getTime() + lifetime * 1000) } }),
  ]);
  response.cookies.set(cookieName, token, {
    httpOnly: true, secure: !sandboxEnabled() || request.nextUrl.protocol === 'https:',
    sameSite: 'lax', path: '/', maxAge: lifetime,
  });
  return response;
}

export async function sessionUser(request: NextRequest) {
  const token = requestToken(request);
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: tokenHash(token), expiresAt: { gt: new Date() }, user: { isVerified: true } },
    select: { userId: true },
  });
  return session?.userId ?? null;
}

export async function revokeSession(request: NextRequest) {
  const token = requestToken(request);
  if (token) await prisma.session.deleteMany({ where: { tokenHash: tokenHash(token) } });
}
