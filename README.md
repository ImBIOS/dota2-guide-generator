# Dota 2 support guides

Generate native Dota 2 builds and written guides for positions 4 and 5 across Valve's active hero roster.

[Download the latest release](https://github.com/ImBIOS/dota2-guide-generator/releases/latest). See [Install the guides](publisher/README.md) for the local Steam setup.

## Generate guides

Set `STRATZ_API_TOKEN` in your environment, then run:

```sh
bun install --frozen-lockfile
bun run generate
```

Use `bun run generate --limit 8` to check the highest-ranked hero-role pairs. Output goes to `dist/` by default.

## Evidence

- STRATZ Divine and Immortal ranked All Pick totals determine META order. The generator sorts by each hero's share of picks within the role and breaks ties by win rate.
- The STRATZ guide feed provides the current-patch ranked All Pick replay sample. It supplies purchase events, net worth, ability points, and neutral inventory. This sample has different coverage from the aggregate META totals.
- Phase headings show a typical net-worth benchmark, using the median at the end of the phase or at match end for shorter matches. Starting gold is the median observed spend. Boot and supply headings show observed timing and cost ranges. Neutral tiers use observed equip times.
- Item tooltips give a buy or use condition, sample sizes, timing, and observed win rate. Impact is the difference from the eligible sample's win rate in percentage points. Purchase timing and observed outcomes describe the sample.
- The manifest reports generated guides and insufficient-evidence pairs. Each item, skill route, and talent also has minimum sample requirements. The generator uses the current patch only.

## GitHub Actions

The `support-guides` workflow runs daily and on demand. One runner collects evidence in META order to respect STRATZ's IP restriction. Independent Valve requests run concurrently with a bounded pool. A separate job publishes the validated ZIP on the default branch after a full successful run. A limited run uploads an Actions artifact for inspection.

The repository needs the `STRATZ_API_TOKEN` Actions secret for generation. GitHub Releases distribute the files. Dota 2 handles Steam Workshop publication under the signed-in account.
