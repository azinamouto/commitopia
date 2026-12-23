import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildingTable, levelTable, rewardTable, upgradePathCost } from './analysis.ts';
import { BASELINE_CONFIG } from './config/baseline.ts';
import { PROPOSED_CONFIG } from './config/proposed.ts';
import { validateConfig } from './config/validate.ts';
import { runExploits } from './exploits.ts';
import { PROFILES } from './profiles.ts';
import { MILESTONES, runSim } from './simulate.ts';
import type { SimSummary } from './simulate.ts';
import { runTeamSim } from './team.ts';
import { BUILDING_IDS, RESOURCE_KEYS } from './types.ts';
import type { EconomyConfig } from './types.ts';
import { bundleValue } from './bundle.ts';
import { renderResults } from './report.ts';

const DAYS = 365;
const SEEDS = [1, 2, 3];
const PROFILE_SET = ['zero', 'casual', 'regular', 'high'] as const;
const ADVERSARIES = ['spammer', 'replayer', 'forger', 'alt'] as const;
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'docs', 'economy', 'results');

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : 0;
};
const mean = (a: number[]) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : 0);

function aggregate(summaries: SimSummary[], cfg: EconomyConfig) {
  const levelDay: Record<number, number | null> = {};
  for (const l of cfg.levels) {
    const vals = summaries.map((s) => s.levelReachedOnDay[l.level]);
    levelDay[l.level] = vals.filter((v) => v === null).length * 2 > vals.length ? null : median(vals.filter((v): v is number => v !== null));
  }
  const incomeTotal = (s: SimSummary, cats: string[]) => cats.reduce((a, c) => a + (s.incomeByCategory[c] ? bundleValue(s.incomeByCategory[c], cfg.valueWeights) : 0), 0);
  const all = summaries.map((s) => incomeTotal(s, ['contribution', 'active_day_bonus', 'dividend', 'level_reward']));
  const div = summaries.map((s) => incomeTotal(s, ['dividend']));
  const completions = summaries.map((s) => s.completionDay);
  const blocked: Record<string, number> = { materials: 0, coins: 0, research: 0 };
  for (const s of summaries) for (const k of Object.keys(blocked)) blocked[k] += s.blockedBy[k] ?? 0;
  return {
    levelDay,
    incomePerDay: mean(summaries.map((s) => s.incomeValuePerDay.overall)),
    incomePerActiveDay: mean(summaries.map((s) => s.incomeValuePerDay.activeDay)),
    peakDayIncome: Math.round(Math.max(...summaries.map((s) => s.incomeValuePerDay.peakDay))),
    dividendSharePct: Math.round((div.reduce((a, b) => a + b, 0) / Math.max(1, all.reduce((a, b) => a + b, 0))) * 100),
    stockInDaysOfIncome: mean(summaries.map((s) => s.finalStockInDaysOfIncome)),
    completionDay: completions.every((c) => c !== null) ? median(completions as number[]) : null,
    stalledDays: mean(summaries.map((s) => s.stalledDays)),
    blockedDaysByResource: Object.fromEntries(Object.entries(blocked).map(([k, v]) => [k, Math.round(v / summaries.length)])),
    finalPopulation: mean(summaries.map((s) => s.final.population)),
    finalHappiness: mean(summaries.map((s) => s.final.happiness)),
    finalBuildings: mean(summaries.map((s) => s.final.buildings)),
    eventsRewarded: mean(summaries.map((s) => s.eventCounts.rewarded)),
    eventsCapped: mean(summaries.map((s) => s.eventCounts.capped)),
    eventsReplayOfCapped: mean(summaries.map((s) => s.eventCounts.replay_of_capped)),
    eventsDuplicate: mean(summaries.map((s) => s.eventCounts.duplicate)),
    eventsRejectedType: mean(summaries.map((s) => s.eventCounts.rejected_type)),
    ledgerReconciles: summaries.every((s) => s.ledgerReconciles),
    levelAt: summaries[0].levelAt,
  };
}

function write(name: string, data: unknown) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, name), JSON.stringify(data, null, 2) + '\n');
}

