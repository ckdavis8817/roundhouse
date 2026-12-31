import { toYmd } from "../dates";

/** One verified charge, flattened. Every exporter reads this and nothing else. */
export type Claim = {
  id: string; dos: Date; admitDate: Date; dischargeDate: Date | null;
  patient: { id: string; firstName: string; lastName: string; dob: Date; gender: string | null; mrn: string | null; primary: [string | null, string | null, string | null]; secondary: [string | null, string | null] };
  provider: { firstName: string; lastName: string; npi: string };
  facility: { name: string; npi: string; address: string; city: string; state: string; zip: string };
  practice: { name: string; npi: string; taxId: string };
  dx: { code: string; label: string }[];
  services: { code: string; label: string; modifiers: string[]; units: number; feeCents: number }[];
};
export type Batch = { id: string; createdAt: Date; claims: Claim[] };

const ymd8 = (d: Date) => toYmd(d).replace(/-/g, "");
const money = (c: number) => (c / 100).toFixed(2);
const stamp = (d: Date) => d.toISOString().replace(/[-:T]/g, "").slice(0, 14);

// ---------- CSV ----------
/** Quotes everything, and defuses values a spreadsheet would run as a formula. */
const cell = (v: unknown) => { const s = String(v ?? ""); return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
export function toCsv(b: Batch) {
  const head = ["batch_id", "charge_id", "date_of_service", "mrn", "patient_last", "patient_first", "dob", "sex", "facility", "facility_npi", "place_of_service", "rendering_provider", "rendering_npi", "payer", "subscriber_id", "group_id", "secondary_payer", "secondary_subscriber_id", "cpt", "mod1", "mod2", "mod3", "mod4", "units", "charge_amount", "dx1", "dx2", "dx3", "dx4"];
  const rows = b.claims.flatMap((c) => c.services.map((s) => [
    b.id, c.id, toYmd(c.dos), c.patient.mrn, c.patient.lastName, c.patient.firstName, toYmd(c.patient.dob), c.patient.gender, c.facility.name, c.facility.npi, "21",
    `${c.provider.lastName}, ${c.provider.firstName}`, c.provider.npi, ...c.patient.primary, ...c.patient.secondary, s.code, ...[0, 1, 2, 3].map((i) => s.modifiers[i]), s.units, money(s.feeCents * s.units), ...[0, 1, 2, 3].map((i) => c.dx[i]?.code),
  ]));
  return [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

// ---------- HL7 v2.5.1 DFT^P03 ----------
const h = (v: unknown) => String(v ?? "").replace(/\\/g, "\\E\\").replace(/\|/g, "\\F\\").replace(/\^/g, "\\S\\").replace(/&/g, "\\T\\").replace(/~/g, "\\R\\").replace(/[\r\n]+/g, " ");
const seg = (...f: string[]) => f.join("|").replace(/\|+$/, "");
export function toHl7(b: Batch) {
  const now = stamp(b.createdAt), out = ["FHS|^~\\&|ROUNDHOUSE", `BHS|^~\\&|ROUNDHOUSE|||||${now}|||${h(b.id)}`];
  b.claims.forEach((c, i) => {
    const doc = `${c.provider.npi}^${h(c.provider.lastName)}^${h(c.provider.firstName)}^^^^^^NPI`;
    out.push(
      seg("MSH", "^~\\&", "ROUNDHOUSE", h(c.practice.name), "PMS", "", now, "", "DFT^P03^DFT_P03", h(`${b.id}-${i + 1}`), "P", "2.5.1"),
      seg("EVN", "P03", now),
      seg("PID", "1", "", `${h(c.patient.mrn)}^^^${h(c.facility.name)}^MR`, "", `${h(c.patient.lastName)}^${h(c.patient.firstName)}`, "", ymd8(c.patient.dob), h(c.patient.gender ?? "U")),
      seg("PV1", "1", "I", h(c.facility.name), "", "", "", doc, "", "", "", "", "", "", "", "", "", "", "", h(c.id), ...Array(24).fill(""), ymd8(c.admitDate), c.dischargeDate ? ymd8(c.dischargeDate) : ""),
      ...c.dx.map((d, n) => seg("DG1", String(n + 1), "", `${h(d.code)}^${h(d.label)}^I10`, "", ymd8(c.dos), "W")),
      ...c.services.map((s, n) => seg("FT1", String(n + 1), h(`${c.id}-${n + 1}`), "", ymd8(c.dos), now, "CG", `${h(s.code)}^${h(s.label)}^C4`, "", "", String(s.units), money(s.feeCents * s.units), money(s.feeCents), "", "", "", h(c.facility.name), "", "", c.dx.slice(0, 4).map((d) => `${h(d.code)}^${h(d.label)}^I10`).join("~"), doc, "", "", "", "", `${h(s.code)}^${h(s.label)}^C4`, s.modifiers.map(h).join("~"))),
      ...(c.patient.primary[0] ? [seg("IN1", "1", h(c.patient.primary[0]), "", h(c.patient.primary[0]), "", "", "", h(c.patient.primary[2]), ...Array(27).fill(""), h(c.patient.primary[1]))] : []),
      ...(c.patient.secondary[0] ? [seg("IN1", "2", h(c.patient.secondary[0]), "", h(c.patient.secondary[0]), ...Array(31).fill(""), h(c.patient.secondary[1]))] : []),
    );
  });
  out.push(`BTS|${b.claims.length}`, "FTS|1");
  return out.join("\r") + "\r";
}

// ---------- X12 837P, as JSON keyed by loop and segment ----------
/** The JSON shape a clearinghouse mapper needs. It is not a wire-ready X12 file: ISA/GS envelopes and payer IDs belong to your clearinghouse. */
export function to837Json(b: Batch) {
  return JSON.stringify({
    transactionSet: "837", implementation: "005010X222A1", BHT: { hierarchicalStructureCode: "0019", purposeCode: "00", referenceId: b.id, date: ymd8(b.createdAt), claimType: "CH" },
    claims: b.claims.map((c) => ({
      loop2010AA_billingProvider: { NM1: { entity: "85", name: c.practice.name, idQualifier: "XX", npi: c.practice.npi }, REF: { qualifier: "EI", taxId: c.practice.taxId } },
      loop2000B_subscriber: { SBR: { payerResponsibility: "P", relationship: "18", groupNumber: c.patient.primary[2] } },
      loop2010BA_subscriberName: { NM1: { entity: "IL", lastName: c.patient.lastName, firstName: c.patient.firstName, idQualifier: "MI", memberId: c.patient.primary[1] }, DMG: { dob: ymd8(c.patient.dob), gender: c.patient.gender ?? "U" } },
      loop2010BB_payer: { NM1: { entity: "PR", name: c.patient.primary[0] } },
      ...(c.patient.secondary[0] && { loop2320_otherSubscriber: { SBR: { payerResponsibility: "S" }, payerName: c.patient.secondary[0], memberId: c.patient.secondary[1] } }),
      loop2300_claim: {
        CLM: { patientControlNumber: c.id, totalCharge: money(c.services.reduce((n, s) => n + s.feeCents * s.units, 0)), placeOfService: "21", facilityCodeQualifier: "B", frequencyCode: "1" },
        DTP: { admission435: ymd8(c.admitDate), ...(c.dischargeDate && { discharge096: ymd8(c.dischargeDate) }) },
        HI: c.dx.slice(0, 12).map((d, i) => ({ qualifier: i ? "ABF" : "ABK", code: d.code.replace(".", "") })),
      },
      loop2310B_renderingProvider: { NM1: { entity: "82", lastName: c.provider.lastName, firstName: c.provider.firstName, idQualifier: "XX", npi: c.provider.npi } },
      loop2310C_serviceFacility: { NM1: { entity: "77", name: c.facility.name, idQualifier: "XX", npi: c.facility.npi }, N3: c.facility.address, N4: { city: c.facility.city, state: c.facility.state, zip: c.facility.zip } },
      loop2400_serviceLines: c.services.map((s, i) => ({ LX: i + 1, SV1: { procedure: { qualifier: "HC", code: s.code, modifiers: s.modifiers.slice(0, 4) }, charge: money(s.feeCents * s.units), unit: "UN", quantity: s.units, diagnosisPointers: c.dx.slice(0, 4).map((_, n) => n + 1) }, DTP472: ymd8(c.dos) })),
    })),
  }, null, 2);
}

export const FORMATS = {
  csv: { build: toCsv, type: "text/csv; charset=utf-8", ext: "csv" },
  hl7: { build: toHl7, type: "application/hl7-v2; charset=utf-8", ext: "hl7" },
  x12: { build: to837Json, type: "application/json; charset=utf-8", ext: "837p.json" },
} as const;
