import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { sessionUser } from '@/lib/session';
import { blankProfile, profileChecklist, profileSchema } from '@/lib/tax-profile';

function response(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}
function flags(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
export async function GET(req: NextRequest) {
  const userId = await sessionUser(req);
  if (!userId) return response({ error: 'Sign in first.' }, 401);
  const row = await prisma.taxYear.findFirst({ where: { id: req.nextUrl.searchParams.get('taxYearId') ?? '', userId } });
  if (!row) return response({ error: 'Assessment not found.' }, 404);
  const result = profileSchema.safeParse(flags(row.scopeFlags).profile);
  const profile = result.success ? result.data : blankProfile;
  return response({ profile, checklist: profileChecklist(profile) });
}
export async function PATCH(req: NextRequest) {
  const userId = await sessionUser(req);
  if (!userId) return response({ error: 'Sign in first.' }, 401);
  const body = await req.json().catch(() => null);
  const parsed = profileSchema.safeParse(body?.profile);
  if (!parsed.success || typeof body?.taxYearId !== 'string') return response({ error: 'Invalid profile.' }, 400);
  const row = await prisma.taxYear.findFirst({ where: { id: body.taxYearId, userId } });
  if (!row) return response({ error: 'Assessment not found.' }, 404);
  if (row.paymentRef && row.status !== 'PAID_UNLOCKED') return response({ error: 'Wait for payment confirmation before changing the profile.' }, 409);
  if (row.lockedAt) return response({ error: 'Assessment is closed.' }, 409);
  const saved = await prisma.taxYear.updateMany({
    where: { id: row.id, userId, lockedAt: null, updatedAt: row.updatedAt },
    data: { scopeFlags: JSON.stringify({ ...flags(row.scopeFlags), profile: parsed.data }) },
  });
  if (!saved.count) return response({ error: 'Assessment changed. Retry saving.' }, 409);
  return response({ profile: parsed.data, checklist: profileChecklist(parsed.data) });
}