export function main() {
  for (const cfg of [BASELINE_CONFIG, PROPOSED_CONFIG]) {
    const errs = validateConfig(cfg);
    if (errs.length) throw new Error(`${cfg.id} invalid:\n${errs.join('\n')}`);
  }

  const profileResults: Record<string, Record<string, ReturnType<typeof aggregate>>> = {};
  const timeseries: Record<string, unknown> = {};
  for (const cfg of [BASELINE_CONFIG, PROPOSED_CONFIG]) {
    profileResults[cfg.id] = {};
    for (const p of [...PROFILE_SET, ...ADVERSARIES]) {
      const seeds = p === 'zero' || p === 'forger' || p === 'spammer' || p === 'replayer' || p === 'alt' ? [1] : SEEDS;
      const runs = seeds.map((seed) => runSim(cfg, p, { days: DAYS, seed }));
      profileResults[cfg.id][p] = aggregate(runs.map((r) => r.summary), cfg);
      if (seeds.includes(1) && (PROFILE_SET as readonly string[]).includes(p)) {
        timeseries[`${cfg.id}/${p}`] = runs[0].daily
          .filter((d) => d.day % 7 === 6 || MILESTONES.includes(d.day + 1))
          .map((d) => ({ day: d.day + 1, level: d.level, stockValue: Math.round(bundleValue({ ...d.balance, xp: 0 }, cfg.valueWeights)), incomeValue: Math.round(bundleValue(d.income, cfg.valueWeights)), buildings: d.buildings, population: d.population, happiness: d.happiness }));
      }
    }
  }

  const exploits = runExploits(BASELINE_CONFIG, PROPOSED_CONFIG);

  const teams: Record<string, ReturnType<typeof runTeamSim>> = {};
  const scenarios: Record<string, string[]> = {
    'mixed-4 (high, regular, casual, casual)': ['high', 'regular', 'casual', 'casual'],
    'regular-4': ['regular', 'regular', 'regular', 'regular'],
    'casual-2': ['casual', 'casual'],
    'large-8 (2 regular, 6 casual)': ['regular', 'regular', 'casual', 'casual', 'casual', 'casual', 'casual', 'casual'],
    'free-riders (1 high, 3 zero)': ['high', 'zero', 'zero', 'zero'],
    'alt-farm (1 regular, 7 alts)': ['regular', 'alt', 'alt', 'alt', 'alt', 'alt', 'alt', 'alt'],
  };
  for (const [name, members] of Object.entries(scenarios)) teams[name] = runTeamSim(PROPOSED_CONFIG, members, { days: 180, seed: 1, donatePct: 20 });
  const donationSensitivity = [0, 10, 20, 40].map((donatePct) => runTeamSim(PROPOSED_CONFIG, ['high', 'regular', 'casual', 'casual'], { days: 180, seed: 1, donatePct }));

  const analysis = {
    rewards: { baseline: rewardTable(BASELINE_CONFIG), proposed: rewardTable(PROPOSED_CONFIG) },
    levels: { baseline: levelTable(BASELINE_CONFIG), proposed: levelTable(PROPOSED_CONFIG) },
    buildings: { baseline: buildingTable(BASELINE_CONFIG), proposed: buildingTable(PROPOSED_CONFIG) },
    upgradePath: {
      baseline: Object.fromEntries(BUILDING_IDS.filter((i) => !BASELINE_CONFIG.buildings[i].isPath).map((i) => [i, upgradePathCost(BASELINE_CONFIG, i)])),
      proposed: Object.fromEntries(BUILDING_IDS.filter((i) => !PROPOSED_CONFIG.buildings[i].isPath).map((i) => [i, upgradePathCost(PROPOSED_CONFIG, i)])),
    },
  };

  write('profiles.json', { days: DAYS, seeds: SEEDS, resources: RESOURCE_KEYS, profiles: Object.fromEntries(Object.entries(PROFILES).map(([k, v]) => [k, v.label])), results: profileResults });
  write('timeseries.json', timeseries);
  write('exploits.json', exploits);
  write('team.json', { days: 180, donatePct: 20, scenarios: teams, donationSensitivity });
  write('analysis.json', analysis);
  return { profileResults, exploits, teams, donationSensitivity, analysis };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = main();
  writeFileSync(resolve(OUT, '..', 'SIMULATION_RESULTS.md'), renderResults(r, DAYS, SEEDS));
  console.log('wrote results to', OUT);
  for (const [cfg, byProfile] of Object.entries(r.profileResults)) {
    for (const [p, a] of Object.entries(byProfile)) console.log(cfg, p, JSON.stringify({ lv: a.levelDay, inc: a.incomePerDay, stock: a.stockInDaysOfIncome, done: a.completionDay, div: a.dividendSharePct }));
  }
  for (const e of r.exploits) console.log(e.id, e.baseline, '->', e.proposed, e.title);
  for (const [n, t] of Object.entries(r.teams)) console.log(n, JSON.stringify({ lv: t.teamLevelAtEnd, donated: t.donatedValue, minted: t.mintedValue, ratio: t.mintRatio, top: t.topDonorShare, ship: t.shipWeeksPaid, ok: t.conserved }));
}


