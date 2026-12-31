import { describe, expect, it } from "vitest";
import { toCsv, toHl7, to837Json, type Batch } from "../src/lib/export/build";

const batch = {
  id: "b1", createdAt: new Date("2026-03-02T15:00:00Z"),
  claims: [{
    id: "c1", dos: new Date("2026-03-01"), admitDate: new Date("2026-02-27"), dischargeDate: null,
    patient: { id: "p1", firstName: "Ann|Marie", lastName: "=HYPERLINK(1)", dob: new Date("1950-01-02"), gender: "F", mrn: "M1", primary: ["Aetna", "W1", "G1"], secondary: [null, null] },
    provider: { firstName: "Maya", lastName: "Okafor", npi: "1234567893" },
    facility: { name: "Mercy & General", npi: "1", address: "1 A St", city: "P", state: "NY", zip: "10000" }, practice: { name: "Harborline", npi: "2", taxId: "00" },
    dx: [{ code: "I50.23", label: "Heart failure" }, { code: "J18.9", label: "Pneumonia" }],
    services: [{ code: "99233", label: "Visit", modifiers: ["25"], units: 1, feeCents: 11600 }, { code: "36556", label: "Line", modifiers: [], units: 1, feeCents: 8400 }],
  }],
} as unknown as Batch;

describe("exports", () => {
  it("disarms spreadsheet formulas in the CSV", () => expect(toCsv(batch)).not.toMatch(/(^|[,"\n])=HYPERLINK/));
  it("writes one FT1 per service, with modifiers and escaped delimiters", () => {
    const seg = toHl7(batch).split("\r"), ft1 = seg.filter((s) => s.startsWith("FT1"));
    expect(ft1).toHaveLength(2);
    expect(ft1[0].split("|")[7]).toMatch(/^99233\^/); // FT1-7 transaction code
    expect(ft1[0].split("|")[25]).toMatch(/^99233\^/); // FT1-25 procedure
    expect(ft1[0].split("|")[26]).toBe("25"); // FT1-26 modifier
    expect(seg.find((s) => s.startsWith("PID"))).toContain("Ann\\F\\Marie");
    expect(seg.find((s) => s.startsWith("PV1"))!.split("|")[44]).toBe("20260227"); // PV1-44 admit
    expect(seg.find((s) => s.startsWith("IN1"))!.split("|")[36]).toBe("W1"); // IN1-36 policy number
  });
  it("totals the claim and marks the first diagnosis as principal", () => {
    const c = JSON.parse(to837Json(batch)).claims[0].loop2300_claim;
    expect(Number(c.CLM.totalCharge)).toBe(200);
    expect(c.HI.map((h: { qualifier: string; code: string }) => `${h.qualifier}:${h.code}`)).toEqual(["ABK:I5023", "ABF:J189"]);
  });
});
