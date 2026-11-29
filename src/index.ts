import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { loadConfig } from "./config.ts";
import { deriveGuide } from "./support/derive.ts";
import type { Item } from "./support/model.ts";
import { renderMarkdown, renderNative } from "./support/render.ts";
import { fetchAbilities, fetchEvidence, fetchHeroes, fetchItemDetails, fetchLivePatch, fetchMeta, fetchNeutralUnlocks, fetchValveItems, mapConcurrent } from "./support/source.ts";

const { values } = parseArgs({
  options: { output: { type: "string", default: "dist" }, limit: { type: "string" } },
});
const limit = values.limit === undefined ? undefined : Number(values.limit);
if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) throw new Error("--limit must be a positive integer.");

const config = await loadConfig();
const [heroes, itemIndex, live] = await Promise.all([fetchHeroes(), fetchValveItems(), fetchLivePatch()]);
const [order, unlocks] = await Promise.all([fetchMeta(heroes, live), fetchNeutralUnlocks(live.family)]);
const output = resolve(values.output);
const generatedAt = new Date().toISOString();
const items = new Map<number, Item>();
const neutralTiers = new Map([...new Set([...itemIndex.values()].map(({ tier }) => tier).filter((tier) => tier > 0))]
  .map((tier) => [tier, unlocks.get(tier)]));
const abilities = new Map<number, Awaited<ReturnType<typeof fetchAbilities>>>();
const targets = order.slice(0, limit);
const evidenceMatches = limit === undefined ? config.evidenceMatches :
  Math.min(config.evidenceMatches, Math.max(500, limit * 60));
const manifest = {
  schemaVersion: 1,
  patch: live.name,
  generatedAt,
  cohortStarts: new Date(live.cohortStarts * 1_000).toISOString(),
  order: "Current-patch ranked All Pick Divine and Immortal pick share within position, then win rate.",
  fullRoster: limit === undefined,
  requested: targets.length,
  guides: [] as {
    hero: string; heroId: number; position: number; rank: number; matches: number; replaySample: number; replayWins: number;
    build: string; guide: string;
  }[],
  missing: [] as {
    hero: string; heroId: number; position: number; rank: number; matches: number; replaySample: number; replayWins: number; reason: string;
  }[],
};

await Promise.all([mkdir(resolve(output, "builds"), { recursive: true }), mkdir(resolve(output, "guides"), { recursive: true })]);
console.log(`Patch ${live.name}. Evaluating ${targets.length} hero-role pairs in META order.`);
const samples = await fetchEvidence(targets.filter((entry) => entry.matches >= config.minMatches),
  live.cohortStarts, config, evidenceMatches);
for (let offset = 0; offset < targets.length; offset += 4) {
  const batch = targets.slice(offset, offset + 4);
  const results = batch.map((entry) => ({ entry, sample: samples.get(entry.rank) ?? [] }));
  const itemIds = results.flatMap(({ sample }) => sample.flatMap(({ purchases, neutrals }) =>
    [...purchases, ...neutrals].map(({ id }) => id)));
  const heroDetails = [...new Map(results.filter(({ entry, sample }) =>
    sample.length >= config.minMatches && !abilities.has(entry.hero.id)).map(({ entry }) => [entry.hero.id, entry.hero])).values()];
  await Promise.all([
    fetchItemDetails(itemIds, itemIndex, items),
    mapConcurrent(heroDetails, 4, async (hero) => { abilities.set(hero.id, await fetchAbilities(hero)); }),
  ]);

  for (const { entry, sample } of results) {
    const record = {
      hero: entry.hero.name, heroId: entry.hero.id, position: entry.position, rank: entry.rank,
      matches: entry.matches, replaySample: sample.length, replayWins: sample.filter(({ win }) => win).length,
    };
    const guide = deriveGuide(entry, live.name, generatedAt, sample, items, abilities.get(entry.hero.id) ?? new Map(), config, neutralTiers);
    if (!guide) {
      const reason = entry.matches < config.minMatches ? "Ranked cohort below minimum" :
        sample.length < config.minMatches ? "Current-patch ranked replay sample below minimum" : "No supported recommendations in the replay sample";
      manifest.missing.push({ ...record, reason });
      console.log(`#${entry.rank} ${entry.hero.name} pos ${entry.position}: ${reason} (${sample.length} replays).`);
      continue;
    }
    const localId = 1_700_000_000 + entry.hero.id * 10 + entry.position;
    const build = `builds/${entry.hero.key}_${localId}.build`;
    const written = `guides/${entry.hero.key}-pos${entry.position}.md`;
    await Promise.all([
      Bun.write(resolve(output, build), renderNative(guide)),
      Bun.write(resolve(output, written), renderMarkdown(guide)),
    ]);
    manifest.guides.push({ ...record, build, guide: written });
    console.log(`#${entry.rank} ${entry.hero.name} pos ${entry.position}: ${sample.length} replays.`);
  }
}
if ((await fetchLivePatch()).name !== live.name) {
  throw new Error(`Valve changed the patch while generating ${live.name}. Generate a new bundle on the current patch.`);
}
await Bun.write(resolve(output, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`Generated ${manifest.guides.length} of ${manifest.requested} guides. ${manifest.missing.length} lacked evidence.`);
if (!manifest.guides.length) throw new Error("No publishable guides. See dist/manifest.json for evidence gaps.");
