import { z } from "zod";
import type { GeneratorConfig } from "../config.ts";
import { stratzQuery } from "../stratz/client.ts";
import type { Ability, Hero, Item, MetaEntry, Position, SupportMatch } from "./model.ts";

export const positions = [4, 5] as const;
const natural = z.number().int().nonnegative();
const positive = natural.min(1);
const nullableList = <T>(schema: z.ZodType<T>) => z.array(schema).nullish();
const numberList = nullableList(natural.nullable());
const metaRow = z.object({
  heroId: positive,
  day: z.union([natural, z.string()]),
  matchCount: natural,
  winCount: natural,
}).refine((row) => row.winCount <= row.matchCount);
const metadataSchema = z.object({ heroStats: z.object({ p4: z.array(metaRow), p5: z.array(metaRow) }) });
const replayHeader = z.object({
  startDateTime: positive.nullish(),
  gameMode: z.union([z.string(), natural]).nullish(),
  leagueId: natural.nullish(),
  durationSeconds: natural,
});
const guidePlayer = z.object({
  heroId: positive,
  position: z.string().nullish(),
  isVictory: z.boolean(),
});
const guideReplay = z.object({
  matchId: positive,
  match: replayHeader.nullish(),
});
const guideRows = nullableList(z.object({ guides: nullableList(guideReplay) }));
const replayPlayer = guidePlayer.extend({
  abilities: nullableList(z.object({ abilityId: natural, level: natural })),
  stats: z.object({
    networthPerMinute: numberList,
    itemPurchases: nullableList(z.object({ itemId: natural, time: z.number().int() })),
    inventoryReport: nullableList(z.object({
      neutral0: z.object({ itemId: natural.nullish() }).nullish(),
    }).nullable()),
  }).nullish(),
});
const replayMatch = replayHeader.extend({ id: positive, players: nullableList(replayPlayer) });
const realHero = z.object({
  id: positive,
  name: z.string().regex(/^npc_dota_hero_[a-z0-9_]+$/),
  name_loc: z.string().min(1),
});
const realItem = z.object({
  id: positive,
  name: z.string().regex(/^item_[a-z0-9_]+$/),
  name_loc: z.string(),
  neutral_item_tier: z.number().int(),
});
const realAbility = z.object({
  id: positive,
  name: z.string().regex(/^[a-zA-Z0-9_]+$/),
  name_loc: z.string(),
  desc_loc: z.string(),
  special_values: z.array(z.object({
    name: z.string(),
    values_float: z.array(z.number()).optional(),
    values_int: z.array(z.number()).optional(),
  })).optional(),
});

async function valve<T>(endpoint: string, schema: z.ZodType<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`https://www.dota2.com/datafeed/${endpoint}`, {
      signal: AbortSignal.timeout(25_000),
    }).catch(() => null);
    if (response?.ok) {
      return z.object({ result: z.object({ data: schema }) }).parse(await response.json()).result.data;
    }
    if (attempt >= 3 || (response && response.status < 500 && response.status !== 429)) {
      throw new Error(`Valve ${endpoint} failed: ${response?.status ?? "network error"}`);
    }
    await Bun.sleep(1_000 * 2 ** attempt);
  }
}

export async function fetchHeroes(): Promise<Hero[]> {
  const data = await valve("herolist?language=english", z.object({ heroes: z.array(realHero).min(1) }));
  return data.heroes.map((hero) => ({
    id: hero.id, key: hero.name.replace("npc_dota_hero_", ""), name: hero.name_loc,
  }));
}

