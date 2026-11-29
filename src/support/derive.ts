import type { GeneratorConfig } from "../config.ts";
import type {
  Ability, Choice, Group, Item, ItemChoice, MetaEntry, SupportGuide, SupportMatch, TimedItem,
} from "./model.ts";

export const phases = [
  { label: "Laning", start: 0, end: 7 },
  { label: "Early", start: 7, end: 17 },
  { label: "Mid", start: 17, end: 27 },
  { label: "Prime", start: 27, end: 37 },
  { label: "Late", start: 37, end: 60 },
  { label: "End game", start: 60, end: Infinity },
];

const boots = new Set([
  "item_boots", "item_tranquil_boots", "item_arcane_boots", "item_phase_boots", "item_power_treads",
  "item_travel_boots", "item_travel_boots_2", "item_boots_of_bearing", "item_guardian_greaves",
]);
const supplies = new Set([
  "item_ward_observer", "item_ward_sentry", "item_ward_dispenser", "item_dust",
  "item_smoke_of_deceit", "item_blood_grenade", "item_tpscroll", "item_tango",
]);
const guidance: Record<string, string> = {
  item_ward_observer: "Place vision along the route your team plans to play next.",
  item_ward_sentry: "Bring detection to contested ward spots and pull camps.",
  item_dust: "Carry it when your team needs to reveal an invisible target during a fight.",
  item_smoke_of_deceit: "Group with allies who can follow up before committing to a Smoke move.",
  item_tranquil_boots: "Use the health regeneration to recover between rotations.",
  item_arcane_boots: "Use the mana restore when it lets nearby allies stay active between fights.",
  item_force_staff: "Buy when repositioning an ally or escaping a positional trap is the priority.",
  item_glimmer_cape: "Use the save against focused magic damage. Account for enemy detection.",
  item_cyclone: "Use Cyclone to dispel yourself or to set up allied follow-up on a target.",
  item_blink: "Buy when reaching a target is the main obstacle to starting the fight.",
  item_sheepstick: "Buy when your team needs immediate lockdown on a mobile target.",
  item_urn_of_shadows: "Agree on who will carry Urn before buying it so your team can collect charges consistently.",
  item_spirit_vessel: "Upgrade when reducing enemy healing or regeneration matters.",
  item_essence_distiller: "Consider this Urn upgrade when you can follow up on allied pickoffs.",
  item_magic_wand: "Prioritize charges in lanes where nearby enemies cast often.",
};

export function clock(seconds: number): string {
  const time = Math.round(Math.abs(seconds));
  return `${seconds < 0 ? "-" : ""}${Math.floor(time / 60)}:${String(time % 60).padStart(2, "0")}`;
}

function median(values: number[]): number | undefined {
  if (!values.length) return undefined;
  values.sort((a, b) => a - b);
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2;
}

function budget(values: number[], minimum: number, unit = 100): string {
  const value = values.length >= minimum ? median(values) : undefined;
  return value === undefined ? "" : ` [~${(Math.round(value / unit) * unit).toLocaleString("en-US")} gold]`;
}

function observedWindow(rows: ItemChoice[]): string {
  const times = rows.flatMap((row) => row.seconds === undefined ? [] : [row.seconds]);
  if (!times.length) return "";
  const first = clock(Math.min(...times));
  const last = clock(Math.max(...times));
  return first === last ? ` (~${first})` : ` (~${first} to ${last})`;
}

type Occurrence = { picks: number; wins: number; times: number[] };

function buildItems(
  cohort: SupportMatch[],
  events: (match: SupportMatch) => TimedItem[],
  items: Map<number, Item>,
  config: GeneratorConfig,
  context: string,
  limit: number,
  showTiming = true,
): ItemChoice[] {
  if (cohort.length < config.minMatches) return [];
  const counts = new Map<number, Occurrence>();
  for (const match of cohort) {
    const first = new Map<number, number>();
    for (const item of events(match)) {
      const previous = first.get(item.id);
      if (previous === undefined || item.seconds < previous) first.set(item.id, item.seconds);
    }
    for (const [id, seconds] of first) {
      const count = counts.get(id) ?? { picks: 0, wins: 0, times: [] };
      count.picks++;
      count.wins += Number(match.win);
      count.times.push(seconds);
      counts.set(id, count);
    }
  }
  const baseline = cohort.filter((match) => match.win).length / cohort.length;
  return [...counts]
    .filter(([id, data]) => items.has(id) && data.picks >= config.minChoiceMatches &&
      data.picks / cohort.length >= config.minPickRate)
    .sort(([idA, a], [idB, b]) => b.picks - a.picks || idA - idB)
    .slice(0, limit)
    .map(([id, data]) => {
      const item = items.get(id)!;
      const seconds = showTiming ? median(data.times) : undefined;
      const timingAdvice = seconds === undefined
        ? `Consider this ${context}, where it was a frequent choice in this sample.`
        : `Consider it ${context}. Players selected it around ${clock(seconds)} in this sample.`;
      return {
        key: item.key, name: item.name, cost: item.cost, baseline, seconds,
        picks: data.picks, wins: data.wins, eligible: cohort.length,
        advice: guidance[item.key] ?? timingAdvice,
      };
    });
}

