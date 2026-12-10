'use client';
import { useEffect, useRef, useState } from 'react';
import { blankProfile, profileChecklist, profileNeedsReview, type TaxProfile } from '@/lib/tax-profile';

const income = [['rental', 'Rental income'], ['investment', 'Investment / interest income'], ['foreign', 'Foreign income'], ['trade', 'Business or side income'], ['capital-gain', 'Asset disposals'], ['other', 'Other income']] as const;
const documents = [['retirement', 'Retirement contributions'], ['medical', 'Medical scheme or expenses'], ['travel', 'Travel allowance / business travel'], ['donations', 'Qualifying donations'], ['previous-return', 'Previously filed return'], ['auto-assessment', 'SARS auto-assessment']] as const;

export default function TaxProfileForm({ id }: { id: string }) {
  const [profile, setProfile] = useState<TaxProfile>(blankProfile);
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState('Loading profile…');
  const queue = useRef<Promise<void>>(Promise.resolve());
  const active = useRef(true);
  const latest = useRef(0);
  const endpoint = '/api/taxyear/profile';
  useEffect(() => {
    active.current = true;
    fetch(endpoint + '?taxYearId=' + encodeURIComponent(id), { cache: 'no-store' }).then(async res => {
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      if (active.current) { setProfile(data.profile); setLoaded(true); setMessage('Profile loaded'); }
    }).catch(() => { if (active.current) setMessage('Could not load profile. Reopen the assessment to retry.'); });
    return () => { active.current = false; };
  }, [id]);
  function save(next: TaxProfile) {
    setProfile(next);
    setMessage('Saving profile…');
    const version = ++latest.current;
    queue.current = queue.current.catch(() => {}).then(async () => {
      if (version !== latest.current) return;
      const res = await fetch(endpoint, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ taxYearId: id, profile: next }) });
      if (!res.ok) throw Error('Could not save profile');
      if (active.current && version === latest.current) setMessage('Profile saved');
    }).catch(() => { if (active.current && version === latest.current) setMessage('Profile not saved. Select Retry save.'); });
  }
  return <section className="border rounded-lg bg-white mb-4 p-4 space-y-3">
    <h2 className="text-lg font-bold text-[#003B70]">My Tax Profile</h2>
    <p className="text-sm text-slate-600">Answer a few questions to identify documents you may need. This checklist is not a determination that a deduction applies.</p>
    <fieldset disabled={!loaded} className="space-y-3">
      <label className="block text-sm font-medium">How did you earn income?
        <select className="block w-full border rounded p-2" value={profile.employment} onChange={e => save({ ...profile, employment: e.target.value as TaxProfile['employment'] })}>
          <option value="unknown">Not sure yet</option><option value="employed">Employed</option><option value="self-employed">Self-employed / sole proprietor</option><option value="company">Incorporated business</option><option value="retired">Retired</option><option value="not-employed">Not employed</option>
        </select></label>
      <label className="block text-sm font-medium">Tax residency during this year
        <select className="block w-full border rounded p-2" value={profile.residency} onChange={e => save({ ...profile, residency: e.target.value as TaxProfile['residency'] })}>
          <option value="unknown">Not sure yet</option><option value="resident">South African tax resident</option><option value="non-resident">Non-resident</option><option value="changed">Residency changed</option>
        </select></label>
      <fieldset><legend className="font-medium text-sm">Did you have any of these income sources?</legend>
        {income.map(([key, label]) => <label key={key} className="block text-sm py-1"><input type="checkbox" checked={profile.additionalIncome.includes(key)} onChange={e => save({ ...profile, additionalIncome: e.target.checked ? [...profile.additionalIncome, key] : profile.additionalIncome.filter(v => v !== key) })}/> {label}</label>)}
      </fieldset>
      <fieldset><legend className="font-medium text-sm">What else applies?</legend>
        {documents.map(([key, label]) => <label key={key} className="block text-sm py-1"><input type="checkbox" checked={profile.documents.includes(key)} onChange={e => save({ ...profile, documents: e.target.checked ? [...profile.documents, key] : profile.documents.filter(v => v !== key) })}/> {label}</label>)}
      </fieldset>
      <button type="button" className="text-sm underline text-[#005DAA]" onClick={() => save(profile)}>Retry save</button>
    </fieldset>
    <p role="status" className="text-xs text-slate-600">{message}</p>
    <div className="bg-[#E8F2FA] rounded p-3">
      <h3 className="font-semibold text-sm">Your personalised document checklist</h3>
      <ul className="list-disc pl-5 text-sm space-y-1">{profileChecklist(profile).map(item => <li key={item}>{item}</li>)}</ul>
    </div>
    {profileNeedsReview(profile) && <p className="text-sm text-[#C62828]">This profile includes scenarios outside the available calculation engine. A specialist review is needed before estimating a balance.</p>}
    <p className="text-xs text-slate-600">Confirm all details in the assessment review. Business and complex tax cases may require a tax practitioner; checklist selections do not enter amounts or establish deductions.</p>
  </section>;
}
