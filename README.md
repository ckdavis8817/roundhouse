# Roundhouse

You did the work. Get paid for it.

Mobile rounding, bedside scribe, charge capture and billing review for hospital physician groups. This is a pilot build. **Use made-up patients only until the open items in [SECURITY.md](SECURITY.md) are closed.**

## Run it

You need Node 22+ and Postgres 15+ with the `pg_trgm` extension available.

```bash
npm install
cp .env.example .env            # set DATABASE_URL and PHI_ENCRYPTION_KEY
npx prisma generate
npm run db:migrate && npm run db:seed
npm run dev                     # http://localhost:3000
```

Demo accounts, all with password `rounds-demo-2026`:

| Email | Role | Sees |
|---|---|---|
| okafor@harborline.test | Provider, hospitalist | Phone rounding |
| reyes@harborline.test | Group lead, cardiology | Rounding, any handoff, revenue |
| nair@harborline.test | Provider, NP | Phone rounding |
| billing@harborline.test | Biller | Superbills, exports, revenue |
| admin@harborline.test | Admin | Billing, revenue, audit trail, team |

Sample labels to scan are in `fixtures/stickers`. Camera and offline storage need HTTPS on a real phone (localhost is exempt).

## Test it

```bash
npm test                        # coding rules, exports, label reading
npm run build && npm run test:e2e
```

The browser test makes and drops its own database (the role needs `CREATEDB`) and starts its own server. It walks the whole lifecycle: burst scan, dictation, undercoding alert, submit, biller question, export, plus offline, idle wipe, roles, handoff and audit trail. Set `REDIS_URL` to run it through the worker, or `SHOTS=dir` to save screenshots.

## How coding works

The AI never picks the billing level. It pulls facts out of the dictation, each with the doctor's exact words, and any fact whose quote isn't in the dictation is dropped. Plain code in `src/lib/coding` then applies the 2023 E/M rules for medical decision making or time. The same words always give the same code, and every code can show why.

- `mdm.ts` sets the level. `auditor.ts` flags codes that are too high, too low, missing or missing a modifier. `ncci.ts` holds bundling pairs.
- An exacerbated illness plus prescription drug management is moderate complexity, so 99232. 99233 takes two of these three, or 50 minutes: a life-threatening or severely worsening problem, high-risk management, extensive data.
- Overcoding is flagged as hard as undercoding.

## AI providers

Set `AI_PROVIDER`:

- `local` (default): Tesseract OCR and a rule-based reader, on your server. It knows common phrasing, not everything a doctor might say.
- `anthropic` or `openai`: live models behind the same interface in `src/lib/ai`. Written and type-checked, **not yet run against a live key**. They refuse to start unless `AI_BAA_CONFIRMED=true`.

Speech to text needs `OPENAI_TRANSCRIBE_MODEL`. Without it, doctors type, and demo mode plays a sample dictation labelled "Simulated". Audio is never stored. The browser's built-in speech recognition is deliberately not used, because it can send audio to a vendor you have no agreement with.

## Background work

Label reading and dictation run as jobs. Leave `REDIS_URL` blank to run them inside the web process. Set it and run `npm run worker` for BullMQ. Jobs carry record IDs only.

## Before you bill with it

- Codes: a starter set of 129 ICD-10 and 57 CPT codes. Load the full current-year ICD-10-CM file.
- CPT is copyrighted by the AMA. Labels here are our own wording. Official descriptors need a licence.
- Bundling: a small hand-written table. Load the quarterly CMS NCCI edits.
- Fees: illustrative. Load your contracted rates.
- Exports: HL7 is 2.5.1 DFT^P03. Test it with your billing system. The 837P file is JSON for a mapper, not a wire-ready X12 file.
- Have a certified coder review the rules and a sample of output.

## Layout

```
prisma/              schema, migrations, code set, seed
src/app/             pages and API routes
src/components/round phone screens        src/components/desk  biller, revenue, admin
src/client/          encrypted offline queue, idle lock
src/lib/             coding, ai, services, export, sessions, audit
src/worker.ts        optional BullMQ worker
```

The product name lives in `src/config/brand.ts`.
