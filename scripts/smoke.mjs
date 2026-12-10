import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const base = process.env.ETAX_TEST_URL ?? 'http://localhost:3000';
const dossier = randomUUID();
const password = 'Synthetic smoke test password';
const json = (request) => ({ method: 'POST', body: JSON.stringify(request), headers: { 'Content-Type': 'application/json' } });

async function call(path, options = {}, status = 200, cookie = '') {
  const response = await fetch(base + path, {
    ...options,
    headers: { ...options.headers, ...(cookie ? { Cookie: cookie } : {}) },
  });
  const data = await response.json();
  assert.equal(response.status, status, path + ' returned ' + JSON.stringify(data));
  return { data, response };
}

async function account(index) {
  const email = dossier + '-' + index + '@example.test';
  const phone = '082' + String(Math.floor(Math.random() * 10_000_000)).padStart(7, '0');
  const route = '/api/auth/otp';
  const { data } = await call(route, json({
    action: 'REQUEST_OTP', purpose: 'REGISTER', fullName: 'Synthetic Taxpayer', email, phone, password, popiaConsent: true,
  }));
  assert.match(data.sandboxOtp, /^\d{6}$/);
  const verification = { action: 'VERIFY_OTP', userId: data.userId, otp: data.sandboxOtp };
  await call(route, json({ ...verification, otp: data.sandboxOtp === '123456' ? '654321' : '123456' }), 401);
  const signedIn = await call(route, json(verification));
  await call(route, json(verification), 400);
  return { id: data.userId, cookie: signedIn.response.headers.get('set-cookie').split(';')[0], email };
}

const home = await fetch(base);
assert.equal(home.status, 200);
assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
assert.equal(home.headers.get('x-frame-options'), 'DENY');
assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
assert.match(await home.text(), /eTaxOptimize/);
await call('/api/taxyear', {}, 401);
const taxpayer = await account(1);
const stranger = await account(2);
await call('/api/auth/session', { method: 'DELETE', headers: { Origin: 'https://untrusted.example' } }, 403, taxpayer.cookie);
await call('/api/taxyear', { ...json({ openOnly: true, assessmentYear: 2026 }), headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-site' } }, 403, taxpayer.cookie);
assert.match((await call('/api/auth/session', {}, 200, taxpayer.cookie)).response.headers.get('cache-control'), /no-store/);
await call('/api/taxyear', { ...json({ openOnly: true, assessmentYear: 2026 }), headers: { 'Content-Type': 'application/json', Origin: base, 'Sec-Fetch-Site': 'same-origin' } }, 200, taxpayer.cookie);
await call('/api/auth/otp', json({ action: 'REQUEST_OTP', purpose: 'LOGIN', identifier: taxpayer.email, password: 'Incorrect password' }), 401);
const { data: login } = await call('/api/auth/otp', json({ action: 'REQUEST_OTP', purpose: 'LOGIN', identifier: taxpayer.email, password }));
const secondLogin = await call('/api/auth/otp', json({ action: 'VERIFY_OTP', userId: taxpayer.id, otp: login.sandboxOtp }));
const secondCookie = secondLogin.response.headers.get('set-cookie').split(';')[0];
const { data: { taxYear } } = await call('/api/taxyear', json({
  userId: stranger.id, assessmentYear: 2027, age: 35, scopeFlags: {},
}), 200, taxpayer.cookie);
assert.equal(taxYear.userId, taxpayer.id);
const profileUrl = '/api/taxyear/profile';
const profile = { employment: 'self-employed', residency: 'resident', additionalIncome: ['rental'], documents: ['retirement'] };
const profilePatch = { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ taxYearId: taxYear.id, profile }) };
await call(profileUrl, profilePatch, 404, stranger.cookie);
const profileSaved = await call(profileUrl, profilePatch, 200, taxpayer.cookie);
assert.ok(profileSaved.data.checklist.some(item => item.includes('Rental')));
assert.deepEqual((await call(profileUrl + '?taxYearId=' + taxYear.id, {}, 200, taxpayer.cookie)).data.profile, profile);
await call(profileUrl + '?taxYearId=' + taxYear.id, {}, 404, stranger.cookie);
const { data: strangerYears } = await call('/api/taxyear?userId=' + taxpayer.id, {}, 200, stranger.cookie);
assert.deepEqual(strangerYears.taxYears, []);

