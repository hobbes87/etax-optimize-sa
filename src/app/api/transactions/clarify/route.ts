import { sessionUser } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function POST(req: NextRequest) {
  try {
    const userId = sessionUser(req);
    if (!userId) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
    const { transactionId, sarsCode } = await req.json();
    if (!transactionId || !sarsCode) {
      return NextResponse.json({ error: 'transactionId and sarsCode are required.' }, { status: 400 });
    }

    if (!['3601', '3616', '4201', '4005', '4006', '4011', '4014', '4020', '4028', '9999'].includes(sarsCode)) return NextResponse.json({ error: 'Unknown classification.' }, { status: 400 });
    const found = await prisma.transaction.findFirst({ where: { id: transactionId, taxYear: { userId, lockedAt: null } } });
    if (!found) return NextResponse.json({ error: 'Transaction not found.' }, { status: 404 });
    const updated = await prisma.transaction.update({
      where: { id: transactionId },
      data: {
        sarsCode: String(sarsCode),
        confidence: 100,
        clarifiedByUser: true,
      },
    });

    return NextResponse.json({ transaction: updated });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Failed to update transaction';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