function buildGroups(sample: SupportMatch[], items: Map<number, Item>, cfg: GeneratorConfig, neutralTiers: ReadonlyMap<number, string | undefined>): Group[] {
  const shop = (id: number) => {
    const item = items.get(id);
    return item && item.tier < 1 && !item.key.startsWith("item_recipe") && (item.cost > 0 || supplies.has(item.key));
  };
  const purchaseSample = sample.filter((m) => m.purchaseLog);
  const starting = purchaseSample.flatMap((m) => {
    const bought = m.purchases.filter((i) => i.seconds < 0 && shop(i.id));
    return bought.length ? [bought.reduce((total, i) => total + items.get(i.id)!.cost, 0)] : [];
  });
  const measured = <T>(value: T | null | undefined): value is T => value != null;
  const groups: Group[] = [
    {
      label: `Starting items (before 0:00)${budget(starting, cfg.minMatches, 10)}`,
      items: buildItems(purchaseSample, (m) => m.purchases.filter((i) => i.seconds < 0 && shop(i.id)),
        items, cfg, "before the horn", 8, false),
    },
    {
      label: "Support supplies",
      items: buildItems(purchaseSample, (m) => m.purchases.filter((i) => supplies.has(items.get(i.id)?.key ?? "")),
        items, cfg, "for your next rotation", 8),
    },
    {
      label: "Boot timing",
      items: buildItems(purchaseSample, (m) => m.purchases.filter((i) => boots.has(items.get(i.id)?.key ?? "")),
        items, cfg, "for your lane or first rotations", 6),
    },
  ];
  for (const group of groups.slice(1)) {
    group.label += observedWindow(group.items);
    const costs = group.items.map((i) => i.cost);
    if (costs.length) {
      const low = Math.min(...costs);
      const high = Math.max(...costs);
      group.label += low === high ? ` [${low} gold per item]` : ` [${low} to ${high} gold per item]`;
    }
  }

  for (const phase of phases) {
    const eligible = sample.filter((m) => m.duration > phase.start * 60);
    const gold = eligible.map((m) => m.netWorth[Math.min(phase.end, m.netWorth.length - 1)]).filter(measured);
    const range = phase.end === Infinity ? `${phase.start}:00+` : `${phase.start}:00 to ${phase.end}:00`;
    groups.push({
      label: `${phase.label} (${range})${budget(gold, cfg.minMatches)}`,
      items: buildItems(eligible.filter((m) => m.purchaseLog), (m) => m.purchases.filter((i) => {
        const item = items.get(i.id);
        return item && shop(i.id) && !boots.has(item.key) && !supplies.has(item.key) &&
          i.seconds >= phase.start * 60 && i.seconds < phase.end * 60;
      }), items, cfg, `in the ${phase.label.toLowerCase()} phase`, 8),
    });
  }

  for (let tier = 1; tier <= 5; tier++) {
    const tracked = sample.filter((m) => m.neutrals.some((i) => items.get(i.id)?.tier === tier));
    const choices = buildItems(tracked, (m) => m.neutrals.filter((i) => items.get(i.id)?.tier === tier),
      items, cfg, `when choosing a tier ${tier} neutral`, 5);
    const unlock = neutralTiers.get(tier);
    const availability = !neutralTiers.has(tier) ? " (unavailable on this patch)" :
      unlock === undefined ? observedWindow(choices) : ` (${unlock}+)`;
    groups.push({ label: `Neutral items tier ${tier}${availability}`, items: choices });
  }
  return groups;
}

