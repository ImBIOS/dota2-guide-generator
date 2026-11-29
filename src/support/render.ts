import type { SupportGuide } from "./model.ts";

type Entry = [key: string, value: string | Entry[]];
type Item = SupportGuide["groups"][number]["items"][number];
type Choice = Pick<Item, "picks" | "wins" | "eligible">;

const zero = "0x0000000000000000";
const emptyGroup = "No recommendation met the evidence threshold.";
const noReplays = "No replay examples qualified for this guide.";
const number = new Intl.NumberFormat("en-US");
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const points = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1, signDisplay: "exceptZero" });

function title(guide: SupportGuide): string {
  const role = guide.position === 4 ? "Soft Support" : "Hard Support";
  return `${guide.hero.name} | Pos ${guide.position} ${role}`;
}

function keyValues(entries: Entry[], depth = 0): string {
  const indent = "\t".repeat(depth);
  const quote = (value: string) => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replace(/\r\n?/g, "\n").replaceAll("\0", "")}"`;
  return entries.map(([key, value]) => {
    const label = indent + quote(key);
    return typeof value === "string"
      ? `${label}\t\t${quote(value)}`
      : `${label}\n${indent}{\n${keyValues(value, depth + 1)}\n${indent}}`;
  }).join("\n");
}

function bbCode(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll("[", "&#91;").replaceAll("]", "&#93;");
}

