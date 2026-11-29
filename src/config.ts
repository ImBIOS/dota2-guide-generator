import { z } from "zod";

const configSchema = z.object({
  minMatches: z.number().int().min(2),
  minChoiceMatches: z.number().int().min(2),
  minPickRate: z.number().min(0).max(1),
  samplesPerGuide: z.number().int().min(2).max(100),
  evidenceMatches: z.number().int().min(100).max(10_000),
}).refine(({ minChoiceMatches, minMatches, samplesPerGuide }) =>
  minChoiceMatches <= minMatches && minMatches <= samplesPerGuide);

export type GeneratorConfig = z.infer<typeof configSchema>;

export async function loadConfig(path = "config.json"): Promise<GeneratorConfig> {
  return configSchema.parse(await Bun.file(path).json());
}
