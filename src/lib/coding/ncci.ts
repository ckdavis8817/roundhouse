/**
 * Starter bundling rules, hand-written from common hospital scenarios. This is NOT the NCCI edit file.
 * CMS publishes that quarterly; load it before relying on these checks for payment.
 */
export type Edit = { column1: string; column2: string; modifier: "59" | null; why: string };
export const EDITS: Edit[] = [
  { column1: "32555", column2: "32554", modifier: "59", why: "Two thoracentesis codes on one day only stand when they were on different sides or at separate times." },
  { column1: "49083", column2: "49082", modifier: "59", why: "Two paracentesis codes on one day only stand when they were separate sessions." },
  { column1: "32551", column2: "32555", modifier: "59", why: "Draining and then placing a tube on the same side is one service. A different side is separate." },
  { column1: "32551", column2: "32554", modifier: "59", why: "Draining and then placing a tube on the same side is one service. A different side is separate." },
  { column1: "11042", column2: "97597", modifier: "59", why: "Two debridement codes only stand when they were on different wounds." },
  { column1: "31624", column2: "31622", modifier: null, why: "The look-only scope is part of the scope with lung washing." },
  { column1: "32555", column2: "76942", modifier: null, why: "Imaging guidance is already inside this code." },
  { column1: "49083", column2: "76942", modifier: null, why: "Imaging guidance is already inside this code." },
  { column1: "90937", column2: "90935", modifier: null, why: "Bill one dialysis evaluation code per day." },
  { column1: "99291", column2: "94002", modifier: null, why: "Ventilator management is included in critical care." },
  { column1: "99291", column2: "94003", modifier: null, why: "Ventilator management is included in critical care." },
];
/** The physician bills only the reading in a hospital, so these need -26. */
export const NEEDS_26 = new Set(["76937", "76942", "93306", "93308", "93312", "93458"]);
export const DIALYSIS = new Set(["90935", "90937", "90945"]);