function buildSkills(sample: SupportMatch[], abilities: Map<number, Ability>, config: GeneratorConfig) {
  const players = sample.map((match) => ({
    ...match, points: match.skills.filter((point) => abilities.has(point.id)),
  })).filter((match) => match.points.length > 0);
  const firstSeven = (points: typeof players[number]["points"]) => JSON.stringify(points.filter((point) => point.level <= 7));
  const openings = new Map<string, number>();
  for (const player of players) {
    const key = firstSeven(player.points);
    const early = player.points.filter((point) => point.level <= 7);
    if (early.length !== 7 || new Set(early.map((point) => point.level)).size !== 7) continue;
    openings.set(key, (openings.get(key) ?? 0) + 1);
  }
  const opening = [...openings].sort(([keyA, a], [keyB, b]) => b - a || keyA.localeCompare(keyB))[0];
  if (!opening || opening[1] < config.minChoiceMatches) return { skills: [], talents: [] };
  const path = players.filter((player) => firstSeven(player.points) === opening[0])
    .sort((a, b) => b.points.length - a.points.length || Number(b.win) - Number(a.win) || b.id - a.id)[0];
  const choice = (ability: Ability, candidates: typeof players, condition: (point: typeof path.points[number]) => boolean): Choice => {
    const picks = candidates.filter((player) => player.points.some((point) => point.id === ability.id && condition(point)));
    return {
      key: ability.key, name: ability.name, picks: picks.length,
      wins: picks.filter((player) => player.win).length, eligible: candidates.length,
    };
  };
  const skills: SupportGuide["skills"] = [];
  for (const point of path.points) {
    const ability = abilities.get(point.id)!;
    const candidates = players.filter((m) => m.points.some((p) => p.level >= point.level));
    const row = choice(ability, candidates, (p) => p.level === point.level);
    if (row.picks < config.minChoiceMatches) break;
    skills.push({ ...row, level: point.level, description: ability.description });
  }
  const talents = [...abilities.values()].flatMap((ability) => {
    if (ability.talentLevel === undefined) return [];
    const level = ability.talentLevel;
    const otherIds = [...abilities.values()].filter((a) => a.talentLevel === level).map((a) => a.id);
    const choices = players.flatMap((player) => {
      const first = player.points.find((point) => point.level >= level && otherIds.includes(point.id));
      return first ? [{ id: first.id, win: player.win }] : [];
    });
    const picks = choices.filter((pick) => pick.id === ability.id);
    if (picks.length < config.minChoiceMatches || choices.length < config.minMatches) return [];
    return [{ key: ability.key, name: ability.name, level, picks: picks.length,
      wins: picks.filter((pick) => pick.win).length, eligible: choices.length }];
  });
  return { skills, talents };
}

export function deriveGuide(
  meta: MetaEntry,
  patch: string,
  generatedAt: string,
  sample: SupportMatch[],
  items: Map<number, Item>,
  abilities: Map<number, Ability>,
  config: GeneratorConfig,
  neutralTiers: ReadonlyMap<number, string | undefined>,
): SupportGuide | undefined {
  if (sample.length < config.minMatches) return;
  const groups = buildGroups(sample, items, config, neutralTiers);
  const { skills, talents } = buildSkills(sample, abilities, config);
  if (!groups.some((group) => group.items.length) && !skills.length) return;

  const overview: string[] = [];
  if (skills.length >= 3) {
    overview.push(`Opening skills. Take ${skills.slice(0, 3).map((skill) => `${skill.name} at level ${skill.level}`).join(", ")}. This was part of the most common observed seven-level opening.`);
  }
  for (const group of groups.filter((g) => !g.label.startsWith("Neutral"))) {
    const item = group.items[0];
    if (item) overview.push(`${group.label.split(/ \(| \[/)[0]}. ${item.name} was the most frequent choice. ${item.advice} It appeared in ${item.picks} of ${item.eligible} eligible replays.`);
  }
  const phaseItems = new Set(groups.slice(3, 7).flatMap((group) => group.items.slice(0, 3).map((item) => item.key)));
  const routes = sample.filter((match) => match.win)
    .map((match) => ({
      id: match.id,
      route: match.purchases.filter(({ id, seconds }, index, purchases) => seconds > 120 &&
        phaseItems.has(items.get(id)?.key ?? "") && purchases.findIndex((item) => item.id === id) === index)
        .sort((a, b) => a.seconds - b.seconds).slice(0, 3),
    }))
    .filter((match) => match.route.length > 0)
    .sort((a, b) => b.route.length - a.route.length || b.id - a.id);
  const uniqueRoutes = new Map<string, typeof routes[number]>();
  for (const entry of routes) {
    const key = entry.route.map((item) => item.id).join(",");
    if (!uniqueRoutes.has(key)) uniqueRoutes.set(key, entry);
  }
  const examples = [...uniqueRoutes.values()].slice(0, 2).map(({ id, route }) => ({
      id, description: `Study the purchase order in this win. ${route.map((i) => `${items.get(i.id)!.name} at ${clock(i.seconds)}`).join(", ")}.`,
    }));

  return { ...meta, patch, generatedAt, sampleMatches: sample.length, groups, skills, talents, overview, examples };
}
