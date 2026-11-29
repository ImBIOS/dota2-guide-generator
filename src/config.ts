import { z } from "zod";

const configSchema = z.object({
  minMatches: z.number().int().min(2),
  minChoiceMatches: z.number().int().min(2),
  minPickRate: z.number().min(0).max(1),
  samplesPerGuide: z.number().int().min(2).max(100),
  evidencePageDepth: z.number().int().min(10).max(100),
}).refine(({ minChoiceMatches, minMatches, samplesPerGuide, evidencePageDepth }) =>
  minChoiceMatches <= minMatches && minMatches <= samplesPerGuide && samplesPerGuide <= evidencePageDepth);

export type GeneratorConfig = z.infer<typeof configSchema>;

export async function loadConfig(path = "config.json"): Promise<GeneratorConfig> {
  return configSchema.parse(await Bun.file(path).json());
}
