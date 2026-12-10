'use client';
import { useEffect, useState } from 'react';
import { type Assessment, type Facts, type MedicalRow, sources } from '@/lib/assessment';

const blank:Facts={dob:'',period:'unknown',disability:'none',scheme:'none',coverage:[],expenses:[],excludedTransactions:[],
  salary:0,paye:0,provisional:0,retirement:0,donations:0,interest:0,payrollMtc:0,foreign:false,otherIncome:false,reconciled:false,
  assessment:'unknown',taxpayerType:'non-provisional'};
const months=['March','April','May','June','July','August','September','October','November','December','January','February'];
const amounts={salary:'IRP5 taxable remuneration including benefits',paye:'PAYE withheld',provisional:'Provisional tax paid',retirement:'Certified retirement contributions (section 11F)',donations:'Section 18A receipted donations',interest:'Local taxable-account interest before exemption',payrollMtc:'Section 6A credit already reflected through payroll'};
const currency=(amount:number|null)=>amount===null?'Pending review':new Intl.NumberFormat('en-ZA',{style:'currency',currency:'ZAR'}).format(amount);
type VisibleReport = Pick<Assessment, 'year' | 'version' | 'balance' | 'issues' | 'guidance'> | Assessment;
type Expense=Facts['expenses'][number];
export default function AssessmentReview({id,year,rows,auto}:{id:string;year:number;rows:MedicalRow[];auto:Facts['assessment']}) {
  const [facts,setFacts]=useState<Facts>({...blank,assessment:auto});
  const [revision,setRevision]=useState('');
  const [report,setReport]=useState<VisibleReport|null>(null);
  const [checkoutCents, setCheckoutCents] = useState<number | null>(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const endpoint='/api/tax/calculate';
  useEffect(()=>{
    let active=true;
    fetch(endpoint+'?taxYearId='+encodeURIComponent(id),{cache:'no-store'}).then(async res=>{
      const data=await res.json(); if(!res.ok) throw Error(data.error);
      if(active){setCheckoutCents(data.checkoutCents);setRevision(data.revision);if(data.facts)setFacts(data.facts);setReport(data.report ?? null);
        if(data.legacy)setMessage('A historical calculation is preserved. Confirm evidence before recalculating.');}
    }).catch(e=>{if(active)setMessage(e.message);});
    return ()=>{active=false;};
  },[id]);
  function update<K extends keyof Facts>(key:K,value:Facts[K]){
    setFacts(f=>({...f,[key]:value}));setReport(null);setMessage('');
  }
  function expense(index:number,patch:Partial<Expense>){update('expenses',facts.expenses.map((e,i)=>i===index?{...e,...patch}:e));}
  function addExpense(t?:MedicalRow){update('expenses',[...facts.expenses,{reference:'',paidDate:t?.txDate??'',beneficiary:'',amount:t?.amount??0,
    taxpayerPaid:false,qualifying:false,reimbursed:0,recoverable:0,submitted:false,onCertificate:false,kind:'ordinary',transactionId:t?.id}]);}
  async function save(reviewed:boolean){
    setBusy(true);setMessage('');
    try{
      const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({taxYearId:id,revision,facts,reviewed})});
      const data=await res.json();if(!res.ok) throw Error(data.error);
      setCheckoutCents(data.checkoutCents);setRevision(data.revision);setReport(data.report);
      if(reviewed) setMessage('Filing fields reviewed. Compare these figures with SARS eFiling before entering them manually.');
    }catch(e){setMessage(e instanceof Error?e.message:'Could not save assessment.');}finally{setBusy(false);}
  }
  function downloadReport(report: Assessment) {
    const file = new Blob([JSON.stringify({ ...report, evidence: facts }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'etaxoptimize-' + report.year + '-report.json';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function openCheckout() {
    setBusy(true);
    try {
      const response = await fetch('/api/paygate/initiate', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({taxYearId:id}) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      const form = document.createElement('form');
      form.method = 'POST';
      form.action = data.checkoutEndpoint;
      for (const key of ['PAY_REQUEST_ID', 'CHECKSUM']) {
        const input = document.createElement('input');
        input.type = 'hidden'; input.name = key; input.value = data.fields[key];
        form.appendChild(input);
      }
      document.body.appendChild(form);
      form.submit();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Checkout could not start.');
      setBusy(false);
    }
  }
  return <section className="assessment bg-white p-6 rounded space-y-5">
    <h2 className="text-xl font-bold">{year} assessment review</h2>
    <p>Reconcile your IRP5, investment and medical certificates with SARS. Ask the issuer to correct discrepancies and refresh your third-party data in eFiling.</p>
    <fieldset disabled={busy} className="space-y-4">
    <label>Auto-assessment <select value={facts.assessment} onChange={e=>update('assessment',e.target.value as Facts['assessment'])}>
      {['unknown','none','correct','incorrect'].map(v=><option key={v}>{v}</option>)}</select></label>
    {facts.assessment==='incorrect' && <label>ITA34 notice date <input type="date" value={facts.noticeDate??''} onChange={e=>update('noticeDate',e.target.value||undefined)}/></label>}
    <label>Taxpayer type <select value={facts.taxpayerType} onChange={e=>update('taxpayerType',e.target.value as Facts['taxpayerType'])}><option>non-provisional</option><option>provisional</option></select></label>
    <label>Date of birth <input type="date" value={facts.dob} onChange={e=>update('dob',e.target.value)}/></label>
    <label>Assessment period <select value={facts.period} onChange={e=>update('period',e.target.value as Facts['period'])}>{['unknown','full','residency change','death or estate','other short period'].map(v=><option key={v}>{v}</option>)}</select></label>
    <p>A short employment period alone can still be a full tax year.</p>
    {Object.entries(amounts).map(([key,label])=><label key={key}>{label} (R) <input type="number" min="0" step=".01" value={facts[key as keyof typeof amounts]} onChange={e=>update(key as keyof typeof amounts,Number(e.target.value))}/></label>)}
    <label><input type="checkbox" checked={facts.foreign} onChange={e=>update('foreign',e.target.checked)}/> Foreign income or foreign tax credit</label>
    {facts.foreign && <fieldset><legend>Section 6quat evidence</legend><p>Enter a single fully taxable foreign-source income item, already converted to rand. Exclude it from the local income fields.</p>
      {(['country','certificate','netIncome','tax'] as const).map(k=><label key={k}>{{country:'Foreign jurisdiction',certificate:'Assessment or withholding certificate and exchange-rate reference',netIncome:'Net foreign taxable income (R)',tax:'Final irrecoverable foreign income tax payable (R)'}[k]}
        <input type={k==='tax'||k==='netIncome'?'number':'text'} value={facts.foreignItem?.[k]??''} onChange={e=>update('foreignItem',{country:'',certificate:'',netIncome:0,tax:0,simple:false,...facts.foreignItem,[k]:k==='tax'||k==='netIncome'?Number(e.target.value):e.target.value})}/></label>)}
      <label><input type="checkbox" checked={facts.foreignItem?.simple??false} onChange={e=>update('foreignItem',{country:'',certificate:'',netIncome:0,tax:0,...facts.foreignItem,simple:e.target.checked})}/> Full-year SA resident; source, year, inclusion, conversion and treaty recovery checked. No exemption, foreign capital gain, trust, prior credit, refund or dispute.</label></fieldset>}
    <label><input type="checkbox" checked={facts.otherIncome} onChange={e=>update('otherIncome',e.target.checked)}/> Other income, trade, losses, lump sums or deductions beyond these fields</label>
    <label>Qualifying disability of taxpayer, spouse or child <select value={facts.disability} onChange={e=>update('disability',e.target.value as Facts['disability'])}>
      <option value="none">None</option><option value="confirmed">Confirmed by current ITR-DD</option><option value="unconfirmed">Requires verification</option></select></label>
    <label>Medical scheme <select value={facts.scheme} onChange={e=>update('scheme',e.target.value as Facts['scheme'])}><option value="none">No qualifying contributions</option><option value="covered">Contributions paid</option></select></label>
    {facts.scheme==='covered' && <fieldset><legend>Coverage by paid month</legend><p>Enter beneficiary labels, your paid or deemed-paid amount, and the total payable by all payers.</p>
      {months.map((name,month)=>{const row=facts.coverage.find(m=>m.month===month);
        function patch(change:Partial<Facts['coverage'][number]>){update('coverage',facts.coverage.map(m=>m.month===month?{...m,...change}:m));}
        return <div key={name}><label><input type="checkbox" checked={!!row} onChange={e=>update('coverage',e.target.checked?[...facts.coverage,{month,beneficiaries:['Self'],paid:0,total:0}]:facts.coverage.filter(m=>m.month!==month))}/>{name}</label>
        {row && <><label>Beneficiaries (comma separated) <input value={row.beneficiaries.join(',')} onChange={e=>patch({beneficiaries:e.target.value.split(',')})}/></label>
        {(['paid','total'] as const).map(k=><label key={k}>{k==='paid'?'Your contribution':'Total payable'} (R) <input type="number" min="0" step=".01" value={row[k]} onChange={e=>patch({[k]:Number(e.target.value)})}/></label>)}</>}</div>;})}</fieldset>}
    <h3>Medical expense evidence</h3>
    {rows.filter(t=>['4020','4034','4022','4023'].includes(t.sarsCode)&&!facts.expenses.some(e=>e.transactionId===t.id)).map(t=><div key={t.id}>{t.description} · {t.txDate} · {currency(t.amount)}
      <label><input type="checkbox" checked={facts.excludedTransactions.includes(t.id)} onChange={e=>update('excludedTransactions',e.target.checked?[...facts.excludedTransactions,t.id]:facts.excludedTransactions.filter(v=>v!==t.id))}/> Exclude from claim</label>
      {!facts.excludedTransactions.includes(t.id)&&<button onClick={()=>addExpense(t)}>Reconcile payment</button>}</div>)}
    {facts.expenses.map((e,i)=><fieldset key={i}><legend>Expense {i+1}</legend>
      {(['reference','beneficiary','paidDate'] as const).map(k=><label key={k}>{k==='paidDate'?'Payment date':k==='reference'?'Unique invoice/payment reference':'Beneficiary'} <input type={k==='paidDate'?'date':'text'} value={e[k]} onChange={v=>expense(i,{[k]:v.target.value})}/></label>)}
      {(['amount','reimbursed','recoverable'] as const).map(k=><label key={k}>{k} (R) <input type="number" min="0" step=".01" value={e[k]} onChange={v=>expense(i,{[k]:Number(v.target.value)})}/></label>)}
      <label>Expense category <select value={e.kind} onChange={v=>expense(i,{kind:v.target.value as Expense['kind']})}><option>ordinary</option><option>impairment</option><option>disability</option></select></label>
      {([['taxpayerPaid','I paid'],['qualifying','Eligibility verified against SARS criteria'],['submitted','Claimed from scheme'],['onCertificate','Shown on certificate']] as const).map(([k,label])=><label key={k}><input type="checkbox" checked={e[k]} onChange={v=>expense(i,{[k]:v.target.checked})}/> {label}</label>)}
      <button onClick={()=>update('expenses',facts.expenses.filter((_,n)=>n!==i))}>Remove expense</button></fieldset>)}
    <button onClick={()=>addExpense()}>Add medical expense</button>
    <label><input type="checkbox" checked={facts.reconciled} onChange={e=>update('reconciled',e.target.checked)}/> I reconciled the figures against certificates, receipts, recoveries and payments for this year.</label>
    <label>SARS filing status <select value={facts.filingState??'preparation'} onChange={e=>update('filingState',e.target.value as Facts['filingState'])}>{['preparation','taxpayer review','submission confirmed by taxpayer','ITA34 received','settlement confirmed by taxpayer'].map(v=><option key={v}>{v}</option>)}</select></label>
    {facts.filingState && !['preparation','taxpayer review'].includes(facts.filingState) && <label>SARS confirmation reference <input value={facts.filingEvidence??''} onChange={e=>update('filingEvidence',e.target.value)}/></label>}
    <button disabled={!revision} onClick={()=>save(false)}>Save and calculate</button></fieldset>
    {message&&<p role="status">{message}</p>}
    {report&&<section aria-label="Assessment result"><h3>{year} calculation</h3>
      <p>{report.guidance} <a href={sources.filing}>SARS filing guidance</a></p>
      {report.issues.map((issue,i)=><p key={i}>Review required · {issue}</p>)}
      {'fields' in report && <>{Object.entries({'Section 11F deduction':report.retirement,'Section 18A deduction':report.donations,'Taxable income in reviewed inputs':report.taxableIncome,'Normal tax on these inputs':report.normalTax,'Section 6 age rebate':report.ageRebate,'Section 6A annual medical credit':report.mtc,'Payroll medical credit already reflected (reference only)':report.payrollMtc,'Qualifying medical expenses':report.qualifying,'Section 6B credit':report.amtc,'Section 6quat credit':report.foreignCredit,'Final liability':report.liability,'PAYE':report.paye,'Provisional payments':report.provisional,}).map(([label,n])=><p key={label}>{label}: {currency(n)}</p>)}
      <p>Rule {report.version} · <a href={sources.rates}>Age rebates and bands</a> · <a href={sources.monthly}>Monthly credits</a> · <a href={sources.medical}>Medical eligibility</a></p>
      {Object.entries(report.fields).map(([code,f])=><p key={code}>{code} · {currency(f.amount)} · {f.references.join(', ')} · <a href={f.source}>ITR12 field guide</a></p>)}
      <button type="button" onClick={() => downloadReport(report)}>Download calculation report (JSON)</button>
      {!!Object.keys(report.fields).length&&<button disabled={busy} onClick={()=>save(true)}>Confirm reviewed filing fields</button>}</>}
      {checkoutCents !== null && <button disabled={busy} onClick={openCheckout}>Pay assessment fee of {currency(checkoutCents / 100)} with PayGate</button>}
      <p>Estimated refund (+) or payable (−) {currency(report.balance)}</p>
    </section>}
  </section>;
}
