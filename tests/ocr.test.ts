import { expect, it } from "vitest";
import { engine } from "@/lib/ai";
import { stickerPng } from "../scripts/sticker-image";

it("reads a label image end to end", async () => {
  const png = await stickerPng({ name: "O'Brien, Kathleen", dob: "03/14/1951", sex: "F", mrn: "MG448210", facility: "Mercy General Hospital", room: "412-B", admit: "12/28/2026", attending: "OKAFOR", ins: "Medicare Part B", sub: "1EG4TE5MK73", ins2: "AARP Supplement", sub2: "88120045" }, { tilt: 1 });
  const s = await (await engine()).readSticker([{ mime: "image/png", data: png }]);
  expect(s).toMatchObject({ firstName: "Kathleen", dob: "1951-03-14", gender: "F", mrn: "MG448210", room: "412-B", admitDate: "2026-12-28", primaryCarrier: "Medicare Part B", secondaryCarrier: "AARP Supplement", secondarySubscriberId: "88120045" });
  expect(s.lastName?.replace(/[^A-Za-z]/g, "")).toBe("OBrien");
}, 60000);
it("leaves a smudged birth date blank", async () => {
  const png = await stickerPng({ name: "Doe, Sam", dob: "01/01/1960", sex: "M", mrn: "MG100200", facility: "Mercy General Hospital", room: "101-A", admit: "12/28/2026", attending: "OKAFOR", ins: "Aetna", sub: "W123456789" }, { smudge: true });
  expect((await (await engine()).readSticker([{ mime: "image/png", data: png }])).dob).toBeNull();
}, 60000);
