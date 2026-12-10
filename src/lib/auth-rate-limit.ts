import { createHmac } from 'node:crypto';
import { prisma } from '@/lib/prisma';

// Database-backed fixed windows work across serverless instances. No raw
// contact details or addresses are stored in the rate-limit table.
export async function allowAuthAttempt(scope: string, identifier: string, maximum: number, windowMs = 300_000) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32 || secret.startsWith('replace-')) throw new Error('Authentication is not configured.');
  const now = new Date();
  const window = Math.floor(now.getTime() / windowMs);
  const key = createHmac('sha256', secret).update(JSON.stringify([scope, identifier, window])).digest('hex');
  const expiresAt = new Date((window + 1) * windowMs);
  const record = await prisma.authRateLimit.upsert({
    where: { key },
    create: { key, count: 1, expiresAt },
    update: { count: { increment: 1 } },
    select: { count: true },
  });
  // Opportunistic expiry; failures must not permit additional attempts.
  if (Math.random() < 0.01) await prisma.authRateLimit.deleteMany({ where: { expiresAt: { lt: now } } });
  return record.count <= maximum;
}
