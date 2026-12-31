import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { FactsSchema } from "../coding/facts";
import { DICTATION_PROMPT, STICKER_PROMPT, StickerSchema, type AiEngine } from "./types";

export function anthropicEngine(): AiEngine {
  const client = new Anthropic({ timeout: 90_000 });
  const model = process.env.ANTHROPIC_MODEL || "claude-opus-5-6";

  async function ask<T extends z.ZodType>(schema: T, system: string, content: Anthropic.Beta.BetaContentBlockParam[], effort: "low" | "medium"): Promise<z.infer<T>> {
    const res = await client.beta.messages.parse({
      model, max_tokens: 16000, system,
      // Clinical text can trip a safety classifier. The API then retries on its default fallback model.
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort, format: betaZodOutputFormat(schema) },
      messages: [{ role: "user", content }],
    });
    if (res.stop_reason !== "end_turn" || !res.parsed_output) throw new Error(`Model stopped early (${res.stop_reason})`);
    return schema.parse(res.parsed_output);
  }

  return {
    name: `anthropic:${model}`,
    readSticker: (pages) => ask(StickerSchema, STICKER_PROMPT, [
      ...pages.map((p) => ({ type: "image" as const, source: { type: "base64" as const, media_type: p.mime, data: p.data.toString("base64") } })),
      { type: "text", text: "Extract the fields." },
    ], "low"),
    readDictation: (t, c) => ask(FactsSchema, `${DICTATION_PROMPT}\n\nPreferred codes when they fit:\n${c.codes}`, [{ type: "text", text: `Hospital day ${c.hospitalDay}.\n<dictation>\n${t}\n</dictation>` }], "medium"),
  };
}
