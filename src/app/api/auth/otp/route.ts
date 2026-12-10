import { sandboxEnabled, setSession } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { smsConfiguration, sendVerificationCode } from '@/lib/sms';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { normalizeSaPhone } from '@/lib/popia-scrubber';

function hashOtp(otp: string): string {
  const pepper = process.env.OTP_PEPPER;
  if (!pepper || pepper.length < 32 || pepper.startsWith('replace-')) throw new Error('OTP_PEPPER needs a random secret.');
  return crypto.createHmac('sha256', pepper).update(otp).digest('hex');
}

async function issueCode(user: { id: string; phone: string }, purpose: 'REGISTER' | 'LOGIN') {
  const sandbox = sandboxEnabled();
  const config = smsConfiguration();
  if (!sandbox && !config) return NextResponse.json({ error: 'SMS delivery is not configured.' }, { status: 503 });
  const otp = String(crypto.randomInt(100000, 1000000));
  const token = await prisma.$transaction(async tx => {
    const recent = await tx.otpToken.count({ where: { userId: user.id, createdAt: { gt: new Date(Date.now() - 300000) } } });
    if (recent >= 5) return null;
    await tx.otpToken.updateMany({ where: { userId: user.id, consumed: false }, data: { consumed: true } });
    return tx.otpToken.create({ data: { userId: user.id, codeHash: hashOtp(otp), purpose, expiresAt: new Date(Date.now() + 300000) } });
  });
  if (!token) return NextResponse.json({ error: 'Too many requests. Try again in five minutes.' }, { status: 429 });
  if (!sandbox && config) {
    try {
      await sendVerificationCode(config, user.phone, otp);
    } catch {
      await prisma.otpToken.update({ where: { id: token.id }, data: { consumed: true } });
      return NextResponse.json({ error: 'SMS delivery failed. Sign in to request a new code.' }, { status: 503 });
    }
  }
  return NextResponse.json({ userId: user.id, phone: user.phone, ...(sandbox ? { sandboxOtp: otp } : {}) }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action } = body;

    if (!sandboxEnabled() && !smsConfiguration()) return NextResponse.json({ error: 'SMS delivery is not configured.' }, { status: 503 });
    hashOtp('configuration-check');
    if (action === 'REQUEST_OTP') {
      const { identifier, password, purpose, fullName, email, phone, popiaConsent, specialDataConsent } = body;

      if (!['REGISTER', 'LOGIN'].includes(purpose)) return NextResponse.json({ error: 'Unsupported verification purpose.' }, { status: 400 });
      if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72) return NextResponse.json({ error: 'Use a password of at least 8 characters and at most 72 bytes.' }, { status: 400 });
      if (purpose === 'REGISTER') {
        if (typeof fullName !== 'string' || !fullName.trim() || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || typeof phone !== 'string' || !/^(?:\+27|0)\d{9}$/.test(phone.replace(/\s/g, ''))) return NextResponse.json({ error: 'Enter a name, email and South African phone number.' }, { status: 400 });
        if (popiaConsent !== true) {
          return NextResponse.json({ error: 'Explicit POPIA consent is required.' }, { status: 400 });
        }
        const normPhone = normalizeSaPhone(phone);
        const passwordHash = await bcrypt.hash(password, 12);
        const user = await prisma.user.create({
          data: {
            fullName: fullName.trim(),
            email: email.trim().toLowerCase(),
            phone: normPhone,
            passwordHash,
            popiaConsentAt: new Date(),
            specialDataConsent: Boolean(specialDataConsent),
          },
        });

        return await issueCode(user, 'REGISTER');
      }

      const normPhone = normalizeSaPhone(identifier || '');
      const user = await prisma.user.findFirst({
        where: { OR: [{ email: (identifier || '').trim().toLowerCase() }, { phone: normPhone }] },
      });

      if (!user) {
        return NextResponse.json({ error: 'Taxpayer account not found.' }, { status: 404 });
      }

      if (purpose === 'LOGIN') {
        const valid = await bcrypt.compare(password || '', user.passwordHash);
        if (!valid) return NextResponse.json({ error: 'Invalid credentials.' }, { status: 401 });
      }

      return await issueCode(user, 'LOGIN');
    }

    if (action === 'VERIFY_OTP') {
      const { userId, otp } = body;
      if (typeof userId !== 'string' || !/^\d{6}$/.test(String(otp))) return NextResponse.json({ error: 'Enter the six-digit verification code.' }, { status: 400 });
      const token = await prisma.otpToken.findFirst({
        where: { userId, consumed: false, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
      });

      if (!token || token.attempts >= 3) {
        return NextResponse.json({ error: 'OTP expired or maximum attempts exceeded.' }, { status: 400 });
      }

      if (token.codeHash.length !== 64 || !crypto.timingSafeEqual(Buffer.from(token.codeHash), Buffer.from(hashOtp(String(otp))))) {
        await prisma.otpToken.update({
          where: { id: token.id },
          data: { attempts: { increment: 1 } },
        });
        return NextResponse.json({ error: 'Incorrect OTP code.' }, { status: 401 });
      }

      const user = await prisma.$transaction(async (tx) => {
        const claimed = await tx.otpToken.updateMany({ where: { id: token.id, consumed: false, attempts: { lt: 3 }, expiresAt: { gt: new Date() } }, data: { consumed: true } });
        if (!claimed.count) return null;
        await tx.otpToken.updateMany({ where: { userId, consumed: false }, data: { consumed: true } });
        return tx.user.update({ where: { id: userId }, data: { isVerified: true } });
      });
      if (!user) return NextResponse.json({ error: 'Verification code already used or expired.' }, { status: 400 });
      return await setSession(NextResponse.json({
        authenticated: true,
        user: { id: user.id, fullName: user.fullName, email: user.email, phone: user.phone },
      }), user.id, req);
    }

    return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 });
  } catch (err: unknown) {
    if ((err as { code?: string })?.code === 'P2002') return NextResponse.json({ error: 'Email or phone is already registered. Sign in to continue.' }, { status: 409 });
    return NextResponse.json({ error: 'Authentication request could not be completed.' }, { status: 400 });
  }
}
