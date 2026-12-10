import { z } from 'zod';

export const profileSchema = z.object({
  employment: z.enum(['unknown', 'employed', 'self-employed', 'company', 'retired', 'not-employed']),
  residency: z.enum(['unknown', 'resident', 'non-resident', 'changed']),
  additionalIncome: z.array(z.enum(['rental', 'investment', 'foreign', 'trade', 'capital-gain', 'other'])).max(6),
  documents: z.array(z.enum(['retirement', 'medical', 'travel', 'donations', 'previous-return', 'auto-assessment'])).max(6),
});
export type TaxProfile = z.infer<typeof profileSchema>;
export const blankProfile: TaxProfile = { employment: 'unknown', residency: 'unknown', additionalIncome: [], documents: [] };

export function profileChecklist(profile: TaxProfile) {
  const items = new Set<string>(['Bank statements covering the selected assessment year']);
  if (profile.employment === 'employed') items.add('IRP5 / IT3(a) and payslips');
  if (['self-employed', 'company'].includes(profile.employment) || profile.additionalIncome.includes('trade')) {
    ['Business income records and invoices', 'Business expense receipts and financial statements', 'Provisional tax payment records'].forEach(v => items.add(v));
  }
  if (profile.employment === 'retired') items.add('Pension or annuity tax certificates');
  const incomeDocs = { rental: 'Rental agreements, income and expense records', investment: 'IT3 certificates and investment statements', foreign: 'Foreign income and tax certificates, exchange-rate evidence', trade: 'Business income and expense records', 'capital-gain': 'Acquisition and disposal records and base-cost evidence', other: 'Supporting evidence for additional income' };
  for (const item of profile.additionalIncome) items.add(incomeDocs[item]);
  const supportingDocs = { retirement: 'Retirement contribution certificate (IT3(f))', medical: 'Medical scheme certificate and qualifying receipts', travel: 'Travel logbook and allowance details', donations: 'Section 18A donation receipts', 'previous-return': 'Previous ITR12 and ITA34 notices', 'auto-assessment': 'SARS auto-assessment notice (ITA34)' };
  for (const item of profile.documents) items.add(supportingDocs[item]);
  if (profile.residency !== 'resident' && profile.residency !== 'unknown') items.add('Tax residency and relevant assessment-period evidence');
  return [...items];
}

export function profileNeedsReview(profile: TaxProfile) {
  return ['self-employed', 'company'].includes(profile.employment)
    || ['non-resident', 'changed'].includes(profile.residency)
    || profile.additionalIncome.some(v => ['rental', 'trade', 'capital-gain', 'other'].includes(v));
}

export function storedProfileNeedsReview(scopeFlags: string) {
  try {
    const parsed = profileSchema.safeParse(JSON.parse(scopeFlags).profile);
    return parsed.success && profileNeedsReview(parsed.data);
  } catch { return false; }
}
