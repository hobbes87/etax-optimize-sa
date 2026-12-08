import { sessionUser } from '@/lib/session';
import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import pdfParse from 'pdf-parse/lib/pdf-parse.js';
import { prisma } from '@/lib/prisma';
import { parseBankStatementText } from '@/lib/parser';

export async function POST(req: NextRequest) {
  try {
    const userId = sessionUser(req);
    if (!userId) return NextResponse.json({ error: 'Sign in first.' }, { status: 401 });
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const taxYearId = String(formData.get('taxYearId') || '');
    const docCategory = String(formData.get('docCategory') || 'BANK_STATEMENT');

    if (!(file instanceof File) || !taxYearId) {
      return NextResponse.json({ error: 'File and taxYearId are required.' }, { status: 400 });
    }

    const owned = await prisma.taxYear.findFirst({ where: { id: taxYearId, userId } });
    if (!owned) return NextResponse.json({ error: 'Tax year not found.' }, { status: 404 });
    if (owned.lockedAt) return NextResponse.json({ error: 'Tax year is closed.' }, { status: 409 });
    if (file.size > 5_000_000 || !/\.(pdf|csv|txt)$/i.test(file.name)) return NextResponse.json({ error: 'Upload a PDF, CSV or text file up to 5 MB.' }, { status: 400 });
    if (!['BANK_STATEMENT', 'IRP5', 'ITSA', 'RA_IT3F', 'MEDICAL', 'ITR12', 'ITA34'].includes(docCategory)) return NextResponse.json({ error: 'Unknown document category.' }, { status: 400 });
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');

    let extractedText = '';
    if (file.name.toLowerCase().endsWith('.pdf')) {
      try {
        const parsed = await pdfParse(new Uint8Array(arrayBuffer));
        extractedText = parsed.text || '';
      } catch {
        return NextResponse.json({ error: 'The PDF could not be read.' }, { status: 422 });
      }
    } else {
      extractedText = buffer.toString('utf-8');
    }

    const requiresVisionOcr = file.name.toLowerCase().endsWith('.pdf') && !extractedText.trim();
    const parsedTxs = docCategory === 'BANK_STATEMENT' ? parseBankStatementText(extractedText, file.name.slice(0, 8)) : [];
    if (docCategory === 'BANK_STATEMENT' && !parsedTxs.length) return NextResponse.json({ error: requiresVisionOcr ? 'Scanned PDF detected. Upload a text PDF or CSV.' : 'No statement rows recognized. Use Date,Description,Amount CSV or a supported text PDF.' }, { status: 422 });

    const { docRecord, insertedCount, transactions, documents } = await prisma.$transaction(async (tx) => {
      const previous = await tx.documentVault.findFirst({ where: { taxYearId, docCategory, sha256Hash } });
      const docRecord = previous ?? await tx.documentVault.create({
        data: {
          taxYearId,
          fileName: file.name,
          docCategory,
          sha256Hash,
          extractedMeta: JSON.stringify({ requiresVisionOcr, byteSize: buffer.length }),
        },
      });

      let insertedCount = 0;
      for (const row of parsedTxs) {
        const id = crypto.randomUUID();
        const record = await tx.transaction.upsert({
          where: { taxYearId_txFingerprint: { taxYearId, txFingerprint: row.txFingerprint } },
          update: {},
          create: { ...row, id, taxYearId, linkedDocHash: sha256Hash },
        });
        if (record.id === id) insertedCount++;
      }
      const transactions = await tx.transaction.findMany({ where: { taxYearId }, orderBy: { txDate: 'asc' } });
      const documents = await tx.documentVault.findMany({ where: { taxYearId }, orderBy: { uploadedAt: 'desc' } });
      return { docRecord, insertedCount, transactions, documents };
    });

    return NextResponse.json({
      document: docRecord,
      insertedTransactions: insertedCount,
      requiresVisionOcr,
      transactions,
      documents,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Document parsing failed';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

