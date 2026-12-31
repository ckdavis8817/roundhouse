import path from "node:path";
import sharp from "sharp";
import { readDictation } from "./local";
import { parseSticker } from "./sticker-parser";
import type { AiEngine, Transcriber } from "./types";

type Worker = Awaited<ReturnType<(typeof import("tesseract.js"))["createWorker"]>>;
const g = globalThis as unknown as { ocr?: Promise<Worker> };

/** One OCR worker, kept warm. The language file ships in node_modules, so nothing is downloaded. */
async function ocr(data: Buffer) {
  g.ocr ??= import("tesseract.js").then(({ createWorker }) =>
    createWorker("eng", 1, { langPath: path.join(process.cwd(), "node_modules/@tesseract.js-data/eng/4.0.0_best_int"), cacheMethod: "none" }));
  g.ocr.catch(() => { g.ocr = undefined; });
  const img = await sharp(data).rotate().resize({ width: 1600, withoutEnlargement: false }).grayscale().normalize().png().toBuffer();
  return (await (await g.ocr).recognize(img)).data.text;
}

const localEngine: AiEngine = {
  name: "local",
  readSticker: async (pages) => {
    let text = "";
    for (const p of pages) text += `${await ocr(p.data)}\n`;
    return parseSticker(text);
  },
  readDictation: async (t) => readDictation(t),
};

const provider = () => process.env.AI_PROVIDER || "local";
/** PHI may only leave this server once someone has confirmed a signed BAA. */
function requireBaa() {
  if (process.env.AI_BAA_CONFIRMED !== "true") throw new Error("Live AI is off: set AI_BAA_CONFIRMED=true once a BAA with the vendor is signed.");
}

export async function engine(): Promise<AiEngine> {
  if (provider() === "local") return localEngine;
  requireBaa();
  if (provider() === "anthropic") return (await import("./anthropic")).anthropicEngine();
  if (provider() === "openai") return (await import("./openai")).openaiEngine();
  throw new Error(`Unknown AI_PROVIDER "${provider()}"`);
}

export const speechReady = () => Boolean(process.env.OPENAI_TRANSCRIBE_MODEL && process.env.OPENAI_API_KEY && process.env.AI_BAA_CONFIRMED === "true");
export async function transcriber(): Promise<Transcriber | null> {
  return speechReady() ? (await import("./openai")).openaiTranscriber(process.env.OPENAI_TRANSCRIBE_MODEL!) : null;
}
