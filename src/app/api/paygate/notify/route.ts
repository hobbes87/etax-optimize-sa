import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { verifyPayGateItnChecksum } from '@/lib/paygate';

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const body: Record<string, string> = {};
    formData.forEach((v, k) => {
      body[k] = String(v);
    });

    const secret = process.env.PAYGATE_SECRET;
    if (!secret || secret === 'secret' || !process.env.PAYGATE_ID) return new NextResponse('PAYMENTS UNAVAILABLE', { status: 503 });
    if (body.PAYGATE_ID !== process.env.PAYGATE_ID || !verifyPayGateItnChecksum(body, secret)) {
      return new NextResponse('INVALID CHECKSUM', { status: 400 });
    }

    const expectedAmount = body.REFERENCE?.match(/^[a-f0-9]{20}-(\d+)$/)?.[1];
    if (!expectedAmount || body.AMOUNT !== expectedAmount || body.CURRENCY !== 'ZAR') return new NextResponse('INVALID PAYMENT', { status: 400 });
    const paymentReferences = [body.REFERENCE + '|' + body.PAY_REQUEST_ID, body.REFERENCE];
    const taxYear = await prisma.taxYear.findFirst({ where: { paymentRef: { in: paymentReferences } } });
    if (!taxYear) return new NextResponse('UNKNOWN PAYMENT', { status: 400 });
    const pending = { id: taxYear.id, paymentRef: taxYear.paymentRef, status: { in: ['DRAFT', 'CALCULATED_PREVIEW'] } };
    if (body.TRANSACTION_STATUS === '1') {
      await prisma.taxYear.updateMany({ where: pending, data: { status: 'PAID_UNLOCKED' } });
    } else if (['2', '4'].includes(body.TRANSACTION_STATUS)) {
      await prisma.taxYear.updateMany({ where: pending, data: { paymentRef: null } });
    }
    return new NextResponse('OK', { status: 200 });
  } catch {
    return new NextResponse('ERROR', { status: 500 });
  }
}
