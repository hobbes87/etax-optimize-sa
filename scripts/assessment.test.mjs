import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, factsSchema, selectableAssessmentYears } from '../src/lib/assessment.ts';
const base={dob:'1990-01-01',period:'full',disability:'none',scheme:'none',coverage:[],expenses:[],excludedTransactions:[],
  salary:300000,paye:0,provisional:0,retirement:0,donations:0,interest:0,payrollMtc:0,foreign:false,otherIncome:false,reconciled:true,assessment:'none',taxpayerType:'non-provisional'};
const payment={reference:'A',paidDate:'2026-02-01',beneficiary:'Self',amount:1000,reimbursed:700,recoverable:0,taxpayerPaid:true,qualifying:true,submitted:true,onCertificate:true,kind:'ordinary'};
const month=(i,count,paid=1000,total=1000)=>({month:i,beneficiaries:Array.from({length:count},(_,j)=>'Person '+j),paid,total});
function run(patch={},year=2026,rows=[]){return assess(year,factsSchema.parse({...base,...patch}),rows);}
test('year-end ages and legal periods',()=>{
  for(const [dob,expected] of [['1958-02-28',26679],['1961-02-28',26679],['1961-03-01',17235],['1951-02-28',29824],['1951-03-01',26679]])
    assert.equal(run({dob}).ageRebate,expected);
  assert.equal(run({period:'residency change'}).ageRebate,null);
  assert.equal(run({period:'unknown'}).balance,null);
});
test('monthly beneficiaries and contribution share',()=>{
  const coverage=Array.from({length:6},(_,i)=>month(i,2));
  assert.equal(run({scheme:'covered',coverage}).mtc,4368);
  assert.equal(run({scheme:'covered',coverage:[month(0,1),month(1,2,500,1000)]}).mtc,728);
});
test('payment evidence, year, fields, exclusions and duplicate prevention',()=>{
  assert.equal(run({expenses:[payment]}).fields['4020'].amount,300);
  assert.equal(run({expenses:[{...payment,onCertificate:false,submitted:false}]}).fields['4034'].amount,300);
  assert.equal(run({expenses:[{...payment,paidDate:'2026-03-01'}]}).qualifying,0);
  assert.equal(run({expenses:[{...payment,paidDate:'2026-03-01'}]},2027).qualifying,300);
  assert.equal(factsSchema.safeParse({...base,expenses:[payment,payment]}).success,false);
  assert.equal(run({},2026,[{id:'rx',sarsCode:'4020',txDate:'2026-02-02',amount:100}]).balance,null);
  assert.deepEqual(run({expenses:[payment],foreign:true}).fields,{});
});
test('section 6B without a scheme, income floor and excess-contribution floor',()=>{
  assert.equal(run({dob:'1950-01-01',expenses:[payment]}).amtc,99.9);
  assert.equal(run({disability:'confirmed',expenses:[payment]}).amtc,99.9);
  assert.equal(run({salary:4000,expenses:[payment]}).amtc,0);
  assert.equal(run({salary:0,expenses:[payment]}).amtc,75);
  assert.equal(run({dob:'1950-01-01',scheme:'covered',coverage:[month(0,2,200,200)],expenses:[payment]}).amtc,99.9);
});
test('SARS medical guide Issue 18, example 19',()=>{
  const coverage=Array.from({length:12},(_,i)=>month(i,5,i===11?11916.63:11916.67,i===11?11916.63:11916.67));
  const r=run({salary:1042000,paye:291870,scheme:'covered',coverage,expenses:[{...payment,amount:24866,reimbursed:0}]});
  assert.equal(r.normalTax,326739);assert.equal(r.mtc,17592);
  assert.equal(r.amtc,4837);assert.equal(r.liability,287075);assert.equal(r.balance,4795);
});
test('form availability is independent of rates and notice status',()=>{
  assert.equal(run({expenses:[payment],assessment:'correct'}).fields['4020'],undefined);
  assert.deepEqual(run({},2027).fields,{});
});

test('historical estimates and South African year rollover', () => {
  assert.deepEqual(selectableAssessmentYears(new Date('2027-02-28T21:59:59Z')), [2027, 2026, 2025, 2024]);
  assert.deepEqual(selectableAssessmentYears(new Date('2027-02-28T22:00:00Z')), [2027, 2026, 2025]);
  const leapDay = { ...payment, paidDate: '2024-02-29' };
  const historical = run({ dob: '1959-02-28', expenses: [leapDay] }, 2024);
  assert.equal(historical.ageRebate, 26679);
  assert.equal(historical.qualifying, 300);
  assert.deepEqual(historical.fields, {});
  assert.equal(run({}, 2025).normalTax, 59032);
});
