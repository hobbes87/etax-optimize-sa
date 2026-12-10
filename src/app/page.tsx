'use client';

import AssessmentReview from './AssessmentReview';
import TaxProfileForm from './TaxProfile';
import { currentAssessmentYear, selectableAssessmentYears, type Facts } from '@/lib/assessment';
import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  FileText,
  CheckCircle2,
  AlertTriangle,
  Lock,
  ArrowLeft,
  Copy,
  CreditCard,
  Upload,
  Loader2,
  Zap,
} from 'lucide-react';

type Stage = 1 | 2 | 3 | 4 | 5 | 6;

interface TransactionRecord {
  id: string;
  txDate: string;
  description: string;
  amount: number;
  txType: 'CREDIT' | 'DEBIT';
  sarsCode: string;
  confidence: number;
  clarifiedByUser: boolean;
}

interface DocumentRecord {
  id: string;
  fileName: string;
  docCategory: string;
  sha256Hash: string;
  uploadedAt: string;
}

export default function TaxEngineWorkspace() {
  const [stage, setStage] = useState<Stage>(1);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // Stage 0: Auth & POPIA Gate
  const [user, setUser] = useState<{ id: string; fullName: string; email: string; phone: string } | null>(null);
  const [authMode, setAuthMode] = useState<'LOGIN' | 'REGISTER' | 'OTP' | 'RESET' | 'RESET_OTP'>('LOGIN');
  const [pendingUserId, setPendingUserId] = useState('');
  const [sandboxOtp, setSandboxOtp] = useState('');

  // Active TaxYear Record
  const [taxYearId, setTaxYearId] = useState('');
  const [assessmentYear, setAssessmentYear] = useState(() => selectableAssessmentYears().find(year => year < currentAssessmentYear()) ?? currentAssessmentYear());
  const [auto, setAuto] = useState<Facts['assessment']>('unknown');

  // Stage 2 & 3: Vault Documents & Deduplicated Transactions
  const [docCategory, setDocCategory] = useState('BANK_STATEMENT');
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  useEffect(() => {
    let active = true;
    fetch('/api/auth/session', { cache: 'no-store' })
      .then(response => response.json())
      .then(data => { if (active && data.user) setUser(data.user); })
      .catch(() => { if (active) setStatusMsg('Could not restore your session. Sign in to continue.'); });
    return () => { active = false; };
  }, []);

  async function signOut() {
    try {
      const response = await fetch('/api/auth/session', { method: 'DELETE' });
      if (!response.ok) throw new Error();
      window.location.reload();
    } catch {
      setStatusMsg('Could not sign out. Try again.');
    }
  }

  async function handleAuthSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setStatusMsg('');
    const fd = new FormData(e.currentTarget);
    const payload = Object.fromEntries(fd.entries());

    try {
      if (authMode === 'OTP' || authMode === 'RESET_OTP') {
        const res = await fetch('/api/auth/otp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: authMode === 'RESET_OTP' ? 'RESET_PASSWORD' : 'VERIFY_OTP', userId: pendingUserId, otp: payload.otp, password: payload.password }),
        });
        const data = await res.json();
        if (data.reset) {
          setSandboxOtp('');
          setPendingUserId('');
          setAuthMode('LOGIN');
          setStatusMsg('Password changed. Sign in with your new password.');
        } else if (data.authenticated) {
          setSandboxOtp('');
          setUser(data.user);
          setStage(1);
        } else {
          setStatusMsg(data.error || 'OTP Verification failed');
        }
        return;
      }

      const res = await fetch('/api/auth/otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: authMode === 'RESET' ? 'REQUEST_RESET' : 'REQUEST_OTP',
          purpose: authMode,
          ...payload,
          popiaConsent: Boolean(payload.popiaConsent),
          specialDataConsent: Boolean(payload.specialDataConsent),
        }),
      });
      const data = await res.json();
      if (data.userId) {
        setPendingUserId(data.userId);
        if (data.sandboxOtp) setSandboxOtp(data.sandboxOtp);
        setAuthMode(authMode === 'RESET' ? 'RESET_OTP' : 'OTP');
      } else {
        setStatusMsg(data.error || 'Authentication failed');
      }
    } catch {
      setStatusMsg('The request failed. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  async function saveStage1AndContinue() {
    if (!user) return;
    setLoading(true);
    setStatusMsg('');
    try {
      const res = await fetch('/api/taxyear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          assessmentYear,
          openOnly: true,
        }),
      });
      const data = await res.json();
      if (data.taxYear) {
        setTaxYearId(data.taxYear.id);

        setDocuments(data.taxYear.documents || []);
        setTransactions(data.taxYear.transactions || []);
        setStage(2);
      } else {
        setStatusMsg(data.error || 'Failed to save tax year');
      }
    } catch {
      setStatusMsg('The request failed. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleFileUpload(files: FileList | null, category = docCategory) {
    if (!files || files.length === 0 || !taxYearId) return;
    setLoading(true);
    setStatusMsg('');
    try {
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('taxYearId', taxYearId);
        fd.append('docCategory', category);

        const res = await fetch('/api/documents/parse', { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok) { setStatusMsg(data.error || 'Upload failed.'); return; }
        if (data.transactions) setTransactions(data.transactions);
        if (data.documents) setDocuments(data.documents);

      }
      setStatusMsg(category === 'BANK_STATEMENT' ? 'Statement imported. Review the source-code ledger.' : category === 'ITSA' ? 'Statement recorded for reconciliation.' : 'Document metadata recorded. Compare the figures with your SARS document manually.');
    } catch {
      setStatusMsg('The request failed. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }

  async function handleLoadSampleStatement() {
    if (!taxYearId) return;
    const sampleCsv = [
      `${assessmentYear - 1}-03-25 SALARY ACME TECH PTY LTD 37500.00 Cr`,
      `${assessmentYear - 1}-04-02 DISCOVERY HEALTH MEDICAL AID -2400.00 Dr`,
      `${assessmentYear - 1}-04-05 ALLAN GRAY RA CONTRIBUTION -3000.00 Dr`,
      `${assessmentYear - 1}-04-12 AFRIHOST FIBRE INTERNET -999.00 Dr`,
      `${assessmentYear - 1}-04-18 ESKOM PREPAID ELECTRICITY -1850.00 Dr`,
      `${assessmentYear - 1}-05-14 RTC TRANSFER CLIENT CONSULTING 14500.00 Cr`,
      `${assessmentYear - 1}-06-09 ENGEN NORTHWOLD FUEL -680.00 Dr`,
      `${assessmentYear - 1}-07-19 DIS-CHEM PHARMACY RX -490.00 Dr`,
      `${assessmentYear - 1}-08-30 FNB CREDIT INTEREST PAID 4250.00 Cr`,
      `${assessmentYear - 1}-09-10 WOOLWORTHS FOOD GROCERIES -1420.00 Dr`,
    ].join('\n');

    const file = new File([sampleCsv], 'FNB_2026_Sample_Statement.csv', { type: 'text/csv' });
    const dt = new DataTransfer();
    dt.items.add(file);
    await handleFileUpload(dt.files, 'BANK_STATEMENT');
  }

  async function clarifyTransaction(transactionId: string, newCode: string) {
    const res = await fetch('/api/transactions/clarify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transactionId, sarsCode: newCode }),
    });
    const data = await res.json();
    if (!res.ok) { setStatusMsg(data.error || 'Could not update this transaction.'); return; }
    if (data.transaction) {
      setTransactions((prev) => prev.map((t) => (t.id === transactionId ? data.transaction : t)));
    }
  }

  const unclarifiedItems = transactions.filter((t) => t.confidence < 80 && !t.clarifiedByUser);

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-[#003B70] text-white border-b-4 border-[#005DAA] px-6 py-4 shadow">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight">eTaxOptimize SA</h1>
            <p className="text-xs text-slate-200 mt-0.5">
Your tax, made simpler • Independent service, not affiliated with SARS
            </p>
          </div>
          {user && (
            <div className="flex items-center gap-3 text-xs bg-[#003B70]/70 px-3 py-1.5 rounded border border-[#C59B27]/50">
              <ShieldCheck className="w-4 h-4 text-[#C59B27]" />
              <span>{user.fullName} ({user.phone})</span>
              <button type="button" onClick={signOut} className="underline">Sign out</button>
            </div>
          )}
        </div>
      </header>

      {user && (
        <nav className="bg-white border-b border-slate-200 px-6 py-3">
          <div className="max-w-6xl mx-auto flex flex-wrap gap-2">
            {[
              [1, '1. My tax returns'],
              [2, '2. My documents'],
              [3, '3. Review information'],
              [4, '4. Calculate and review'],
              [6, '5. SARS documents'],
            ].map(([num, label]) => (
              <button
                key={num}
                disabled={num !== 1 && !taxYearId}
                onClick={() => setStage(num as Stage)}
                className={`px-3 py-1.5 rounded text-xs font-semibold transition ${
                  stage === num ? 'bg-[#003B70] text-white' : 'bg-slate-100 text-[#003B70] hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </nav>
      )}

      <main className="flex-1 max-w-6xl w-full mx-auto p-6">
        {statusMsg && (
          <div className="mb-4 p-3 rounded bg-blue-50 border border-blue-200 text-xs text-[#003B70] font-medium">
            {statusMsg}
          </div>
        )}

        {/* STAGE 0: AUTHENTICATION */}
        {!user && (
          <div className="max-w-md mx-auto bg-white rounded-lg border border-slate-300 border-t-4 border-t-[#003B70] p-6 shadow-sm">
            <h2 className="text-lg font-bold text-[#003B70] mb-1">
              {authMode === 'LOGIN'
                ? 'Sign in to your account'
                : authMode === 'REGISTER'
                  ? 'Create your account'
                  : authMode === 'RESET' ? 'Recover your account' : authMode === 'RESET_OTP' ? 'Choose a new password' : 'Verify your cellphone'}
            </h2>
            <p className="text-xs text-slate-500 mb-4">Use your South African cellphone number to verify your account.</p>

            {sandboxOtp && (
              <div className="mb-4 p-3 bg-amber-50 border border-amber-300 rounded text-xs text-amber-900">
                <strong>Local Dev Sandbox OTP:</strong> <span className="font-mono text-sm font-bold">{sandboxOtp}</span>
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              {authMode === 'REGISTER' && (
                <>
                  <input name="fullName" required placeholder="Full legal name" className="w-full border rounded px-3 py-2 text-sm" />
                  <input name="email" type="email" required placeholder="Email Address" className="w-full border rounded px-3 py-2 text-sm" />
                  <input name="phone" required placeholder="SA Mobile Number (e.g. 0821234567)" className="w-full border rounded px-3 py-2 text-sm" />
                  <input name="password" type="password" required placeholder="Create Password" className="w-full border rounded px-3 py-2 text-sm" />
                  <label className="flex items-start gap-2 text-xs text-slate-600">
                    <input type="checkbox" name="popiaConsent" required className="mt-0.5" />
                    <span>I consent to POPIA processing of my financial records for South African tax calculation.</span>
                  </label>
                  <label className="flex items-start gap-2 text-xs text-slate-600">
                    <input type="checkbox" name="specialDataConsent" className="mt-0.5" />
                    <span>I consent to processing Special Personal Information (Medical Aid data under POPIA Sec 26).</span>
                  </label>
                </>
              )}

              {authMode === 'LOGIN' && (
                <>
                  <input name="identifier" required placeholder="Email or SA Mobile (+27 / 082...)" className="w-full border rounded px-3 py-2 text-sm" />
                  <input name="password" type="password" required placeholder="Password" className="w-full border rounded px-3 py-2 text-sm" />
                </>
              )}

              {authMode === 'RESET' && <input name="identifier" required placeholder="Registered email or cellphone" className="w-full border rounded px-3 py-2 text-sm" />}
              {authMode === 'RESET_OTP' && <input name="password" type="password" autoComplete="new-password" minLength={8} required placeholder="New password" className="w-full border rounded px-3 py-2 text-sm" />}
              {(authMode === 'OTP' || authMode === 'RESET_OTP') && (
                <input
                  name="otp"
                  maxLength={6}
                  defaultValue={sandboxOtp}
                  required
                  placeholder="Enter 6-Digit SMS OTP"
                  className="w-full border rounded px-3 py-2 text-center tracking-widest font-mono text-lg"
                />
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-center gap-2 bg-[#003B70] hover:bg-[#005DAA] text-white font-semibold py-2 rounded text-sm"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{authMode === 'OTP' ? 'Verify and sign in' : authMode === 'RESET_OTP' ? 'Reset password' : 'Continue securely'}</span>
              </button>
            </form>

            <div className="mt-4 pt-3 border-t text-center">
              {authMode === 'LOGIN' && <button type="button" onClick={() => { setAuthMode('RESET'); setStatusMsg(''); }} className="block mx-auto mb-3 text-xs font-semibold text-[#005DAA] hover:underline">Forgot your password?</button>}
              <button
                type="button"
                onClick={() => { setSandboxOtp(''); setPendingUserId(''); setStatusMsg(''); setAuthMode(authMode === 'LOGIN' ? 'REGISTER' : 'LOGIN'); }}
                className="text-xs font-semibold text-[#005DAA] hover:underline"
              >
                {authMode === 'LOGIN' ? 'New Taxpayer? Register Account' : 'Already Registered? Sign In'}
              </button>
            </div>
          </div>
        )}

        {/* STAGE 1 */}
        {user && stage === 1 && (
          <div className="bg-white rounded-lg border border-slate-300 border-t-4 border-t-[#003B70] p-6 shadow-sm">
            <h2 className="text-lg font-bold text-[#003B70]">Welcome back — choose your tax return</h2>
            <p className="text-xs text-slate-600 mb-5">
              Choose the assessment year shown on your certificates and check your SARS notices.
            </p>

            <div className="grid md:grid-cols-2 gap-6">
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">SARS Assessment Year (1 Mar – 28/29 Feb)</label>
                  <select
                    value={assessmentYear}
                    onChange={(e) => {setAssessmentYear(Number(e.target.value));setTaxYearId('');setAuto('unknown');}}
                    className="w-full border rounded px-3 py-2 text-sm"
                  >
                    {selectableAssessmentYears().map(year => <option key={year} value={year}>
                      {year} {year === currentAssessmentYear() ? 'current-year estimate' : 'assessment'}
                    </option>)}
                  </select>
                </div>

                <label>Did SARS issue an auto-assessment?
                  <select value={auto} onChange={e=>setAuto(e.target.value as Facts['assessment'])}>
                    <option value="unknown">Check my notices</option><option value="none">No</option>
                    <option value="correct">Yes, complete and correct</option><option value="incorrect">Yes, corrections needed</option>
                  </select>
                </label>
                {auto==='correct' && <p>Review the ITA34. If everything is complete and correct, no further acceptance is required.</p>}
              </div>
            </div>
            <div className="mt-6 flex justify-end">
              <button
                onClick={saveStage1AndContinue}
                disabled={loading}
                className="bg-[#003B70] hover:bg-[#005DAA] text-white px-5 py-2 rounded text-sm font-semibold"
              >
                {loading ? 'Saving...' : 'Open assessment and continue →'}
              </button>
            </div>
          </div>
        )}

        {/* STAGE 2 */}
        {user && stage === 2 && taxYearId && <TaxProfileForm key={taxYearId} id={taxYearId} />}
        {user && stage === 2 && (
          <div className="bg-white rounded-lg border border-slate-300 border-t-4 border-t-[#003B70] p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h2 className="text-lg font-bold text-[#003B70]">Upload your tax documents</h2>
              <button
                type="button"
                onClick={handleLoadSampleStatement}
                className="flex items-center gap-1.5 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 px-3 py-1.5 rounded text-xs font-bold"
              >
                <Zap className="w-3.5 h-3.5" /> Load Sample SA Bank Statement (Instant Demo)
              </button>
            </div>
            <p className="text-xs text-slate-600 mb-4">
              Upload your PDF/CSV statements or click the sample button above to test live SHA-256 deduplication and SARS source-code classification.
            </p>

            <div className="grid md:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Select Document Category</label>
                <select
                  value={docCategory}
                  onChange={(e) => setDocCategory(e.target.value)}
                  className="w-full border rounded px-3 py-2 text-sm"
                >
                  <option value="BANK_STATEMENT">Bank Statement (FNB / Capitec / Standard / Nedbank / Absa)</option>
                  <option value="IRP5">IRP5 / IT3(a) Employee Tax Certificate</option>
                  <option value="RA_IT3F">Retirement Annuity Tax Certificate (IT3f)</option>
                  <option value="MEDICAL">Medical Aid Certificate & Pharmacy Invoices</option>
                  <option value="ITSA">Final SARS Statement of Account (ITSA)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Upload PDF or CSV Files</label>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.csv,.txt"
                  onChange={(e) => handleFileUpload(e.target.files)}
                  className="w-full border rounded px-3 py-1.5 text-sm bg-slate-50"
                />
              </div>
            </div>

            {documents.length > 0 && (
              <div className="mt-4 border rounded p-3 bg-slate-50">
                <p className="text-xs font-bold text-[#003B70] mb-2">Uploaded documents ({documents.length})</p>
                <div className="space-y-1.5 text-xs">
                  {documents.map((doc) => (
                    <div key={doc.id} className="flex justify-between bg-white p-2 rounded border">
                      <span className="font-semibold">{doc.fileName} ({doc.docCategory})</span>
                      <span className="font-mono text-slate-500">SHA-256: {doc.sha256Hash.slice(0, 16)}...</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-6 flex justify-between">
              <button onClick={() => setStage(1)} className="border border-slate-300 px-4 py-2 rounded text-sm font-semibold">
                ← Back
              </button>
              <button onClick={() => setStage(3)} className="bg-[#003B70] hover:bg-[#005DAA] text-white px-5 py-2 rounded text-sm font-semibold">
                Review transactions ({transactions.length} items) →
              </button>
            </div>
          </div>
        )}

        {/* STAGE 3 */}
        {user && stage === 3 && (
          <div className="bg-white rounded-lg border border-slate-300 border-t-4 border-t-[#003B70] p-6 shadow-sm">
            <h2 className="text-lg font-bold text-[#003B70]">Review your transactions</h2>
            <p className="text-xs text-slate-600 mb-4">
              Review parsed bank transactions and verify your IRP5 summary figures before running the deterministic South African tax engine.
            </p>

            {unclarifiedItems.length > 0 && (
              <div className="bg-amber-50 border-l-4 border-amber-500 p-4 rounded mb-5 space-y-3">
                <div className="flex items-center gap-2 text-amber-900 font-bold text-xs">
                  <AlertTriangle className="w-4 h-4" />
                  <span>{unclarifiedItems.length} Ambiguous Item(s) Require Confirmation</span>
                </div>
                {unclarifiedItems.map((item) => (
                  <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded border border-amber-200 text-xs">
                    <div>
                      <span className="font-mono font-bold">{item.txDate}</span> — {item.description} (<strong>R {item.amount.toFixed(2)}</strong>)
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        defaultValue={item.sarsCode}
                        onChange={(e) => clarifyTransaction(item.id, e.target.value)}
                        className="border rounded px-2 py-1"
                      >
                        <option value="9999">9999 — Non-Taxable Personal / Private</option>
                        <option value="3616">3616 — Taxable Trade / Business Turnover</option>
                        <option value="4014">4014 — Business Travel (Logbook Verified)</option>
                        <option value="4020">4020 — Qualifying Out-of-Pocket Medical</option>
                      </select>
                      <button
                        onClick={() => clarifyTransaction(item.id, item.sarsCode)}
                        className="bg-[#005DAA] text-white px-3 py-1 rounded font-semibold"
                      >
                        Confirm
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {transactions.length > 0 && (
              <div className="overflow-x-auto border rounded mb-5">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-slate-700 font-bold">
                    <tr>
                      <th className="p-2.5">Date</th>
                      <th className="p-2.5">POPIA-Scrubbed Description</th>
                      <th className="p-2.5">SARS Code</th>
                      <th className="p-2.5 text-right">Amount (ZAR)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {transactions.map((tx) => (
                      <tr key={tx.id}>
                        <td className="p-2.5 font-mono">{tx.txDate}</td>
                        <td className="p-2.5">{tx.description}</td>
                        <td className="p-2.5 font-mono font-bold text-[#003B70]">{tx.sarsCode}</td>
                        <td className="p-2.5 text-right font-mono">R {tx.amount.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="mt-6 flex justify-between">
              <button onClick={() => setStage(2)} className="border border-slate-300 px-4 py-2 rounded text-sm font-semibold">
                ← Back
              </button>
              <button
                onClick={() => setStage(4)}
                disabled={loading}
                className="bg-[#003B70] hover:bg-[#005DAA] text-white px-5 py-2 rounded text-sm font-semibold"
              >
                {loading ? 'Calculating...' : 'Review evidence and calculate →'}
              </button>
            </div>
          </div>
        )}

        {user && stage === 4 && taxYearId && <AssessmentReview key={taxYearId} id={taxYearId} year={assessmentYear} rows={transactions} auto={auto}/>}
        {/* STAGE 6 */}
        {user && stage === 6 && (
          <div className="bg-white rounded-lg border border-slate-300 border-t-4 border-t-[#003B70] p-6 shadow-sm space-y-5">
            <h2 className="text-lg font-bold text-[#003B70]">Stage 6: SARS Calculation Verification, ITA34 Assessment</h2>

            <div className="grid md:grid-cols-3 gap-4 text-xs">
              <div className="border rounded p-4 bg-slate-50">
                <div className="flex items-center gap-2 font-bold text-[#003B70] mb-2">
                  <FileText className="w-4 h-4" /> 1. Pre-Submission Calculation
                </div>
                <p className="text-slate-600 mb-3">
                  Compare the SARS calculation summary against this estimate before submitting. Record its PDF here.
                </p>
                <input
                  type="file"
                  accept=".pdf"
                  onChange={(e) => handleFileUpload(e.target.files, 'ITR12')}
                  className="w-full text-xs"
                />
              </div>

              <div className="border rounded p-4 bg-slate-50">
                <div className="flex items-center gap-2 font-bold text-[#003B70] mb-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600" /> 2. Notice of Assessment (ITA34)
                </div>
                <p className="text-slate-600 mb-3">
                  Compare your ITA34 notice with your return and record its PDF here.
                </p>
                <input
                  type="file"
                  accept=".pdf"
                  onChange={(e) => handleFileUpload(e.target.files, 'ITA34')}
                  className="w-full text-xs"
                />
              </div>

              <div className="border rounded p-4 bg-slate-50">
                <div className="flex items-center gap-2 font-bold text-[#003B70] mb-2">
                  <Lock className="w-4 h-4 text-emerald-700" /> 3. Statement of Account (ITSA)
                </div>
                <p className="text-slate-600 mb-3">
                  Upload your final SARS Statement of Account confirming settlement/refund for manual reconciliation.
                </p>
                <input
                  type="file"
                  accept=".pdf"
                  onChange={(e) => handleFileUpload(e.target.files, 'ITSA')}
                  className="w-full text-xs"
                />
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
