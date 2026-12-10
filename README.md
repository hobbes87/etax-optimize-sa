# eTaxOptimize SA

## Run the local sandbox

1. Use Node.js 22 LTS (22.13 or later). Copy `.env.example` to `.env`. Generate two separate secrets with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and set `AUTH_SECRET` and `OTP_PEPPER`.
2. Run `npm ci`, `npm run db:init`, then `npm run dev -- --hostname 127.0.0.1`.
3. Open http://localhost:3000. Register using synthetic details and the code displayed in the app. Choose your assessment year and auto-assessment status, load a sample or upload a statement, and review the ledger. In Assessment review, enter certificate figures and supporting medical evidence, confirm reconciliation, and choose **Save and calculate**.
4. Enter and verify figures manually in SARS eFiling. Use **SARS documents** to record your calculation summary, ITA34 and ITSA for manual comparison. Uploads record filenames, file hashes and basic metadata. Record filing status and the SARS confirmation reference separately in Assessment review.

For statement CSV uploads use `Date,Description,Amount` with ISO dates and signed rand amounts. Text PDFs require a supported line format. Scanned statements require conversion to text or CSV before import. Review all suggested codes and use official certificates for your final return.

The estimator covers a limited set of inputs for the 2024–2027 assessment years. Rate references are the [SARS individual tax tables](https://www.sars.gov.za/tax-rates/income-tax/rates-of-tax-for-individuals/) and [medical tax credit rates](https://www.sars.gov.za/tax-rates/medical-tax-credit-rates/). The estimate does not reconcile SARS assessments or establish eligibility for a deduction. The app does not submit returns. The local sandbox displays verification codes. Reviewed filing fields are available for supported 2026 cases. The 2024, 2025 and 2027 workflows provide estimates. Historical filing, correction and objection eligibility must be checked with SARS. Use synthetic data on a local server. For SMS delivery, set ETAX_SANDBOX=false and configure TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER on an HTTPS deployment. Live carrier delivery, payment settlement and SARS site compatibility require provider-side verification.

The primary Prisma schema and checked-in migration use PostgreSQL. The local sandbox can use SQLite via `npm run db:init`. The generator rejects SQLite on Vercel. For an isolated PostgreSQL environment, set `DATABASE_URL` to its connection URL and run `npm run db:migrate` against that database before verification. Back up and review an existing database before applying migrations. This repository has no automated SQLite-to-PostgreSQL data transfer.

With the sandbox running against an isolated database, run `node scripts/smoke.mjs` for the HTTP workflow check.

## Optional PayGate checkout

Set `PAYGATE_ID`, `PAYGATE_SECRET` and the public HTTPS origin in `NEXT_PUBLIC_APP_URL` to enable the assessment fee button after calculation. Override the standard and business fees using `PAYGATE_STANDARD_PRICE_CENTS` and `PAYGATE_BUSINESS_PRICE_CENTS`. The free estimate exposes the net balance. Paid assessments expose the calculation breakdown and JSON report. The hosted payment page handles card entry. The app updates the payment record after verifying PayGate's notification. Returning to the app alone does not mark an assessment paid.

## Assessment checks

Run `node --experimental-strip-types --test scripts/assessment.test.mjs` to check tax-year boundaries, medical credits, expense reconciliation and the SARS worked example. The HTTP smoke test creates synthetic users in the database used by the running server.


## Install the manual filing assistant

In Chrome open `chrome://extensions` or in Edge open `edge://extensions`. Enable Developer mode, choose **Load unpacked**, and select the `extension` directory in this checkout. Open **eTaxOptimize Filing Assistant** from the toolbar. It guides the taxpayer through manual review and filing. Live autofill requires verified SARS terms, supported forms, and site compatibility.

## Release checklist

- [x] Use the PostgreSQL schema on Vercel and keep a separate local SQLite sandbox.
- [x] Gate calculation details and filing fields at the API and remove internal snapshots from the assessment list.
- [x] Replace unverified autofill with manual filing guidance.
- [x] Add historical estimates and choose the assessment window using South African dates.
- [x] Update Next.js, Zod and PostCSS to clear the runtime dependency audit.
- [ ] Verify isolated hosted preview data, SMS delivery, and PayGate sandbox settlement.
- [ ] Complete password recovery, account settings and deletion, audit trails, and abuse controls.
- [ ] Complete guided profiling, private document storage, OCR and additional formats, malware scanning, extraction and reconciliation.
- [ ] Complete broader deterministic tax coverage, verified source-code mapping, live research and the AI assistant.
- [ ] Complete payment history and receipts, production-grade privacy and recovery controls, browser and responsive UI verification, and production release checks.

Vercel runtime settings required for authentication are `DATABASE_URL`, `AUTH_SECRET`, `OTP_PEPPER`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and `TWILIO_FROM_NUMBER`. Set `ETAX_SANDBOX=false` for live delivery. Keep preview and production database credentials separate. Checkout additionally requires `PAYGATE_ID`, `PAYGATE_SECRET` and `NEXT_PUBLIC_APP_URL`. Use merchant sandbox credentials for preview.

Sessions expire after eight hours. Signing out revokes that session on the server. Deploy the revocable sessions migration before serving this version. On upgrade, previously issued cookies require users to sign in again.

### Authentication hardening (10 December 2026)
- Password recovery sends a purpose-specific SMS OTP to a verified account. Successful recovery invalidates all existing sessions, records a password reset audit event and requires a fresh sign-in.
- Authentication attempts are limited in database-backed five-minute windows, keyed by an HMAC rather than raw contact information. This is an application-level control, not a substitute for a production WAF or monitoring.
- API responses are non-cacheable; browser cross-origin writes are rejected except the PayGate callbacks. Security headers limit framing and browser permissions.
- Apply `20261210100000_auth_rate_limit` after the revocable sessions migration on the isolated PostgreSQL environment before deploying the updated authentication routes.
- Local verification: clean install, lint, typecheck, production build, seven assessment regression tests and extended HTTP smoke tests (including synthetic payment notifications, password recovery, replay protection, rate limiting and cross-origin checks). Live SMS and merchant settlement have not been tested.
- The manual filing assistant remains manual; no live SARS autofill has been verified. Database configuration, actual migration and preview/production isolation must be confirmed before a live release.

### Taxpayer profile and document checklist
The upload stage now includes a year-specific taxpayer profile. Changes save automatically to the account-owned assessment, and selections generate document requests without calculating amounts from them. Business, rental, capital disposal and non-resident/changed-residency scenarios are blocked by the supported estimator and checkout rather than returning an unsupported balance. Existing calculation snapshots are preserved. The profile endpoint is covered by the HTTP smoke test. No new database migration is required for the questionnaire.
Optional responsive browser workflow: install Python Playwright and its Chromium browser, run the isolated local sandbox, then `python scripts/browser-smoke.py`. This test is authored but not verified in the current execution environment: the installed Chromium launcher has no binary and the Playwright download is blocked (HTTP 403).
