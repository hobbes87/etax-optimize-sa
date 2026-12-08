# eTaxOptimize SA

## Run the local sandbox

1. Use Node.js 22 LTS (22.13 or later). Copy `.env.example` to `.env`. Generate two separate secrets with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and set `AUTH_SECRET` and `OTP_PEPPER`.
2. Run `npm ci`, `npm run db:init`, then `npm run dev -- --hostname 127.0.0.1`.
3. Open http://localhost:3000. Register using synthetic details and the code displayed in the app. Choose your assessment year and auto-assessment status, load a sample or upload a statement, and review the ledger. In Assessment review, enter certificate figures and supporting medical evidence, confirm reconciliation, and choose **Save and calculate**.
4. Enter and verify figures manually in SARS eFiling. Use **SARS documents** to record your calculation summary, ITA34 and ITSA for manual comparison. Uploads record filenames, file hashes and basic metadata. Record filing status and the SARS confirmation reference separately in Assessment review.

For statement CSV uploads use `Date,Description,Amount` with ISO dates and signed rand amounts. Text PDFs require a supported line format. Scanned statements require conversion to text or CSV before import. Review all suggested codes and use official certificates for your final return.

The estimator covers a limited set of inputs for the 2026 and 2027 assessment years. Rate references are the [SARS individual tax tables](https://www.sars.gov.za/tax-rates/income-tax/rates-of-tax-for-individuals/) and [medical tax credit rates](https://www.sars.gov.za/tax-rates/medical-tax-credit-rates/). The estimate does not reconcile SARS assessments or establish eligibility for a deduction. The app does not submit returns. The local sandbox displays verification codes. Reviewed filing fields are available for supported 2026 cases. The 2027 workflow provides estimates. Use synthetic data on a local server. For SMS delivery, set ETAX_SANDBOX=false and configure TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER on an HTTPS deployment. Live carrier delivery, payment settlement and SARS site compatibility require provider-side verification.

The checked-in initial migration is PostgreSQL. The local Prisma schema uses SQLite. Use `npm run db:init` for the local sandbox.

With the sandbox running against an isolated database, run `node scripts/smoke.mjs` for the HTTP workflow check.

## Optional PayGate checkout

Set `PAYGATE_ID`, `PAYGATE_SECRET` and the public HTTPS origin in `NEXT_PUBLIC_APP_URL` to enable the assessment fee button after calculation. The hosted payment page handles card entry. The app updates the payment record after verifying PayGate's notification. Returning to the app alone does not mark an assessment paid.

## Assessment checks

Run `node --experimental-strip-types --test scripts/assessment.test.mjs` to check tax-year boundaries, medical credits, expense reconciliation and the SARS worked example. The HTTP smoke test creates synthetic users in the database used by the running server.
