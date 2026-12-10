import { z } from 'zod';

export const sources = {
  rates: 'https://www.sars.gov.za/tax-rates/income-tax/rates-of-tax-for-individuals/',
  monthly: 'https://www.sars.gov.za/tax-rates/medical-tax-credit-rates/',
  medical: 'https://www.sars.gov.za/wp-content/uploads/Ops/Guides/Legal-Pub-Guide-IT07-Guide-on-the-Determination-of-Medical-Tax-Credits.pdf',
  form: 'https://www.sars.gov.za/wp-content/uploads/Ops/Guides/IT-AE-36-G05-Comprehensive-Guide-to-the-ITR12-Income-Tax-Return-for-Individuals-External-Guide.pdf',
  filing: 'https://www.sars.gov.za/types-of-tax/personal-income-tax/filing-season/',
  legislation: 'https://www.gov.za/documents/income-tax-act-29-may-1962-0000',
  foreign: 'https://www.sars.gov.za/legal-counsel/interpretation-rulings/interpretation-notes/in-1-20/',
};
export const version = 'ZA-ITR12-2026-12-10.1';
// SARS lists unchanged individual rates and medical credits from 2024 through 2026.
const rates2024 = { bands: [237100,370500,512800,673000,857900,1817000], rebates: [17235,9444,3145], monthly: [364,246], retirementCap: 350000 };
export const rules = {
  2024: { ...rates2024, form: false },
  2025: { ...rates2024, form: false },
  2026: { ...rates2024, form: true },
  2027: { bands: [245100,383100,530200,695800,887000,1878600], rebates: [17820,9765,3249], monthly: [376,254], retirementCap: 430000, form: false },
};
export function currentAssessmentYear(now = new Date()) {
  const [year, month] = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Johannesburg', year: 'numeric', month: 'numeric',
  }).formatToParts(now).filter(part => part.type === 'year' || part.type === 'month')
    .reduce<[number, number]>((result, part) => {
      result[part.type === 'year' ? 0 : 1] = Number(part.value);
      return result;
    }, [0, 0]);
  return year + (month >= 3 ? 1 : 0);
}

export function selectableAssessmentYears(now?: Date) {
  const current = currentAssessmentYear(now);
  return [current, current - 1, current - 2, current - 3].filter(year => Object.hasOwn(rules, year));
}

function lastFebruaryDay(year: number) {
  return new Date(Date.UTC(year, 2, 0)).getUTCDate();
}

