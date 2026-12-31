import type { CodeDictionary } from "@/generated/prisma/client";
import { db, type Tx } from "./db";

export async function lookup(tx: Tx | typeof db, codes: string[]) {
  return new Map((await tx.codeDictionary.findMany({ where: { code: { in: [...new Set(codes)] } } })).map((c) => [c.code, c]));
}

let all: Map<string, CodeDictionary> | undefined;
/** Whole dictionary, cached. Fine for a starter set; query by code once a full set is loaded. */
export async function dictionary() {
  if (!all?.size) all = new Map((await db.codeDictionary.findMany()).map((c) => [c.code, c]));
  return all;
}

export type CodeHit = { code: string; kind: "ICD10" | "CPT"; label: string; feeCents: number };
/** Every word must land somewhere, but spelling can be off ("nemonia", "hart failure"). */
export async function searchCodes(q: string, kind?: "ICD10" | "CPT"): Promise<CodeHit[]> {
  const query = q.toLowerCase().replace(/[^a-z0-9. ]+/g, " ").trim().slice(0, 80);
  if (query.length < 2) return [];
  return db.$queryRaw<CodeHit[]>`
    WITH words AS (SELECT DISTINCT w FROM unnest(string_to_array(${query}, ' ')) w WHERE length(w) > 1),
    scored AS (
      SELECT d.code, d.kind::text AS kind, d.label, d."feeCents",
        min(word_similarity(w, d."searchText")) AS worst, avg(word_similarity(w, d."searchText")) AS mean,
        (lower(d.code) LIKE replace(${query}, ' ', '') || '%') AS exact, similarity(${query}, d."searchText") AS whole
      FROM "CodeDictionary" d CROSS JOIN words
      WHERE ${kind ?? null}::text IS NULL OR d.kind::text = ${kind ?? null}::text
      GROUP BY d.code)
    SELECT code, kind, label, "feeCents" FROM scored
    WHERE exact OR worst >= 0.4 OR mean >= 0.6
    ORDER BY exact DESC, mean DESC, whole DESC, code LIMIT 12`;
}