function md(value: string): string {
  return value.replace(/\r?\n/g, " ").replace(/[\\`*_{}\[\]<>#|&~]/g, "\\$&");
}

function rate(count: number, total: number): string {
  return total > 0 ? percent.format(count / total) : "n/a";
}

function statColumns(choice: Choice): [string, string] {
  return [
    `${rate(choice.picks, choice.eligible)} (${number.format(choice.picks)}/${number.format(choice.eligible)})`,
    `${rate(choice.wins, choice.picks)} (${number.format(choice.wins)}/${number.format(choice.picks)})`,
  ];
}

function stats(choice: Choice): string {
  const [pick, win] = statColumns(choice);
  return `Pick ${pick} | Win ${win}`;
}

function impact(item: Item): string {
  if (!item.picks) return "n/a";
  const delta = Math.round((item.wins / item.picks - item.baseline) * 1000) / 10;
  return `${points.format(delta)} pp`;
}

function timing(seconds: number): string {
  const elapsed = Math.round(Math.abs(seconds));
  return `${seconds < 0 ? "-" : ""}${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
}

function cohort(guide: SupportGuide): string[] {
  return [
    `Patch ${guide.patch}. STRATZ Divine and Immortal ranked All Pick totals for position ${guide.position}. ${number.format(guide.matches)} matches, ${number.format(guide.wins)} wins (${rate(guide.wins, guide.matches)}).`,
    `Meta rank #${number.format(guide.rank)} across hero and position pairs. Ranked by pick rate within each position, then by win rate.`,
    `Replay coverage. ${number.format(guide.sampleMatches)} current-patch ranked All Pick replays from public matches with a Divine-or-higher average rank for ${guide.hero.name} at position ${guide.position}.`,
    "OpenDota supplies the match pool, STRATZ supplies the replay evidence, and Valve supplies game data. Impact is the item's win rate minus the baseline win rate among eligible replays, in percentage points.",
    `Generated ${guide.generatedAt}.`,
  ];
}

function hasEvidence({ picks, eligible }: Choice): boolean {
  return picks > 0 && eligible > 0;
}

function matchUrl(id: number): string {
  return `https://stratz.com/matches/${id}`;
}

function coaching(line: string, escape: (value: string) => string, bold: (label: string) => string): string {
  const end = line.indexOf(". ");
  if (end < 0) return escape(line);
  return `${bold(escape(line.slice(0, end + 1)))} ${escape(line.slice(end + 2))}`;
}

export function renderNative(guide: SupportGuide): string {
  const overview: string[] = [];
  if (guide.overview.length) {
    const phases = guide.overview.map((line) => `[*]${coaching(line, bbCode, (label) => `[b]${label}[/b]`)}`);
    overview.push(`[b]Game plan[/b]\n[list]${phases.join("\n")}[/list]`);
  }
  overview.push(`[b]Current-patch evidence[/b]\n${bbCode(cohort(guide).join("\n"))}`);
  const replays = guide.examples.map(({ id, description }) =>
    `[url=${matchUrl(id)}]Match ${id}[/url]. ${bbCode(description)}`);
  overview.push(`[b]Replay examples[/b]\n${replays.length ? replays.join("\n") : noReplays}`);

  const empty = guide.groups.filter(({ items }) => items.length === 0);
  if (empty.length) {
    overview.push(`[b]Item groups with limited evidence[/b]\n${emptyGroup}\n${empty.map(({ label }) => bbCode(label)).join("\n")}`);
  }

  const categories: Entry[] = [];
  const itemTips = new Map<string, { advice: Set<string>; evidence: string[] }>();
  for (const { label, items } of guide.groups) {
    const entries: Entry[] = [];
    for (const item of items) {
      const key = item.key.startsWith("item_") ? item.key : `item_${item.key}`;
      entries.push(["item", key]);
      const tip = itemTips.get(key) ?? { advice: new Set<string>(), evidence: [] };
      if (item.advice.trim()) tip.advice.add(bbCode(item.advice.trim()));
      const median = item.seconds === undefined ? "" : ` | Median ${timing(item.seconds)}`;
      const cost = item.cost > 0 ? ` | ${number.format(item.cost)} gold` : "";
      tip.evidence.push(`${bbCode(label)}${median}${cost} | ${stats(item)} | Impact ${impact(item)}`);
      itemTips.set(key, tip);
    }
    categories.push([label, entries]);
  }
  const itemTooltips: Entry[] = [...itemTips].map(([key, { advice, evidence }]) =>
    [key, [...advice, ...evidence].join("\n")]);

  const abilityOrder: Entry[] = [];
  const abilityTips = new Map<string, { description: string; evidence: string[] }>();
  const skills = guide.skills.filter(hasEvidence).sort((a, b) => a.level - b.level);
  for (const skill of skills) {
    const { key, level, description } = skill;
    abilityOrder.push([String(level), key]);
    const tip = abilityTips.get(key) ?? { description: bbCode(description), evidence: [] };
    tip.evidence.push(`Level ${level} | ${stats(skill)}`);
    abilityTips.set(key, tip);
  }
  for (const talent of guide.talents.filter(hasEvidence)) {
    const { key, level } = talent;
    const tip = abilityTips.get(key) ?? { description: "", evidence: [] };
    tip.evidence.push(`Level ${level} talent tier | ${stats(talent)}`);
    abilityTips.set(key, tip);
  }
  const abilityTooltips: Entry[] = [...abilityTips].map(([key, { description, evidence }]) =>
    [key, [description, ...evidence].filter(Boolean).join("\n")]);

  const updated = Math.floor(Date.parse(guide.generatedAt) / 1000);
  const entries: Entry[] = [
    ["Hero", guide.hero.key.replace(/^npc_dota_hero_/, "")],
    ["Title", title(guide)],
    ["Role", "#DOTA_HeroGuide_Role_Support"],
    ["GameplayVersion", guide.patch],
    ["Overview", overview.join("\n\n")],
    ["GuideRevision", String(updated)],
    ["AssociatedWorkshopItemID", zero],
    ["OriginalCreatorID", zero],
    ["GuideFormatVersion", "2"],
    ["TimeUpdated", `0x${updated.toString(16).toUpperCase().padStart(16, "0")}`],
    ["TimePublished", zero],
    ["ItemBuild", [["Items", categories], ["ItemTooltips", itemTooltips]]],
  ];
  if (abilityTooltips.length) {
    entries.push(["AbilityBuild", [["AbilityOrder", abilityOrder], ["AbilityTooltips", abilityTooltips]]]);
  }
  return keyValues([["guidedata", entries]]) + "\n";
}

export function renderMarkdown(guide: SupportGuide): string {
  const sections = [`# ${md(title(guide))}`];
  if (guide.overview.length) {
    const phases = guide.overview.map((line) => `- ${coaching(line, md, (label) => `**${label}**`)}`);
    sections.push(`## Game plan\n\n${phases.join("\n")}`);
  }
  sections.push([
    "## Current-patch evidence",
    "",
    ...cohort(guide).map((line) => `- ${md(line)}`),
  ].join("\n"));

  const replays = guide.examples.map(({ id, description }) =>
    `- ${md(description)} [Match ${id}](${matchUrl(id)})`);
  sections.push(`## Replay examples\n\n${replays.length ? replays.join("\n") : noReplays}`);

  sections.push("## Item build");
  for (const { label, items } of guide.groups) {
    const rows = items.map((item) => {
      const median = item.seconds === undefined ? "n/a" : timing(item.seconds);
      return `| ${[md(item.name), number.format(item.cost), md(item.advice), median, ...statColumns(item), rate(item.baseline, 1), impact(item)].join(" | ")} |`;
    });
    sections.push([
      `### ${md(label)}`,
      "",
      ...(rows.length ? [
        "| Item | Gold | When to buy or select | Median time | Pick | Win | Baseline win | Impact |",
        "| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |",
        ...rows,
      ] : [emptyGroup]),
    ].join("\n"));
  }

  const skills = guide.skills.filter(hasEvidence).sort((a, b) => a.level - b.level);
  if (skills.length) {
    sections.push([
      "## Skill order",
      "",
      "| Level | Ability | Pick | Win | Description |",
      "| ---: | --- | ---: | ---: | --- |",
      ...skills.map((skill) => `| ${[skill.level, md(skill.name), ...statColumns(skill), md(skill.description)].join(" | ")} |`),
    ].join("\n"));
  }

  const talents = guide.talents.filter(hasEvidence).sort((a, b) => a.level - b.level);
  if (talents.length) {
    sections.push([
      "## Talents",
      "",
      "| Level | Talent | Pick | Win |",
      "| ---: | --- | ---: | ---: |",
      ...talents.map((talent) => `| ${[talent.level, md(talent.name), ...statColumns(talent)].join(" | ")} |`),
    ].join("\n"));
  }
  return sections.join("\n\n") + "\n";
}