export async function fetchLivePatch() {
  const response = await fetch("https://www.dota2.com/datafeed/patchnoteslist?language=english", {
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) throw new Error(`Valve patch list returned HTTP ${response.status}.`);
  const { patches } = z.object({
    patches: z.array(z.object({ patch_number: z.string(), patch_timestamp: positive })).min(1),
  }).parse(await response.json());
  const live = patches.filter((patch) => /^\d+\.\d+[a-z]?$/i.test(patch.patch_number))
    .sort((a, b) => b.patch_timestamp - a.patch_timestamp || b.patch_number.localeCompare(a.patch_number, "en", { numeric: true }))[0];
  if (!live) throw new Error("Valve supplied no recognizable Dota patch.");
  const day = 86_400;
  const family = live.patch_number.replace(/[a-z]$/i, "");
  return {
    name: live.patch_number,
    cohortStarts: Math.ceil(live.patch_timestamp / day + 1) * day,
    family: patches.filter((patch) => patch.patch_number.replace(/[a-z]$/i, "") === family)
      .sort((a, b) => a.patch_timestamp - b.patch_timestamp).map((patch) => patch.patch_number),
  };
}

function dayTimestamp(value: string | number): number {
  if (typeof value === "string" && !/^\d+$/.test(value)) {
    const result = Date.parse(value) / 1_000;
    if (!Number.isFinite(result)) throw new Error(`Unrecognized STRATZ day: ${value}`);
    return result;
  }
  const n = Number(value);
  if (n > 1e12) return n / 1_000;
  if (n > 1e9) return n;
  if (/^20\d{6}$/.test(String(n))) {
    const date = String(n).replace(/^(....)(..)(..)$/, "$1-$2-$3");
    return Date.parse(date) / 1_000;
  }
  if (n >= 10_000 && n <= 100_000) return n * 86_400;
  throw new Error(`Unrecognized STRATZ day: ${value}`);
}

export async function fetchMeta(heroes: Hero[], patch: Awaited<ReturnType<typeof fetchLivePatch>>) {
  const { heroStats } = await stratzQuery(`{
    heroStats {
      ${positions.map((pos) => `p${pos}: winDay(
        take: 14, bracketIds: [DIVINE, IMMORTAL], positionIds: [POSITION_${pos}],
        gameModeIds: [ALL_PICK_RANKED]
      ) { heroId day matchCount winCount }`).join("\n")}
    }
  }`, metadataSchema);
  const rows = positions.flatMap((position) => heroStats[`p${position}`]
    .filter((row) => dayTimestamp(row.day) >= patch.cohortStarts && row.matchCount > 0)
    .map((row) => ({ ...row, position })));
  if (positions.some((pos) => !rows.some((row) => row.position === pos))) {
    throw new Error(`No complete-day Divine and Immortal ranked support META data for ${patch.name}.`);
  }
  const byRole = new Map<string, { matches: number; wins: number }>();
  for (const row of rows) {
    const key = `${row.heroId}:${row.position}`;
    const previous = byRole.get(key) ?? { matches: 0, wins: 0 };
    previous.matches += row.matchCount;
    previous.wins += row.winCount;
    byRole.set(key, previous);
  }
  const matchesByRole = new Map(positions.map((position) => [
    position, rows.filter((row) => row.position === position).reduce((total, row) => total + row.matchCount, 0),
  ]));
  const order = heroes.flatMap((hero) => positions.map((position) => ({
    hero, position, ...byRole.get(`${hero.id}:${position}`) ?? { matches: 0, wins: 0 },
  }))).sort((a, b) => (b.matches / (matchesByRole.get(b.position) || 1)) - (a.matches / (matchesByRole.get(a.position) || 1)) ||
    (b.matches ? b.wins / b.matches : 0) - (a.matches ? a.wins / a.matches : 0) ||
    a.hero.id - b.hero.id || a.position - b.position);
  return order.map((row, index): MetaEntry => ({ ...row, rank: index + 1 }));
}

function eligibleReplay(match: z.infer<typeof replayHeader>, cohortStarts: number): boolean {
  return (match.startDateTime ?? 0) >= cohortStarts && match.durationSeconds > 0 && !match.leagueId &&
    (match.gameMode === "ALL_PICK_RANKED" || match.gameMode === 22);
}

async function discover(entries: MetaEntry[], cohortStarts: number, config: GeneratorConfig) {
  const detail = "matchId match { startDateTime gameMode leagueId durationSeconds }";
  const data = await stratzQuery(`{ heroStats {
    ${entries.map(({ hero, position }, index) => `r${index}: guide(heroId: ${hero.id}, positionId: POSITION_${position}, isPro: false, take: ${config.evidencePageDepth}) {
      guides(take: ${config.evidencePageDepth}) { ${detail} }
    }`).join("\n")}
  } }`, z.object({ heroStats: z.record(z.string(), guideRows) }));
  return entries.map(({ hero, position }, index) => {
    if (!(`r${index}` in data.heroStats)) throw new Error(`Missing STRATZ guide response for ${hero.name} pos ${position}.`);
    const ids = (data.heroStats[`r${index}`] ?? []).flatMap((row) =>
      (row.guides ?? []).filter(({ match }) => match && eligibleReplay(match, cohortStarts))
        .map((entry) => entry.matchId));
    return [...new Set(ids)].slice(0, config.samplesPerGuide);
  });
}

function chunks<T>(values: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(values.length / size) }, (_, index) =>
    values.slice(index * size, (index + 1) * size));
}

function playerEvidence(id: number, duration: number, player: z.infer<typeof replayPlayer>): SupportMatch | undefined {
  const stats = player.stats;
  if (!stats?.itemPurchases?.length && !player.abilities?.length) return;
  const neutrals = (stats?.inventoryReport ?? []).flatMap((row, index) => {
    const neutral = row?.neutral0?.itemId;
    return neutral ? [{ id: neutral, seconds: index * 60 }] : [];
  });
  const skills = new Map((player.abilities ?? [])
    .filter((ability) => ability.level >= 1 && ability.level <= 30)
    .map((ability) => [ability.level, { id: ability.abilityId, level: ability.level }]));
  return {
    id, duration, win: player.isVictory,
    purchaseLog: Boolean(stats?.itemPurchases?.length),
    purchases: (stats?.itemPurchases ?? []).map((row) => ({ id: row.itemId, seconds: row.time })),
    neutrals, netWorth: stats?.networthPerMinute ?? [],
    skills: [...skills.values()].sort((a, b) => a.level - b.level),
  };
}

type MatchGuideResult = { entry: MetaEntry; sample: SupportMatch[] };

