import { expect, test } from "bun:test";
import { deriveGuide } from "./derive.ts";
import type { Ability, Item, MetaEntry, SupportMatch } from "./model.ts";
import { renderMarkdown, renderNative } from "./render.ts";

const entry: MetaEntry = {
  hero: { id: 62, key: "bounty_hunter", name: "Bounty Hunter" },
  position: 5, rank: 9, matches: 1_000, wins: 510,
};
const patch = "7.42a";
const tiers = new Map([[1, "0:00"], [2, "15:00"], [3, "30:00"], [4, "50:00"]]);
const generatedAt = "2026-11-29T00:00:00.000Z";
const config = { minMatches: 5, minChoiceMatches: 3, minPickRate: 0.05, samplesPerGuide: 40, evidenceMatches: 5_000 };
const items = new Map<number, Item>([
  [1, { id: 1, key: "item_force_staff", name: "Force Staff", cost: 2_200, tier: -1 }],
  [2, { id: 2, key: "item_branches", name: "Iron Branch", cost: 50, tier: -1 }],
  [3, { id: 3, key: "item_clockwork_not_a_real_recommendation", name: "Unobserved", cost: 0, tier: 1 }],
  [4, { id: 4, key: "item_safety_bubble", name: "Safety Bubble", cost: 0, tier: 1 }],
  [5, { id: 5, key: "item_ward_sentry", name: "Sentry Ward", cost: 50, tier: -1 }],
]);
const abilities = new Map<number, Ability>([
  [1, { id: 1, key: "bounty_hunter_wind_walk", name: "Shadow Walk", description: "Approach in invisibility." }],
  [2, { id: 2, key: "bounty_hunter_shuriken_toss", name: "Shuriken Toss", description: "Throw a shuriken." }],
  [3, { id: 3, key: "special_bonus_unique_bounty_hunter_5", name: "Shuriken Toss Slow", description: "", talentLevel: 10 }],
]);
const sample: SupportMatch[] = Array.from({ length: 6 }, (_, i) => ({
  id: 9000000000 + i, win: i < 3, duration: i === 5 ? 900 : 2_000,
  purchaseLog: true,
  purchases: [
    { id: 2, seconds: -60 }, { id: 2, seconds: -55 },
    { id: 5, seconds: -40 },
    { id: 1, seconds: 500 }, { id: 1, seconds: 510 },
    ...(i < 3 ? [{ id: 1, seconds: 1_200 }] : []),
  ],
  neutrals: i < 5 ? [{ id: 4, seconds: 600 }, { id: 4, seconds: 660 }] : [],
  netWorth: Array.from({ length: i === 5 ? 16 : 34 }, (_, minute) => 600 + minute * 150),
  skills: [1, 2, 2, 1, 2, 1, 1, 3].map((id, index) => ({ id, order: index + 1 })),
}));

test("leaves unsupported windows empty and counts each purchase once per eligible replay", () => {
  expect(deriveGuide(entry, patch, generatedAt, sample.slice(0, 4), items, abilities, config, tiers)).toBeUndefined();
  const guide = deriveGuide(entry, patch, generatedAt, sample, items, abilities, config, tiers)!;
  const early = guide.groups.find((group) => group.label.startsWith("Early"))!;
  const mid = guide.groups.find((group) => group.label.startsWith("Mid"))!;
  expect(early.label).toBe("Early (7:00 to 17:00) [~3,200 gold]");
  expect(early.items[0]).toMatchObject({ picks: 6, wins: 3, eligible: 6, seconds: 500 });
  expect(mid.items[0]).toMatchObject({ picks: 3, wins: 3, eligible: 5, seconds: 1200 });
  expect(guide.groups.filter((group) => group.label.startsWith("Neutral items tier"))).toHaveLength(5);
  expect(guide.groups.at(-1)).toEqual({ label: "Neutral items tier 5 (unavailable on this patch)", items: [] });
  expect(guide.groups[0].label).toContain("~150 gold");
  expect(guide.groups[0].items[0].seconds).toBe(-60);
  expect(guide.groups[1].label).toContain("(~-0:40)");
  expect(guide.skills.map((skill) => skill.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(guide.talents[0]).toMatchObject({ picks: 6, eligible: 6, level: 10 });

  const native = renderNative(guide);
  const markdown = renderMarkdown(guide);
  expect(native).toContain('"Bounty Hunter | Pos 5 Hard Support"');
  expect(native).toContain('"GameplayVersion"\t\t"7.42a"');
  expect(native).toContain('"AssociatedWorkshopItemID"\t\t"0x0000000000000000"');
  expect(native).toContain("Buy when repositioning an ally");
  expect(native).toContain("Skill point 2 | Pick");
  expect(native).toContain("Mid (17:00 to 27:00)");
  expect(native).toContain("Impact +40 pp");
  expect(markdown).toContain("## Replay examples");
  expect(markdown.match(/### Neutral items tier/g)).toHaveLength(5);
  expect(markdown).not.toContain("Unobserved");
});
