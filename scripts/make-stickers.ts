import { mkdir, writeFile } from "node:fs/promises";
import { addDays, todayIn } from "../src/lib/dates";
import { stickerPng, type StickerData } from "./sticker-image";

const today = todayIn("America/New_York");
const us = (s: string) => { const [y, m, d] = s.split("-"); return `${m}/${d}/${y}`; };
const base = { facility: "Mercy General Hospital", admit: us(today), attending: "OKAFOR" };
/** A morning's burst: three new people, one readmission, one already on the list, one unreadable birth date. */
export const burst: (StickerData & { smudge?: boolean; tilt?: number })[] = [
  { ...base, name: "Castellano, Rita", dob: "04/18/1950", sex: "F", mrn: "MG449001", room: "401-A", ins: "Medicare Part B", sub: "4WX7YZ2AB56", ins2: "Mutual of Omaha", sub2: "MO559120", tilt: 1 },
  { ...base, name: "Whitfield, Aaron", dob: "12/05/1969", sex: "M", mrn: "MG449002", room: "403-B", ins: "Aetna PPO", sub: "W330188274", grp: "0911827", tilt: -1 },
  { ...base, name: "Nguyen, Thi", dob: "07/30/1943", sex: "F", mrn: "MG449003", room: "407-A", admit: us(addDays(today, -1)), ins: "Humana Medicare Advantage", sub: "H77120983" },
  { ...base, name: "Pruitt, Harold", dob: "05/09/1947", sex: "M", mrn: "MG447021", room: "409-A", ins: "Medicare Part B", sub: "2AB7CD1EF34" },
  { ...base, name: "Gable, Dorothy", dob: "06/02/1944", sex: "F", mrn: "MG448210", room: "412-B", admit: us(addDays(today, -2)), ins: "Medicare Part B", sub: "1EG4TE5MK73" },
  { ...base, name: "Solano, Victor", dob: "09/09/1961", sex: "M", mrn: "MG449006", room: "415-A", ins: "Cigna", sub: "U88120017", smudge: true },
];

await mkdir("fixtures/stickers", { recursive: true });
for (const [i, s] of burst.entries()) await writeFile(`fixtures/stickers/${i + 1}-${s.name.split(",")[0].toLowerCase()}.png`, await stickerPng(s, s));
console.log(`Wrote ${burst.length} labels to fixtures/stickers`);
