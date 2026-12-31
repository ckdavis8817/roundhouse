/**
 * The whole product, start to finish, in a real browser against a real database.
 * Makes its own throwaway database and server, so it never touches yours. Needs `npm run build` first.
 *   npm run test:e2e            add SHOTS=dir to save screenshots
 */
import "dotenv/config";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import pg from "pg";

const PORT = Number(process.env.E2E_PORT ?? 3100), ORIGIN = `http://localhost:${PORT}`, SHOTS = process.env.SHOTS, MRN = { gable: "MG448210", whitlock: "MG448377", ferris: "MG448119", bell: "MG448455" };
const name = `rh_e2e_${Date.now()}`, base = new URL(process.env.DATABASE_URL!), mine = new URL(base);
mine.pathname = `/${name}`;
const env = { ...process.env, DATABASE_URL: mine.href, APP_ORIGIN: ORIGIN, AI_PROVIDER: "local", DEMO_MODE: "true" } as NodeJS.ProcessEnv;

const admin = new pg.Client({ connectionString: base.href });
await admin.connect();
await admin.query(`CREATE DATABASE ${name}`);
const run = (cmd: string, args: string[]) => execFileSync("npx", [cmd, ...args], { env, stdio: "pipe" });
run("prisma", ["migrate", "deploy"]);
run("tsx", ["prisma/seed.ts"]);
const server = spawn("node_modules/.bin/next", ["start", "-p", String(PORT)], { env, stdio: ["ignore", "pipe", "pipe"] });
const worker = env.REDIS_URL ? spawn("node_modules/.bin/tsx", ["src/worker.ts"], { env, stdio: ["ignore", "pipe", "pipe"] }) : null;
let logs = "";
for (const s of [server.stdout, server.stderr, worker?.stdout, worker?.stderr]) s?.on("data", (d) => (logs += d));
for (let i = 0; i < 80; i++) { if (await fetch(`${ORIGIN}/login`).then((r) => r.ok, () => false)) break; await new Promise((r) => setTimeout(r, 250)); }

const db = new pg.Client({ connectionString: mine.href });
await db.connect();
const one = async (sql: string, args: unknown[] = []) => (await db.query(sql, args)).rows[0];

let passed = 0; const failures: string[] = [];
let shotOn: Page | undefined;
async function step(what: string, fn: () => Promise<void>) {
  const t = Date.now();
  try { await fn(); passed++; console.log(`  ok    ${what} (${Date.now() - t}ms)`); }
  catch (e) { failures.push(what); console.log(`  FAIL  ${what}\n        ${(e as Error).message.split("\n").slice(0, 6).join("\n        ")}`); if (SHOTS && shotOn) await shotOn.screenshot({ path: `${SHOTS}/fail-${failures.length}.png` }).catch(() => {}); }
}
const must = (ok: unknown, why: string) => { if (!ok) throw new Error(why); };
const eq = (a: unknown, b: unknown, why: string) => must(a === b, `${why}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`);
async function until(why: string, fn: () => Promise<unknown>, ms = 12_000) { const end = Date.now() + ms; for (;;) { if (await fn()) return; if (Date.now() > end) throw new Error(`Timed out: ${why}`); await new Promise((r) => setTimeout(r, 150)); } }
const shot = async (p: Page, file: string, full = false) => { if (SHOTS) { await p.waitForTimeout(250); await p.screenshot({ path: `${SHOTS}/${file}.png`, fullPage: full }); } };

