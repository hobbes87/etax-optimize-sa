import crypto from 'crypto';
import { storedProfileNeedsReview } from '@/lib/tax-profile';
import { sessionUser } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { assessmentPriceCents, generatePayGateChecksum } from '@/lib/paygate';

export async function POST(req: NextRequest) {
  try {
    const userId = await sessionUser(req);
    if (!userId) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
    const { taxYearId, isAmendment } = await req.json();
    if (typeof taxYearId !== 'string' || !taxYearId) return NextResponse.json({ error: 'Tax year is required.' }, { status: 400 });
    const taxYear = await prisma.taxYear.findFirst({
      where: { id: taxYearId, userId },
      include: { user: true },
    });

    if (!taxYear) return NextResponse.json({ error: 'Tax year not found.' }, { status: 404 });

    if (storedProfileNeedsReview(taxYear.scopeFlags)) return NextResponse.json({ error: 'Your tax profile requires specialist review.' }, { status: 422 });
    if (isAmendment) return NextResponse.json({ error: 'Amendment checkout is unavailable.' }, { status: 409 });
    if (!['DRAFT', 'CALCULATED_PREVIEW'].includes(taxYear.status)) return NextResponse.json({ error: 'Calculate a preview before checkout.' }, { status: 409 });
    const amountCents = assessmentPriceCents(taxYear.classification);
    if (amountCents === null) return NextResponse.json({ error: 'Assessment pricing is unavailable.' }, { status: 503 });

    const secret = process.env.PAYGATE_SECRET;
    if (!secret || secret === 'secret') return NextResponse.json({ error: 'Payments are unavailable.' }, { status: 503 });
    if (taxYear.lockedAt || !taxYear.calculationSnapshot) return NextResponse.json({ error: 'Calculate an open assessment first.' }, { status: 409 });
    const appUrl = process.env.NEXT_PUBLIC_APP_URL;
    const paygateId = process.env.PAYGATE_ID;
    if (!appUrl || !paygateId || new URL(appUrl).protocol !== 'https:') {
      return NextResponse.json({ error: 'A PayGate merchant and public HTTPS URL are required.' }, { status: 503 });
    }

    // Persist both gateway identifiers so a browser retry resumes the same payment.
    if (taxYear.paymentRef) {
      const [reference, requestId] = taxYear.paymentRef.split('|');
      if (!requestId) return NextResponse.json({ error: 'An earlier payment is awaiting confirmation.' }, { status: 409 });
      const checksum = crypto.createHash('md5').update(paygateId + requestId + reference + secret).digest('hex');
      return NextResponse.json({ checkoutEndpoint: 'https://secure.paygate.co.za/payweb3/process.trans',
        fields: { PAY_REQUEST_ID: requestId, CHECKSUM: checksum } });
    }
    const reference = crypto.randomBytes(10).toString('hex') + '-' + amountCents;
    const payloadWithoutChecksum = {
      PAYGATE_ID: paygateId,
      REFERENCE: reference,
      AMOUNT: String(amountCents),
      CURRENCY: 'ZAR',
      RETURN_URL: `${appUrl}/api/paygate/return`,
      TRANSACTION_DATE: new Date().toISOString().replace('T', ' ').slice(0, 19),
      LOCALE: 'en-za',
      COUNTRY: 'ZAF',
      EMAIL: taxYear.user.email,
      NOTIFY_URL: `${appUrl}/api/paygate/notify`,
    };

    const CHECKSUM = generatePayGateChecksum(payloadWithoutChecksum, secret);

    const gateway = await fetch('https://secure.paygate.co.za/payweb3/initiate.trans', {
      method: 'POST',
      body: new URLSearchParams({ ...payloadWithoutChecksum, CHECKSUM }),
      signal: AbortSignal.timeout(10000),
    });
    const fields = new URLSearchParams(await gateway.text());
    const payRequestId = fields.get('PAY_REQUEST_ID');
    const checksum = fields.get('CHECKSUM');
    const expected = crypto.createHash('md5').update(paygateId + payRequestId + reference + secret).digest('hex');
    if (!gateway.ok || !payRequestId || !/^[a-zA-Z0-9-]{1,64}$/.test(payRequestId) || checksum?.toLowerCase() !== expected) {
      return NextResponse.json({ error: 'PayGate could not start checkout.' }, { status: 502 });
    }
    const pending = await prisma.taxYear.updateMany({
      where: { id: taxYear.id, userId, lockedAt: null, status: taxYear.status, paymentRef: null, updatedAt: taxYear.updatedAt },
      data: { paymentRef: reference + '|' + payRequestId },
    });
    if (!pending.count) return NextResponse.json({ error: 'Assessment changed. Reload and try again.' }, { status: 409 });
    return NextResponse.json({
      checkoutEndpoint: 'https://secure.paygate.co.za/payweb3/process.trans',
      fields: { PAY_REQUEST_ID: payRequestId, CHECKSUM: checksum },
    });
  } catch {
    return NextResponse.json({ error: 'PayGate initiation failed' }, { status: 500 });
  }
}