export async function fetchEvidence(
  entries: MetaEntry[],
  cohortStarts: number,
  config: GeneratorConfig,
): Promise<MatchGuideResult[]> {
  const candidates = await discover(entries, cohortStarts, config);
  const ids = [...new Set(candidates.flat())];
  const matches = new Map<number, z.infer<typeof replayMatch>>();
  for (const batch of chunks(ids, 10)) {
    const fields = `
      id startDateTime gameMode leagueId durationSeconds
      players { heroId position isVictory abilities { abilityId level } stats {
        itemPurchases { itemId time } networthPerMinute inventoryReport { neutral0 { itemId } }
      } }
    `;
    const data = await stratzQuery(`{ ${batch.map((id) => `m${id}: match(id: ${id}) { ${fields} }`).join("\n")} }`,
      z.record(z.string(), replayMatch.nullable()));
    for (const id of batch) {
      const match = data[`m${id}`];
      if (match === undefined || (match && match.id !== id)) throw new Error(`Unexpected STRATZ response for match ${id}.`);
      if (match && eligibleReplay(match, cohortStarts)) matches.set(match.id, match);
    }
  }
  return entries.map((entry, index) => ({
    entry,
    sample: candidates[index].flatMap((id) => {
      const match = matches.get(id);
      if (!match) return [];
      const player = match.players?.find((p) => p.heroId === entry.hero.id && p.position === `POSITION_${entry.position}`);
      const sample = player && playerEvidence(id, match.durationSeconds, player);
      return sample ? [sample] : [];
    }),
  }));
}

export async function fetchNeutralUnlocks(family: string[]): Promise<Map<number, string>> {
  const lines = await mapConcurrent(family, 4, async (patch) => {
    const response = await fetch(`https://www.dota2.com/datafeed/patchnotes?version=${patch}&language=english`, {
      signal: AbortSignal.timeout(25_000),
    });
    if (!response.ok) throw new Error(`Valve patch notes for ${patch} returned HTTP ${response.status}.`);
    const data = z.object({
      neutral_items: nullableList(z.object({ ability_notes: nullableList(z.object({ note: z.string() })) })),
    }).parse(await response.json());
    return (data.neutral_items ?? []).flatMap((group) => group.ability_notes ?? []);
  });
  const unlocks = new Map<number, string>();
  for (const { note } of lines.flat()) {
    const match = note.match(/^Tier ([1-5]) - (\d+:\d{2})$/);
    if (match) unlocks.set(Number(match[1]), match[2]);
  }
  return unlocks;
}

export async function fetchValveItems(): Promise<Map<number, Omit<Item, "cost">>> {
  const data = await valve("itemlist?language=english", z.object({ itemabilities: z.array(realItem).min(1) }));
  return new Map(data.itemabilities.filter((row) => row.name_loc).map((row) => [
    row.id, { id: row.id, key: row.name, name: row.name_loc, tier: row.neutral_item_tier + 1 },
  ]));
}

export async function mapConcurrent<T, U>(values: T[], concurrency: number, job: (value: T) => Promise<U>): Promise<U[]> {
  const output: U[] = [];
  const pending = values.entries();
  await Promise.all(Array.from({ length: Math.min(values.length, concurrency) }, async () => {
    for (const [index, value] of pending) output[index] = await job(value);
  }));
  return output;
}

export async function fetchItemDetails(
  unknownIds: number[],
  index: Map<number, Omit<Item, "cost">>,
  items: Map<number, Item>,
): Promise<void> {
  const missing = [...new Set(unknownIds)].filter((id) => index.has(id) && !items.has(id));
  await mapConcurrent(missing, 6, async (id) => {
    const item = index.get(id)!;
    if (item.key.startsWith("item_recipe")) return;
    const data = await valve(`itemdata?language=english&item_id=${id}`, z.object({
      items: z.array(z.object({ id: positive, item_cost: natural })).min(1),
    }));
    const detail = data.items.find((row) => row.id === id);
    if (!detail) throw new Error(`Valve supplied no costs for item ${id}.`);
    items.set(id, { ...item, cost: detail.item_cost });
  });
}

function abilityName(ability: z.infer<typeof realAbility>): string {
  return ability.name_loc.replace(/\{s:([^}]+)\}/g, (_, key) => {
    const value = ability.special_values?.find((part) => part.name === key);
    return String(value?.values_float?.[0] ?? value?.values_int?.[0] ?? "");
  });
}

export async function fetchAbilities(hero: Hero): Promise<Map<number, Ability>> {
  const data = await valve(`herodata?language=english&hero_id=${hero.id}`, z.object({
    heroes: z.array(z.object({ id: positive, abilities: z.array(realAbility), talents: z.array(realAbility) })),
  }));
  const details = data.heroes.find((row) => row.id === hero.id);
  if (!details) throw new Error(`Valve supplied no abilities for ${hero.name}.`);
  const all = [...details.abilities, ...details.talents];
  return new Map(all.map((skill, index) => [
    skill.id, {
      id: skill.id, key: skill.name, name: abilityName(skill),
      description: skill.desc_loc.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(),
      talentLevel: index < details.abilities.length ? undefined : 10 + 5 * Math.floor((index - details.abilities.length) / 2),
    },
  ]));
}