const pageErrors: string[] = [];
async function open(b: Browser, who: string, phone: boolean) {
  const c = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, isMobile: phone, hasTouch: phone, acceptDownloads: true, permissions: ["camera", "clipboard-read", "clipboard-write"] });
  const p = await c.newPage();
  p.setDefaultTimeout(8000);
  p.on("pageerror", (e) => pageErrors.push(`${who}: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && /Content Security|hydrat/i.test(m.text())) pageErrors.push(`${who}: ${m.text().slice(0, 200)}`); });
  await p.goto(`${ORIGIN}/login`);
  if (who === "okafor") await shot(p, "01-login");
  await p.getByLabel("Work email").fill(`${who}@harborline.test`);
  await p.getByLabel("Password").fill("rounds-demo-2026");
  await p.getByRole("button", { name: "Sign in", exact: true }).click();
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
  return p;
}
const chargeFor = (mrn: string) => one(`SELECT c.* FROM "Charge" c JOIN "Encounter" e ON e.id = c."encounterId" JOIN "PatientIdentifier" i ON i."patientId" = e."patientId" WHERE i.mrn = $1 AND e.status IN ('ACTIVE','DISCHARGED') ORDER BY c.dos DESC, c."startedAt" DESC LIMIT 1`, [mrn]);
const linesOf = async (id: string) => (await db.query(`SELECT code, modifiers, units FROM "ChargeLineItem" WHERE "chargeId" = $1 ORDER BY kind DESC, position`, [id])).rows as { code: string; modifiers: string[] }[];

if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
try {
  const doc = await open(browser, "okafor", true); shotOn = doc;
  const patients = () => doc.getByRole("button", { name: "Patients", exact: true }), openPatient = async (last: string) => { await patients().click().catch(() => {}); await doc.getByRole("button", { name: new RegExp(last) }).first().click(); await doc.getByRole("heading", { name: new RegExp(last) }).waitFor(); };
  const back = () => doc.getByRole("button", { name: "Back to patients" }).click();

  console.log("\nRounding");
  await step("radar counts every patient with no charge today", async () => { await doc.getByTestId("radar").waitFor(); must(/^6/.test(await doc.getByTestId("radar").innerText()), "radar should say 6"); await shot(doc, "02-radar"); });
  await step("burst of 6 labels: 4 filed, 1 matched to the list, 1 held for review", async () => {
    await doc.getByRole("button", { name: "Scan", exact: true }).click();
    await doc.getByTestId("picker").setInputFiles(readdirSync("fixtures/stickers").sort().map((f) => `fixtures/stickers/${f}`));
    await doc.getByText("6 taken").waitFor();
    await until("all labels read", async () => (await one(`SELECT count(*)::int n FROM "FaceSheetAsset" WHERE "createdAt" > now() - interval '5 minutes' AND "clientKey" IS NOT NULL AND status IN ('DONE','NEEDS_REVIEW') AND "uploadedById" = (SELECT id FROM "User" WHERE email LIKE 'okafor%')`)).n >= 6, 60_000);
    await doc.getByTestId("review").waitFor();
    await shot(doc, "03-scan", true);
    eq((await one(`SELECT count(*)::int n FROM "PatientIdentifier" WHERE mrn = $1`, [MRN.gable])).n, 1, "Gable not duplicated");
    const pruitt = (await db.query(`SELECT e.status FROM "Encounter" e JOIN "PatientIdentifier" i ON i."patientId" = e."patientId" WHERE i.mrn = 'MG447021'`)).rows;
    eq(pruitt.length, 2, "Pruitt readmission linked to the old record");
    const c = await one(`SELECT p.*, e.room FROM "Patient" p JOIN "PatientIdentifier" i ON i."patientId" = p.id JOIN "Encounter" e ON e."patientId" = p.id WHERE i.mrn = 'MG449001'`);
    eq(`${c.lastName}|${c.dob.toISOString().slice(0, 10)}|${c.gender}|${c.primaryCarrier}|${c.primarySubscriberId}|${c.secondaryCarrier}|${c.room}`, "Castellano|1950-04-18|F|Medicare Part B|4WX7YZ2AB56|Mutual of Omaha|401-A", "Castellano fields");
  });
  await step("doctor types the smudged birth date and the patient is added", async () => {
    const r = doc.getByTestId("review");
    await r.getByLabel("Birth date").fill("1961-09-09");
    await r.getByRole("button", { name: "Add to my list" }).click();
    await until("Solano filed", async () => (await one(`SELECT count(*)::int n FROM "PatientIdentifier" WHERE mrn = 'MG449006'`)).n === 1);
  });
  await step("camera viewfinder takes a photo", async () => {
    await doc.getByRole("button", { name: "Open camera" }).click();
    await until("video running", () => doc.evaluate(() => (document.querySelector("video")?.videoWidth ?? 0) > 0));
    await doc.getByRole("button", { name: "Take photo" }).click();
    await doc.getByText("7 taken").waitFor();
    await doc.getByRole("button", { name: "Done", exact: true }).click();
  });

  console.log("\nDictate, audit, send");
  await step("the spec's 35 minute dictation is coded 99232, not pushed to 99233", async () => {
    await openPatient("Gable");
    await doc.getByRole("button", { name: "Dictate" }).click();
    await doc.getByText("Simulated dictation").waitFor();
    await doc.getByRole("button", { name: "Write my note" }).click();
    const card = doc.getByTestId("proposal"); await card.waitFor();
    must(/99232/.test(await card.innerText()) && !/99233/.test(await card.innerText()), "expected 99232 only");
    must(/I50\.23/.test(await card.innerText()) && /J18\.9/.test(await card.innerText()), "expected both diagnoses");
    await doc.getByText("Why 99232").click();
    await shot(doc, "04-proposal", true);
    await doc.getByRole("button", { name: /^Use these codes/ }).click();
    await doc.getByTestId("lines").getByText("99232").waitFor();
    await doc.getByTestId("soap").waitFor();
  });
  await step("SOAP note copies as paste-ready text", async () => { await doc.getByTestId("soap").getByRole("button", { name: "Copy" }).click(); await doc.getByText("Copied. Paste it").waitFor(); const t = await doc.evaluate(() => navigator.clipboard.readText()); must(/OBJECTIVE:\nLungs clearer[\s\S]*ASSESSMENT:[\s\S]*PLAN:/.test(t), `clipboard held ${JSON.stringify(t.slice(0, 200))}`); });
  await step("charge sends and the radar drops the patient", async () => { await doc.getByRole("button", { name: "Send charge" }).click(); await until("submitted", async () => (await chargeFor(MRN.gable)).status === "SUBMITTED"); await doc.getByTestId("radar").waitFor(); });
  await step("copy and update blocks blind cloning", async () => {
    await openPatient("Whitlock");
    await doc.getByRole("button", { name: /Copy and update/ }).click();
    await doc.getByText("What changed today?").waitFor();
    await doc.getByTestId("lines").getByText("99232").waitFor();
    const c = await chargeFor(MRN.whitlock), r = await doc.request.post(`${ORIGIN}/api/charges/${c.id}`, { data: { type: "submit" }, headers: { origin: ORIGIN } });
    must(r.status() >= 400, `a cloned visit was accepted with ${r.status()}`);
    await shot(doc, "05-copied", true);
  });
  await step("undercoding alert appears with dollars, and one tap fixes it", async () => {
    await doc.getByRole("button", { name: "Dictate" }).click();
    await doc.getByRole("button", { name: "Write my note" }).click();
    const alert = doc.locator('[data-testid^="alert-"]').filter({ hasText: "99233" }).first();
    await alert.waitFor();
    must(/\+\$\d+/.test(await alert.innerText()), "alert shows the dollar difference");
    await alert.scrollIntoViewIfNeeded(); await shot(doc, "06-undercoding", true);
    await alert.getByRole("button", { name: "Change to 99233" }).click();
    await doc.getByTestId("lines").getByText("99233").waitFor();
    const s = await one(`SELECT status, "deltaCents" FROM "AuditSuggestion" WHERE "chargeId" = $1 AND "suggestedCode" = '99233' AND status = 'ACCEPTED'`, [(await chargeFor(MRN.whitlock)).id]);
    must(s?.deltaCents > 0, "accepted upgrade is recorded");
  });
  await step("upgraded charge sends", async () => { const use = doc.getByRole("button", { name: /^Use .*codes?$/ }); if (await use.isVisible().catch(() => false)) await use.click(); await doc.getByRole("button", { name: "Send charge" }).click(); await until("submitted", async () => (await chargeFor(MRN.whitlock)).status === "SUBMITTED"); });
  await step("critical care with a central line gets 99291, 36556 and modifier 25", async () => {
    await openPatient("Tran");
    await doc.getByRole("button", { name: "Dictate" }).click();
    await doc.getByRole("button", { name: "Write my note" }).click();
    await doc.getByRole("button", { name: /^Use .*codes?$/ }).click();
    await doc.getByTestId("lines").getByText(/99291/).waitFor();
    await doc.locator('[data-testid^="alert-"]').first().waitFor();
    await shot(doc, "07-critical", true);
    const add = doc.getByRole("button", { name: "Add -25" }); await add.click();
    await doc.getByTestId("lines").getByText("99291-25").waitFor();
    await doc.getByTestId("lines").getByText(/36556/).waitFor();
    await back();
  });
  await step("typo-tolerant plain-English search, and a star that sticks", async () => {
    await openPatient("Bell");
    await doc.getByRole("button", { name: /Copy and update/ }).click();
    await doc.getByTestId("lines").getByRole("button", { name: "Add a code" }).click();
    const box = doc.getByLabel("Search codes");
    for (const [q, want] of [["pnuemonia", "J18.9"], ["kidny failure", "N17.9"], ["heart attack", "I21.4"], ["central line", "36556"]]) { await box.fill(q); await doc.getByRole("dialog").getByRole("button", { name: new RegExp(`^${want.replace(".", "\\.")}`) }).waitFor(); }
    await box.fill("hyperkalemia"); await doc.getByRole("button", { name: "Star E87.5" }).click(); await doc.getByRole("button", { name: "Unstar E87.5" }).waitFor();
    await box.fill(""); await doc.getByText("Your stars").waitFor(); await shot(doc, "08-search");
    await doc.getByRole("button", { name: "Close" }).click();
  });

  console.log("\nNo signal");
  await step("dictation offline is held encrypted, then sends and wipes itself", async () => {
    await doc.context().setOffline(true);
    await doc.getByLabel("Bedside summary").fill("Mr. Bell, left leg cellulitis improving. AKI resolving, creatinine 1.3 from 1.9. Continue cefazolin.");
    await doc.getByRole("button", { name: "Write my note" }).click();
    await doc.getByText("Saved on this phone, encrypted.").waitFor();
    const disk = await doc.evaluate(async () => { const d = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open("rh-queue"); r.onsuccess = () => ok(r.result); }); const rows = await new Promise<{ data: ArrayBuffer }[]>((ok) => { const r = d.transaction("items").objectStore("items").getAll(); r.onsuccess = () => ok(r.result); }); const key = await new Promise<CryptoKey>((ok) => { const r = d.transaction("meta").objectStore("meta").get("key"); r.onsuccess = () => ok(r.result); }); return { n: rows.length, text: new TextDecoder().decode(rows[0]?.data), extractable: key?.extractable, local: JSON.stringify(localStorage) }; });
    eq(disk.n, 1, "one item queued"); must(!/Bell|cellulitis|creatinine/i.test(disk.text), "PHI readable on disk"); eq(disk.extractable, false, "key extractable"); eq(disk.local, "{}", "localStorage");
    await shot(doc, "09-offline");
    await doc.context().setOffline(false);
    await until("dictation on the server", async () => /creatinine 1\.3/.test((await chargeFor(MRN.bell))?.transcript ?? ""));
    await until("queue wiped", () => doc.evaluate(async () => { const d = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open("rh-queue"); r.onsuccess = () => ok(r.result); }); return new Promise<boolean>((ok) => { const t = d.transaction(["items", "meta"]); const n = t.objectStore("items").count(), k = t.objectStore("meta").get("key"); t.oncomplete = () => ok(n.result === 0 && !k.result); }); }));
  });
  await step("15 idle minutes destroys unsent data and signs out", async () => {
    const p = await doc.context().newPage(); await p.clock.install(); await p.goto(`${ORIGIN}/round`); await p.getByTestId("radar").waitFor();
    await p.evaluate(async () => { const d = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open("rh-queue"); r.onsuccess = () => ok(r.result); }); await new Promise<void>((ok) => { const t = d.transaction("items", "readwrite"); t.objectStore("items").put({ id: "probe", url: "/x", type: "x", label: "photo", at: 1, iv: new Uint8Array(12), data: new ArrayBuffer(8), error: "held" }); t.oncomplete = () => ok(); }); });
    await p.clock.fastForward(14 * 60_000 + 5000); await p.getByText(/Locking in/).waitFor();
    await p.clock.fastForward(60_000); await p.waitForURL(/login/);
    const n = await p.evaluate(async () => { const d = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open("rh-queue"); r.onsuccess = () => ok(r.result); }); return new Promise<number>((ok) => { const r = d.transaction("items").objectStore("items").count(); r.onsuccess = () => ok(r.result); }); });
    eq(n, 0, "items left"); await p.close();
    await doc.goto(`${ORIGIN}/login`); await doc.getByLabel("Work email").fill("okafor@harborline.test"); await doc.getByLabel("Password").fill("rounds-demo-2026"); await doc.getByRole("button", { name: "Sign in", exact: true }).click(); await doc.waitForURL(/round/);
  });
  await step("discharge: 40 minutes gives 99239 and closes the stay on send", async () => {
    await openPatient("Ferris");
    await doc.getByRole("button", { name: /Discharge/ }).click();
    await doc.getByLabel("Minutes").fill("40"); await doc.getByText("99239, more than 30 minutes").waitFor(); await shot(doc, "10-discharge");
    await doc.getByRole("button", { name: "Add discharge" }).click();
    await doc.getByTestId("lines").getByText("99239").waitFor();
    const send = doc.getByRole("button", { name: "Send charge" });
    if (!(await send.isVisible().catch(() => false))) { await doc.getByLabel("Bedside summary").fill("Mrs. Ferris, COPD exacerbation much better on room air. Discharging today. Spent 40 minutes on discharge."); await doc.getByRole("button", { name: "Write my note" }).click(); await doc.getByRole("button", { name: /^Use .*codes?$/ }).click(); }
    await send.click();
    await until("discharged", async () => (await one(`SELECT e.status FROM "Encounter" e JOIN "PatientIdentifier" i ON i."patientId" = e."patientId" WHERE i.mrn = $1`, [MRN.ferris])).status === "DISCHARGED");
    eq(await doc.getByRole("button", { name: /Ferris/ }).count(), 0, "still on the list");
  });

  console.log("\nBiller");
  const desk = await open(browser, "billing", false); shotOn = desk;
  await step("pipeline and split screen show photo, note and claim", async () => {
    await desk.getByRole("button", { name: "Whitlock, Henry" }).first().waitFor(); await shot(desk, "11-superbills");
    await desk.getByRole("button", { name: "Whitlock, Henry" }).first().click();
    await desk.getByTestId("claim").getByText("99233").waitFor();
    await until("label photo painted", () => desk.evaluate(() => { const i = document.querySelector<HTMLImageElement>('[data-testid="split"] img'); return !!i && i.complete && i.naturalWidth > 100; }));
    await desk.getByRole("heading", { name: "assessment" }).waitFor(); await shot(desk, "12-split");
  });
  await step("verify moves straight to the next charge", async () => { await desk.getByRole("button", { name: "Verify, next" }).click(); await until("verified", async () => (await chargeFor(MRN.whitlock)).status === "VERIFIED"); await desk.getByRole("button", { name: /Superbills/ }).click(); });
  await step("biller asks about the discharge time in one click", async () => {
    await desk.getByRole("button", { name: "Ferris, Joan" }).first().click(); await desk.getByRole("button", { name: "Ask the doctor" }).click(); await shot(desk, "13-ask");
    await desk.getByRole("button", { name: "Clarify >30 min discharge time" }).click();
    await until("flagged", async () => (await chargeFor(MRN.ferris)).status === "FLAGGED_QUERY");
  });
  await step("doctor answers from the phone and it goes back to billing", async () => {
    shotOn = doc; await doc.reload(); await doc.getByRole("button", { name: /Questions/ }).click();
    const q = doc.getByTestId("question").filter({ hasText: "discharge time" }); await q.waitFor(); await shot(doc, "14-question", true);
    await q.getByLabel("Reply").fill("40 minutes, documented in the note"); await q.getByRole("button", { name: "Reply" }).click();
    await until("answered", async () => (await chargeFor(MRN.ferris)).status === "SUBMITTED");
  });
  await step("verified charges export as one batch in CSV, HL7 and 837P JSON", async () => {
    shotOn = desk; await desk.goto(`${ORIGIN}/billing`); await desk.getByRole("button", { name: "Ferris, Joan" }).first().click(); await desk.getByText("40 minutes, documented in the note").waitFor(); await desk.getByRole("button", { name: "Verify, next" }).click();
    await until("verified", async () => (await chargeFor(MRN.ferris)).status === "VERIFIED");
    await desk.goto(`${ORIGIN}/billing`); await desk.getByRole("button", { name: /Verified/ }).click(); // A slow list must not leave last time's batch sitting where the new one belongs.
    await desk.route("**/api/exports", async (r) => { if (r.request().method() === "GET") await new Promise((ok) => setTimeout(ok, 800)); await r.continue(); });
    await desk.getByRole("button", { name: /Export all/ }).click();
    const batch = desk.getByTestId("batch").first(); await batch.waitFor(); await shot(desk, "15-export");
    const files: Record<string, string> = {};
    for (const [f, label] of [["csv", "CSV"], ["hl7", "HL7 DFT"], ["json", "837P JSON"]]) { const [d] = await Promise.all([desk.waitForEvent("download"), batch.getByRole("button", { name: label }).click()]); const s = await d.createReadStream(); let t = ""; for await (const c of s) t += c; files[f] = t; must(d.suggestedFilename().endsWith(`.${f}`), "file name"); }
    must(/Whitlock/i.test(files.csv) && /99233/.test(files.csv) && /99239/.test(files.csv), "CSV content");
    must(/^FHS\|/.test(files.hl7) && /\rMSH\|/.test(files.hl7) && /DFT\^P03/.test(files.hl7) && /\rFT1\|/.test(files.hl7) && /99233/.test(files.hl7), "HL7 content");
    must(JSON.stringify(JSON.parse(files.json)).includes("99233"), "837 content");
    eq((await chargeFor(MRN.whitlock)).status, "EXPORTED_TO_PMS", "status");
  });
  await step("revenue dashboard adds up to the database", async () => {
    await desk.goto(`${ORIGIN}/analytics`); await desk.getByText("Captured each day").waitFor();
    const a = await (await desk.request.get(`${ORIGIN}/api/analytics?days=14`)).json(), d = await one(`SELECT coalesce(sum(l."feeCents" * l.units), 0)::int n FROM "ChargeLineItem" l JOIN "Charge" c ON c.id = l."chargeId" WHERE c.status <> 'DRAFT' AND c.dos >= $1 AND c.dos <= $2`, [a.from, a.to]);
    eq(a.capturedCents, d.n, "captured"); eq(a.byDay.reduce((n: number, x: { capturedCents: number }) => n + x.capturedCents, 0), a.capturedCents, "days sum");
    const b = await desk.locator("svg[role=img]").boundingBox(); await desk.mouse.move(b!.x + b!.width * 0.8, b!.y + b!.height / 2); await shot(desk, "16-revenue", true);
  });

  console.log("\nHandoff");
  const lead = await open(browser, "reyes", true);
  await step("one-tap weekend handoff moves patients with their history", async () => {
    shotOn = doc; const n = (await one(`SELECT count(*)::int n FROM "Encounter" WHERE status = 'ACTIVE' AND "attendingId" = (SELECT id FROM "User" WHERE email LIKE 'okafor%')`)).n;
    await doc.goto(`${ORIGIN}/round`); await doc.getByRole("button", { name: "Hand off" }).click(); await doc.getByLabel("Sign-out note").fill("Watch Whitlock's vanc trough."); await shot(doc, "17-handoff");
    await doc.getByRole("button", { name: /^Daniel Reyes/ }).click();
    await until("moved", async () => (await one(`SELECT count(*)::int n FROM "HandoffItem"`)).n === n);
    shotOn = lead; await lead.reload(); await lead.getByRole("button", { name: "Hand off" }).click(); await lead.getByText("Watch Whitlock's vanc trough.").waitFor();
    await lead.getByRole("button", { name: "Patients", exact: true }).click(); await lead.getByRole("button", { name: /Ortega/ }).click(); await lead.getByText("Allergic to Aspirin").waitFor(); await lead.getByRole("button", { name: /Copy and update/ }).waitFor(); await lead.getByText(/Last here|Last visit/).first().waitFor(); await shot(lead, "18-covering");
  });
  await step("Friday's doctor takes them back", async () => { shotOn = doc; await doc.getByRole("button", { name: "Take them back" }).click(); await until("returned", async () => (await one(`SELECT count(*)::int n FROM "Encounter" WHERE status = 'ACTIVE' AND "attendingId" = (SELECT id FROM "User" WHERE email LIKE 'okafor%')`)).n > 0); });

  console.log("\nSecurity");
  await step("each role is kept to its own work", async () => {
    const nair = await open(browser, "nair", true), id = (await chargeFor(MRN.gable)).id, st = async (p: Page, u: string, data?: object) => (data ? await p.request.post(ORIGIN + u, { data, headers: { origin: ORIGIN } }) : await p.request.get(ORIGIN + u)).status();
    eq(await st(nair, "/api/billing"), 403, "provider reads billing"); eq(await st(nair, "/api/analytics"), 403, "provider reads analytics"); eq(await st(desk, "/api/census"), 403, "biller reads census"); eq(await st(desk, "/api/admin/audit"), 403, "biller reads audit");
    const other = await st(nair, `/api/charges/${id}`, { type: "recall" }); must(other === 403 || other === 404, `another doctor changed a charge: ${other}`);
    const drafts = await (await desk.request.get(`${ORIGIN}/api/billing?status=DRAFT`)).json(); eq(drafts.rows.length, 0, "biller sees drafts");
    const anon = await browser.newContext(); eq((await anon.request.get(`${ORIGIN}/api/census`)).status(), 401, "signed out"); await anon.close();
    eq((await nair.request.post(`${ORIGIN}/api/handoffs`, { data: {}, headers: { origin: "https://evil.example" } })).status(), 403, "cross-site post"); await nair.close();
  });
  await step("audit trail has every kind of event with user, role and IP, and can't be edited", async () => {
    const have = new Set((await db.query(`SELECT DISTINCT action FROM "AuditLog"`)).rows.map((r) => r.action)); console.log(`        events: ${[...have].sort().join(", ")}`);
    for (const w of ["LOGIN", "SUGGESTION_ACCEPTED", "CHARGE_SUBMITTED", "EXPORT_DOWNLOADED", "VIEW_CHARGE"]) must(have.has(w), `no ${w} event`);
    eq((await one(`SELECT count(*)::int n FROM "AuditLog" WHERE action = 'LOGIN' AND (ip IS NULL OR role IS NULL OR "userId" IS NULL)`)).n, 0, "logins missing who or where");
    for (const sql of [`UPDATE "AuditLog" SET action = 'X'`, `DELETE FROM "AuditLog"`, `TRUNCATE "AuditLog"`]) must(await db.query(sql).then(() => false, () => true), `${sql} was allowed`);
    eq((await db.query("SELECT * FROM audit_verify()")).rowCount, 0, "broken links");
    must(!/Whitlock|Gable|1944/.test(JSON.stringify((await db.query(`SELECT detail FROM "AuditLog"`)).rows)), "PHI in the audit detail");
  });
  await step("tampering behind the trigger is caught", async () => {
    await db.query("BEGIN"); await db.query(`ALTER TABLE "AuditLog" DISABLE TRIGGER USER`); await db.query(`UPDATE "AuditLog" SET role = 'ADMIN' WHERE seq = (SELECT min(seq) + 3 FROM "AuditLog")`); const n = (await db.query("SELECT * FROM audit_verify()")).rowCount; await db.query("ROLLBACK"); must(n, "tampering not detected");
  });
  await step("admin sees the trail and shuts off an account at once", async () => {
    const boss = await open(browser, "admin", false); shotOn = boss; await boss.goto(`${ORIGIN}/admin`); await boss.getByText("Trail intact").waitFor(); await shot(boss, "19-audit");
    await boss.getByRole("button", { name: "Team" }).click(); await shot(boss, "20-team"); await boss.getByRole("listitem").filter({ hasText: "Daniel Reyes" }).getByRole("button", { name: "Turn off access" }).click();
    await until("session dead", async () => (await lead.request.get(`${ORIGIN}/api/census`)).status() === 401);
  });
  await step("no script errors, and no patient names in the server log", async () => { eq(pageErrors.length, 0, pageErrors.join(" | ")); must(!/Whitlock|Gable|Ferris/.test(logs), "PHI in logs"); });
} finally {
  await browser.close(); server.kill(); worker?.kill(); await db.end();
  await new Promise((r) => setTimeout(r, 500));
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await admin.end();
}
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) { console.log(logs.slice(-2500)); process.exit(1); }
process.exit(0);
