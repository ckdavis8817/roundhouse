import OpenAI from "openai";
import { zodResponseFormat } from "openai/helpers/zod";
import type { z } from "zod";
import { FactsSchema } from "../coding/facts";
import { DICTATION_PROMPT, STICKER_PROMPT, StickerSchema, type AiEngine, type Transcriber } from "./types";

export function openaiEngine(): AiEngine {
  const client = new OpenAI({ timeout: 90_000 });
  const model: string = process.env.OPENAI_MODEL ?? "";
  if (!model) throw new Error("Set OPENAI_MODEL");

  async function ask<T extends z.ZodType>(schema: T, name: string, system: string, content: OpenAI.Chat.ChatCompletionContentPart[]): Promise<z.infer<T>> {
    const res = await client.chat.completions.parse({
      model, store: false, response_format: zodResponseFormat(schema, name),
      messages: [{ role: "system", content: system }, { role: "user", content }],
    });
    const parsed = res.choices[0]?.message.parsed;
    if (!parsed) throw new Error("Model returned no usable answer");
    return schema.parse(parsed);
  }

  return {
    name: `openai:${model}`,
    readSticker: (pages) => ask(StickerSchema, "sticker", STICKER_PROMPT, pages.map((p) => ({ type: "image_url", image_url: { url: `data:${p.mime};base64,${p.data.toString("base64")}` } }))),
    readDictation: (t, c) => ask(FactsSchema, "facts", `${DICTATION_PROMPT}\n\nPreferred codes when they fit:\n${c.codes}`, [{ type: "text", text: `Hospital day ${c.hospitalDay}.\n<dictation>\n${t}\n</dictation>` }]),
  };
}

export function openaiTranscriber(model: string): Transcriber {
  const client = new OpenAI({ timeout: 90_000 });
  return { transcribe: async (file) => (await client.audio.transcriptions.create({ file, model, language: "en" })).text };
}