async function upload(category, body, filename, status = 200) {
  const form = new FormData();
  form.append('taxYearId', taxYear.id);
  form.append('docCategory', category);
  form.append('file', new Blob([body]), filename);
  return (await call('/api/documents/parse', { method: 'POST', body: form }, status, taxpayer.cookie)).data;
}
await upload('BANK_STATEMENT', 'invalid statement', 'bank.csv', 422);
const sheet = 'Date,Description,Amount\n2026-04-01,"Salary, ACME",25000\n2026-04-03,Internal transfer,500.00\n2026-04-04,Local interest,125.00';
const imported = await upload('BANK_STATEMENT', sheet, 'bank.csv');
assert.equal(imported.insertedTransactions, 3);
assert.equal((await upload('BANK_STATEMENT', sheet, 'bank.csv')).insertedTransactions, 0);
const pdf = await readFile(new URL('./fixtures/statement.pdf', import.meta.url));
const pdfResult = await upload('BANK_STATEMENT', pdf, 'statement.pdf');
assert.equal(pdfResult.insertedTransactions, 1);
assert.ok(pdfResult.transactions.some(row => row.sarsCode === '4201' && row.amount === 130));
await upload('BANK_STATEMENT', 'invalid PDF', 'invalid.pdf', 422);
const transfer = imported.transactions.find(record => record.description === 'Internal transfer');
assert.equal(transfer.sarsCode, '9999');
const clarify = json({ transactionId: transfer.id, sarsCode: '9999' });
await call('/api/transactions/clarify', clarify, 404, stranger.cookie);
assert.equal((await call('/api/transactions/clarify', clarify, 200, taxpayer.cookie)).data.transaction.clarifiedByUser, true);

const url = '/api/tax/calculate';
const ownerRead = await call(url+'?taxYearId='+taxYear.id, {}, 200, taxpayer.cookie);
await call(url+'?taxYearId='+taxYear.id, {}, 404, stranger.cookie);
const facts = { dob:'1990-01-01', period:'full', disability:'none', scheme:'none', coverage:[], expenses:[],
  excludedTransactions:[], salary:300000, paye:42000, provisional:0, retirement:0, donations:0, interest:125, payrollMtc:0,
  foreign:false, otherIncome:false, reconciled:true, assessment:'none', taxpayerType:'non-provisional' };
