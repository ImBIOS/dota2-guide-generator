export type Position = 4 | 5;
export type Hero = { id: number; key: string; name: string };
export type MetaEntry = { hero: Hero; position: Position; rank: number; matches: number; wins: number };
export type Choice = { key: string; name: string; picks: number; wins: number; eligible: number };
export type ItemChoice = Choice & {
  cost: number;
  baseline: number;
  seconds?: number;
  advice: string;
};
export type Group = { label: string; items: ItemChoice[] };
export type Skill = Choice & { level: number; description: string };
export type Talent = Choice & { level: number };
export type SupportGuide = MetaEntry & {
  patch: string;
  generatedAt: string;
  sampleMatches: number;
  groups: Group[];
  skills: Skill[];
  talents: Talent[];
  overview: string[];
  examples: { id: number; description: string }[];
};

export type Item = {
  id: number;
  key: string;
  name: string;
  cost: number;
  tier: number;
};
export type Ability = { id: number; key: string; name: string; description: string; talentLevel?: number };
export type TimedItem = { id: number; seconds: number };
export type SkillPoint = { id: number; level: number };
export type SupportMatch = {
  id: number;
  win: boolean;
  duration: number;
  purchaseLog: boolean;
  purchases: TimedItem[];
  neutrals: TimedItem[];
  netWorth: (number | null)[];
  skills: SkillPoint[];
};