const amount = z.number().finite().nonnegative().max(1e12).multipleOf(0.01);
const date = z.string().date();
const reference = z.string().trim().min(1).max(100);
export const expenseSchema = z.object({
  reference, paidDate: date, beneficiary: reference, taxpayerPaid: z.boolean(),
  qualifying: z.boolean(), amount, reimbursed: amount, recoverable: amount,
  submitted: z.boolean(), onCertificate: z.boolean(), kind: z.enum(['ordinary','impairment','disability']),
  transactionId: z.string().optional(),
}).refine(e => e.reimbursed + e.recoverable <= e.amount, 'Recoveries exceed the expense.');
export const factsSchema = z.object({
  dob: date, period: z.enum(['full','residency change','death or estate','other short period','unknown']),
  disability: z.enum(['none','confirmed','unconfirmed']), scheme: z.enum(['none','covered']),
  coverage: z.array(z.object({month:z.number().int().min(0).max(11), beneficiaries:z.array(reference).min(1).max(100),
    paid:amount, total:amount.positive()})).max(12),
  expenses: z.array(expenseSchema).max(500), excludedTransactions: z.array(reference).max(500),
  salary:amount, paye:amount, provisional:amount, retirement:amount, donations:amount, interest:amount,
  payrollMtc:amount, foreign:z.boolean(), otherIncome:z.boolean(), reconciled:z.boolean(),
  assessment:z.enum(['none','correct','incorrect','unknown']), taxpayerType:z.enum(['provisional','non-provisional']),
  noticeDate:date.optional(),
  foreignItem:z.object({country:reference,certificate:reference,netIncome:amount.positive(),tax:amount,
    simple:z.boolean()}).optional(),
  filingState:z.enum(['preparation','taxpayer review','submission confirmed by taxpayer','ITA34 received','settlement confirmed by taxpayer']).optional(),
  filingEvidence:z.string().trim().max(100).optional(),
}).superRefine((f,ctx)=>{
  function issue(message:string){ctx.addIssue({code:'custom',message});}
  if(new Set(f.coverage.map(m=>m.month)).size!==f.coverage.length) issue('Duplicate coverage month.');
  if(f.scheme==='none' && f.coverage.length) issue('Remove coverage rows or select scheme coverage.');
  if(f.coverage.some(m=>m.paid>m.total || new Set(m.beneficiaries).size!==m.beneficiaries.length)) issue('Check monthly payments and beneficiaries.');
  if(f.filingState && !['preparation','taxpayer review'].includes(f.filingState) && !f.filingEvidence) issue('Enter the SARS notice or payment evidence reference for this filing state.');
  const refs=f.expenses.map(e=>e.reference.trim().toLowerCase());
  if(new Set(refs).size!==refs.length) issue('Use a single record for each invoice/payment reference.');
  const links=[...f.excludedTransactions,...f.expenses.flatMap(e=>e.transactionId?[e.transactionId]:[])];
  if(new Set(links).size!==links.length) issue('A bank payment can only be reconciled once.');
});
export type Facts=z.infer<typeof factsSchema>;
export type MedicalRow={id:string;sarsCode:string;description:string;amount:number;txDate:string};
export type Year=keyof typeof rules;
const money=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
export function assess(year:Year,f:Facts,transactions:MedicalRow[]) {
  const r=rules[year];
  const end=year+'-02-'+lastFebruaryDay(year), start=(year-1)+'-03-01';
  const age=year-Number(f.dob.slice(0,4))-(f.dob.slice(5)>end.slice(5)?1:0);
  const issues:string[]=[];
  if(age<0 || age>120) issues.push('Confirm date of birth at assessment year-end.');
  if(f.period!=='full') issues.push('Confirm the SARS assessment dates and which taxpayer earned each amount. A practitioner must review shortened periods, residency changes and estate allocations.');
  const simpleForeign=f.foreign && f.foreignItem?.simple && f.period==='full' && !f.retirement && !f.donations;
  if(f.foreign && !simpleForeign) issues.push('Section 6quat review: reconcile foreign income included in SA, country, tax proved payable, treaty recovery, currency conversion and the SA limitation with a practitioner.');
  if(f.otherIncome) issues.push('Reconcile other income, losses, lump sums or deductions with a practitioner before using a final balance.');
  if(!f.reconciled) issues.push('Reconcile income, PAYE, medical, retirement and investment certificates and donation receipts. Ask the issuer to correct prefilled differences, then refresh SARS data.');
  if(f.disability==='unconfirmed') issues.push('Confirm a current ITR-DD for the taxpayer, spouse or child before applying disability relief.');
  if(f.scheme==='covered' && !f.coverage.length) issues.push('Enter the months paid from the scheme certificate.');
  const candidates=transactions.filter(t=>['4020','4034','4022','4023'].includes(t.sarsCode));
  for(const t of candidates) if(!f.expenses.some(e=>e.transactionId===t.id) && !f.excludedTransactions.includes(t.id)) issues.push('Reconcile the medical ledger item dated '+t.txDate+' for R'+t.amount.toFixed(2)+'.');
  const fields:Record<string,{amount:number;references:string[];source:string}>={};
  let qualifying=0;
  for(const e of f.expenses){
    if(e.paidDate<start || e.paidDate>end || !e.qualifying || !e.taxpayerPaid) continue;
    if(e.kind==='ordinary' && e.submitted!==e.onCertificate){issues.push('Reconcile certificate status for '+e.reference+'.');continue;}
    if(e.kind==='disability' && f.disability!=='confirmed'){issues.push('Confirm disability evidence for '+e.reference+'.');continue;}
    const code=e.kind==='disability'?'4023':e.kind==='impairment'?'4022':e.onCertificate?'4020':'4034';
    const net=money(e.amount-e.reimbursed-e.recoverable);
    qualifying+=net;
    const field=fields[code]??={amount:0,references:[],source:sources.form};
    field.amount=money(field.amount+net); field.references.push(e.reference);
  }
  const contributions=f.coverage.reduce((n,m)=>n+m.paid,0);
  const mtc=money(f.coverage.reduce((n,m)=>n+(Math.min(2,m.beneficiaries.length)*r.monthly[0]+Math.max(0,m.beneficiaries.length-2)*r.monthly[1])*m.paid/m.total,0));
  const taxableInterest=Math.max(0,f.interest-(age>=65?34500:23800));
  const foreignIncome=simpleForeign ? f.foreignItem!.netIncome : 0;
  const beforeDeductions=f.salary+taxableInterest+foreignIncome;
  const retirement=money(Math.min(f.retirement,r.retirementCap,0.275*beforeDeductions,beforeDeductions));
  const donations=money(Math.min(f.donations,0.1*(beforeDeductions-retirement)));
  const taxableIncome=money(beforeDeductions-retirement-donations);
  let lower=0,normal=0;
  [...r.bands,Infinity].forEach((upper,i)=>{normal+=Math.max(0,Math.min(upper,taxableIncome)-lower)*[.18,.26,.31,.36,.39,.41,.45][i];lower=upper;});
  const ageRebate=r.rebates[0]+(age>=65?r.rebates[1]:0)+(age>=75?r.rebates[2]:0);
  const enhanced=age>=65 || f.disability==='confirmed';
  const excess=Math.max(0,contributions-(enhanced?3:4)*mtc);
  const amtc=money(enhanced ? .333*(excess+qualifying):.25*Math.max(0,excess+qualifying-.075*taxableIncome));
  const beforeForeign=money(Math.max(0,money(normal)-ageRebate-mtc-amtc));
  const foreignLimit=taxableIncome>0 ? money(normal*foreignIncome/taxableIncome) : 0;
  const foreignCredit=simpleForeign ? Math.min(beforeForeign,foreignLimit,f.foreignItem!.tax) : 0;
  const liability=issues.length?null:money(beforeForeign-foreignCredit);
  const balance=liability===null?null:money(f.paye+f.provisional-liability);
  return {year,version,verified:'2026-12-08',sources,issues,age,foreignLimit,foreignCredit:f.foreign&&!simpleForeign?null:foreignCredit,retirement,donations,taxableIncome,normalTax:money(normal),
    ageRebate:f.period==='full'&&age>=0&&age<=120?ageRebate:null,mtc,qualifying:money(qualifying),amtc:issues.length?null:amtc,
    payrollMtc:f.payrollMtc,paye:f.paye,provisional:f.provisional,liability,balance,
    fields:r.form && !issues.length && f.assessment!=='correct' && f.assessment!=='unknown'?fields:{},
    guidance:!r.form?(year > 2026 ? year+' estimate only. Filing dates and final field mappings await verification.' : 'Historical estimate. Check your assessment notice and verify available filing, correction or objection options with SARS.'):
      f.assessment==='correct'?'Review your ITA34. If the auto-assessment is complete and correct, no further acceptance is required.':
      f.assessment==='unknown'?'Check SARS correspondence for an ITA34 before preparing your filing.':
      f.assessment==='incorrect'?'Check the deadline on your ITA34'+(f.noticeDate?' dated '+f.noticeDate:'')+'. Edit your original ITR12 or request an extension with reasons. Verify the later applicable deadline for a late-issued assessment.':
      'Review the ITR12 on SARS eFiling. Ordinary filing deadline: '+(f.taxpayerType==='provisional'?'22 January 2027.':'23 October 2026.'),
  };
}
export type Assessment=ReturnType<typeof assess>;