const calc = {taxYearId:taxYear.id, facts, revision:ownerRead.data.revision};
await call(url,json(calc),404,stranger.cookie);
await call(url,json(calc),422,taxpayer.cookie);
await call(profileUrl, { ...profilePatch, body: JSON.stringify({ taxYearId: taxYear.id, profile: { ...profile, employment: 'employed', additionalIncome: [] } }) }, 200, taxpayer.cookie);
const { data } = await call(url,json(calc),200,taxpayer.cookie);
assert.equal(data.report.liability, undefined);
assert.equal(data.report.balance,1428);
assert.equal(data.report.fields, undefined);
await call(url,json(calc),409,taxpayer.cookie);
const saved = await call(url+'?taxYearId='+taxYear.id, {}, 200, taxpayer.cookie);
assert.deepEqual(saved.data.facts,facts);
assert.equal(saved.data.report.version,data.report.version);
await upload('ITR12','Synthetic calculation summary','itr12.txt');
await upload('ITA34','Synthetic notice','ita34.txt');
await upload('ITSA','Synthetic statement','itsa.txt');
const years = await call('/api/taxyear',{},200,taxpayer.cookie);
assert.equal(years.data.taxYears[0].status,'DRAFT');
assert.equal(years.data.taxYears[0].calculationSnapshot, undefined);
assert.equal(years.data.taxYears[0].paymentRef, undefined);
assert.equal(saved.data.report.fields, undefined);
await call(url, json({ ...calc, revision: saved.data.revision, reviewed: true }), 403, taxpayer.cookie);
assert.equal(years.data.taxYears[0].lockedAt,null);
const older = await call('/api/taxyear', json({ openOnly: true, assessmentYear: 2026 }), 200, taxpayer.cookie);
const olderId = older.data.taxYear.id;
const olderReview = await call(url + '?taxYearId=' + olderId, {}, 200, taxpayer.cookie);
const olderResult = await call(url, json({ taxYearId: olderId, revision: olderReview.data.revision, facts }), 200, taxpayer.cookie);
assert.equal(olderResult.data.report.liability, undefined);
assert.equal(olderResult.data.report.balance, 203);
if (process.env.ETAX_TEST_PAYMENT === 'true') {
  // This fixture requires a dedicated, disposable sandbox database and merchant configuration.
  assert.match(base, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
  const { PrismaClient } = await import('@prisma/client');
  const db = new PrismaClient();
  const reference = dossier.replaceAll('-', '').slice(0, 20) + '-29900';
  const gatewayId = randomUUID();
  try {
    await db.taxYear.update({ where: { id: olderId }, data: { paymentRef: reference + '|' + gatewayId } });
    await call('/api/tax/calculate', json({ taxYearId: olderId, revision: olderResult.data.revision, facts }), 409, taxpayer.cookie);
    const returned = await fetch(base + '/api/paygate/return', { method: 'POST', redirect: 'manual' });
    assert.equal(returned.status, 303);
    const payment = {
      PAYGATE_ID: process.env.PAYGATE_ID,
      PAY_REQUEST_ID: gatewayId, REFERENCE: reference, TRANSACTION_STATUS: '1',
      RESULT_CODE: '990017', AUTH_CODE: 'TEST', CURRENCY: 'ZAR', AMOUNT: '29900',
      RESULT_DESC: 'Synthetic approval', TRANSACTION_ID: randomUUID(), RISK_INDICATOR: '',
      PAY_METHOD: 'CC', PAY_METHOD_DETAIL: 'Synthetic',
    };
    const checksum = createHash('md5').update(Object.values(payment).join('') + process.env.PAYGATE_SECRET).digest('hex');
    async function notify(body, expected) {
      const response = await fetch(base + '/api/paygate/notify', { method: 'POST', body: new URLSearchParams(body) });
      assert.equal(response.status, expected);
    }
    await notify({ ...payment, CHECKSUM: '0'.repeat(32) }, 400);
    assert.equal((await call(url + '?taxYearId=' + olderId, {}, 200, taxpayer.cookie)).data.report.fields, undefined);
    await notify({ ...payment, CHECKSUM: checksum }, 200);
    await notify({ ...payment, CHECKSUM: checksum }, 200);
    const unlocked = await call(url + '?taxYearId=' + olderId, {}, 200, taxpayer.cookie);
    assert.equal(unlocked.data.report.liability, 41797);
    assert.deepEqual(unlocked.data.report.fields, {});
    await call(url + '?taxYearId=' + olderId, {}, 404, stranger.cookie);
    console.log('PASS: checkout return, forged and repeated notifications, paid report access and account isolation.');
  } finally {
    await db.$disconnect();
  }
}
const who = await call('/api/auth/session', {}, 200, taxpayer.cookie);
assert.equal(who.data.user.id, taxpayer.id);
const logout = await call('/api/auth/session', { method: 'DELETE' }, 200, taxpayer.cookie);
assert.match(logout.response.headers.get('set-cookie'), /etax_session=;/);
assert.equal((await call('/api/auth/session', {}, 200, taxpayer.cookie)).data.user, null);
await call('/api/taxyear', {}, 401, taxpayer.cookie);
assert.equal((await call('/api/auth/session', {}, 200, secondCookie)).data.user.id, taxpayer.id);
const recovery = await call('/api/auth/otp', json({ action: 'REQUEST_RESET', identifier: taxpayer.email }));
const resetCode = { userId: taxpayer.id, otp: recovery.data.sandboxOtp };
await call('/api/auth/otp', json({ action: 'VERIFY_OTP', ...resetCode }), 400);
await call('/api/auth/otp', json({ action: 'RESET_PASSWORD', ...resetCode, password: 'short' }), 400);
const newPassword = 'Changed synthetic password';
await call('/api/auth/otp', json({ action: 'RESET_PASSWORD', ...resetCode, password: newPassword }), 200);
await call('/api/auth/otp', json({ action: 'RESET_PASSWORD', ...resetCode, password: newPassword }), 400);
await call('/api/taxyear', {}, 401, secondCookie);
await call('/api/auth/otp', json({ action: 'REQUEST_OTP', purpose: 'LOGIN', identifier: taxpayer.email, password }), 401);
const relogin = await call('/api/auth/otp', json({ action: 'REQUEST_OTP', purpose: 'LOGIN', identifier: taxpayer.email, password: newPassword }));
await call('/api/auth/otp', json({ action: 'RESET_PASSWORD', userId: taxpayer.id, otp: relogin.data.sandboxOtp, password }), 400);
await call('/api/auth/otp', json({ action: 'VERIFY_OTP', userId: taxpayer.id, otp: relogin.data.sandboxOtp }));
const unknown = dossier + '@example.test';
for (let i = 0; i < 10; i++) await call('/api/auth/otp', json({ action: 'REQUEST_OTP', purpose: 'LOGIN', identifier: unknown, password }), 404);
await call('/api/auth/otp', json({ action: 'REQUEST_OTP', purpose: 'LOGIN', identifier: unknown, password }), 429);
console.log('PASS: persistent request rate limiting.');
console.log('PASS: password recovery, purpose isolation, replay prevention, all sessions revoked and new password sign-in.');
console.log('PASS: registration, sign-in, session, account isolation, CSV and PDF import, ledger, persisted 2026 and 2027 calculations, documents, sign-out.');
