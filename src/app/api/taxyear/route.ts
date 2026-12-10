import { selectableAssessmentYears } from '@/lib/assessment';
import { sessionUser } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

// Never serialize internal snapshots or gateway references through the dashboard API.
function publicTaxYear<T extends { calculationSnapshot: string | null; paymentRef: string | null }>(record: T) {
  const { calculationSnapshot, paymentRef, ...publicRecord } = record;
  return publicRecord;
}

export async function POST(req: NextRequest) {
  try {
    const userId = await sessionUser(req);
    if (!userId) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
    const { openOnly, assessmentYear, classification, age, isSaResident, maritalRegime, scopeFlags } = await req.json();

    if (!selectableAssessmentYears().includes(assessmentYear) || (!openOnly && (!Number.isInteger(age) || age < 0 || age > 120))) {
      return NextResponse.json({ error: 'Choose a supported assessment year and valid age.' }, { status: 400 });
    }

    if (scopeFlags != null && (typeof scopeFlags !== 'object' || Array.isArray(scopeFlags))) return NextResponse.json({ error: 'Invalid deduction scope.' }, { status: 400 });
    for (const [key, max] of Object.entries({ medicalDependants: 100, homeOfficePct: 50, businessKm: 200000 })) {
      const value = scopeFlags?.[key];
      if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > max)) return NextResponse.json({ error: 'Invalid deduction scope.' }, { status: 400 });
    }
    const existing = await prisma.taxYear.findUnique({ where: { userId_assessmentYear: { userId, assessmentYear } } });
    if (existing?.lockedAt && !openOnly) return NextResponse.json({ error: 'Tax year is closed.' }, { status: 409 });
    const taxYear = await prisma.taxYear.upsert({
      where: {
        userId_assessmentYear: {
          userId,
          assessmentYear: Number(assessmentYear),
        },
      },
      update: openOnly ? {} : {
        classification: classification || 'SALARIED_EMPLOYEE',
        age: age ?? 35,
        isSaResident: isSaResident !== undefined ? Boolean(isSaResident) : true,
        maritalRegime: maritalRegime || 'OUT_OF_COMMUNITY',
        scopeFlags: JSON.stringify(scopeFlags || {}),
      },
      create: {
        userId,
        assessmentYear: Number(assessmentYear),
        classification: classification || 'SALARIED_EMPLOYEE',
        age: age ?? 35,
        isSaResident: isSaResident !== undefined ? Boolean(isSaResident) : true,
        maritalRegime: maritalRegime || 'OUT_OF_COMMUNITY',
        scopeFlags: JSON.stringify(scopeFlags || {}),
      },
      include: {
        documents: true,
        transactions: true,
      },
    });

    return NextResponse.json({ taxYear: publicTaxYear(taxYear) });
  } catch {
    return NextResponse.json({ error: 'Failed to initialize tax year' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const userId = await sessionUser(req);
    if (!userId) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });

    const taxYears = await prisma.taxYear.findMany({
      where: { userId },
      include: { documents: true, transactions: true },
      orderBy: { assessmentYear: 'desc' },
    });

    return NextResponse.json({ taxYears: taxYears.map(publicTaxYear) });
  } catch {
    return NextResponse.json({ error: 'Failed to fetch tax years' }, { status: 500 });
  }
}
