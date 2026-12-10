import { NextRequest, NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { factsSchema, assess, rules, type Assessment, type Year } from '@/lib/assessment';
import { assessmentPriceCents } from '@/lib/paygate';
import { prisma } from '@/lib/prisma';
import { storedProfileNeedsReview } from '@/lib/tax-profile';
import { sessionUser } from '@/lib/session';

const revision = (snapshot:string|null) => createHash('sha256').update(snapshot ?? '').digest('hex');
const error = (message:string,status:number) => NextResponse.json({error:message},{status});
function visibleReport(status: string, report: Assessment | null) {
  if (!report || status === 'PAID_UNLOCKED') return report;
  return {
    year: report.year, version: report.version, balance: report.balance,
    issues: report.issues, guidance: report.guidance,
  };
}

function checkout(record: { status: string; classification: string; calculationSnapshot: string | null }) {
  const configured = process.env.PAYGATE_ID && process.env.PAYGATE_SECRET && process.env.PAYGATE_SECRET !== 'secret'
    && process.env.NEXT_PUBLIC_APP_URL?.startsWith('https://');
  if (!configured || !record.calculationSnapshot || !['DRAFT', 'CALCULATED_PREVIEW'].includes(record.status)) return null;
  return assessmentPriceCents(record.classification);
}
export async function GET(req:NextRequest) {
  const userId=await sessionUser(req);
  if(!userId) return error('Sign in first.',401);
  const record=await prisma.taxYear.findFirst({where:{id:req.nextUrl.searchParams.get('taxYearId')??'',userId}});
  if(!record) return error('Assessment not found.',404);
  const snapshot=JSON.parse(record.calculationSnapshot??'null');
  if (storedProfileNeedsReview(record.scopeFlags)) return NextResponse.json({revision:revision(record.calculationSnapshot),facts:snapshot?.facts??null,checkoutCents:null,report:null,reviewed:false},{headers:{'Cache-Control':'no-store'}});
  return NextResponse.json({revision:revision(record.calculationSnapshot),facts:snapshot?.facts??null,checkoutCents:checkout(record),
    legacy:!!snapshot&&!snapshot.facts,report:visibleReport(record.status,snapshot?.report??null), reviewed:snapshot?.reviewed===true},{headers:{'Cache-Control':'no-store'}});
}
export async function POST(req:NextRequest) {
  const userId=await sessionUser(req);
  if(!userId) return error('Sign in first.',401);
  const body=await req.json().catch(()=>null);
  if(typeof body?.taxYearId!=='string') return error('Choose an assessment.',400);
  const record=await prisma.taxYear.findFirst({where:{id:body.taxYearId,userId},include:{transactions:true}});
  if(!record) return error('Assessment not found.',404);
  if (storedProfileNeedsReview(record.scopeFlags)) return error('Your tax profile includes business, residency or other income scenarios that require specialist review. No estimate is available for these inputs.', 422);
  if(record.lockedAt) return error('This historical assessment is closed.',409);
  if(!(record.assessmentYear in rules)) return error('Rules for this year need verification.',422);
  const parsed=factsSchema.safeParse(body.facts);
  if(!parsed.success) return error(parsed.error.issues.map(i=>i.path.join('.')+' '+i.message).join('; ').slice(0,600),422);
  if(body.revision!==revision(record.calculationSnapshot)) return error('Assessment changed. Reopen the review before saving.',409);
  if (body.reviewed === true && record.status !== 'PAID_UNLOCKED') return error('Unlock this assessment to review filing fields.',403);
  if (record.paymentRef && record.status !== 'PAID_UNLOCKED') return error('Wait for payment confirmation before editing this assessment.',409);
  const facts=parsed.data;
  const linked=[...facts.excludedTransactions,...facts.expenses.flatMap(e=>e.transactionId?[e.transactionId]:[])];
  if(linked.some(id=>!record.transactions.some(t=>t.id===id))) return error('Review the payment links for this assessment.',422);
  const report=assess(record.assessmentYear as Year,facts,record.transactions);
  if(body.reviewed===true && (report.issues.length || !Object.keys(report.fields).length)) return error('Resolve issues and review available filing fields first.',422);
  const previous=JSON.parse(record.calculationSnapshot??'null');
  const snapshot=JSON.stringify({facts,report,reviewed:body.reviewed===true,legacy:previous?.facts?previous.legacy:previous});
  const saved=await prisma.taxYear.updateMany({where:{id:record.id,userId,lockedAt:null,status:record.status,paymentRef:record.paymentRef,updatedAt:record.updatedAt},data:{calculationSnapshot:snapshot}});
  if(saved.count!==1) return error('Assessment changed. Reopen review.',409);
  return NextResponse.json({revision:revision(snapshot),report:visibleReport(record.status,report),reviewed:body.reviewed===true,checkoutCents:checkout({...record,calculationSnapshot:snapshot})});
}
