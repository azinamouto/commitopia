import { bundleValue } from './bundle.ts';
import { playDay } from './bot.ts';
import { Player } from './player.ts';
import { Feed, PROFILES } from './profiles.ts';
import { RESOURCE_KEYS, emptyBundle } from './types.ts';
import type { Bundle, EconomyConfig, PartialBundle } from './types.ts';

export interface TeamSummary {
  config: string;
  members: string[];
  days: number;
  donatePct: number;
  teamLevelReachedOnDay: Record<number, number | null>;
  teamLevelAtEnd: number;
  teamBuildings: number;
  treasuryEnd: Bundle;
  /** Resources members gave away, by value. */
  donatedValue: number;
  /** Resources that entered the treasury from donations. */
  receivedValue: number;
  /** Resources the treasury created from nothing: dividends, ship-week bonuses, level rewards, donation XP. */
  mintedValue: number;
  shipWeeksPaid: number;
  conserved: boolean;
  memberLevelAtEnd: number[];
  donatedValueByMember: number[];
  /** Share of team treasury input from the member who gave the most. */
  topDonorShare: number;
  /** Team-minted value per donated value; >1 means the team creates more than members give. */
  mintRatio: number;
}

export function runTeamSim(
  cfg: EconomyConfig,
  profiles: string[],
  opts: { days: number; seed: number; donatePct: number },
): TeamSummary {
  const n = profiles.length;
  const teamCfg: EconomyConfig = { ...cfg, dividends: cfg.team.dividendEnabled ? cfg.dividends : null, initialResources: emptyBundle() };
  const team = new Player(teamCfg, cfg.team.levelXpScalePct, emptyBundle());
  const members = profiles.map((p, i) => ({ player: new Player(cfg), feed: new Feed(PROFILES[p], opts.seed + i * 101), donated: 0 }));
  const reached: Record<number, number | null> = {};
  for (const l of cfg.levels) reached[l.level] = l.level === 1 ? 0 : null;
  let donated = 0;
  let received = 0;
  let shipWeeks = 0;
  const w = cfg.valueWeights;

  for (let day = 0; day < opts.days; day++) {
    team.day = day;
    members.forEach((m, i) => {
      const pl = m.player;
      pl.day = day;
      const before = pl.ledger.entries.length;
      pl.sync(m.feed.deliver(day), day);
      const earned = emptyBundle();
      for (let e = before; e < pl.ledger.entries.length; e++) {
        const ent = pl.ledger.entries[e];
        if (ent.category === 'contribution' || ent.category === 'active_day_bonus') for (const k of RESOURCE_KEYS) earned[k] += ent.delta[k];
      }
      // Explicit donation of a share of today's earnings (never of xp, never automatic in production).
      const give: PartialBundle = {};
      for (const k of ['materials', 'coins', 'research'] as const) give[k] = Math.floor((earned[k] * opts.donatePct) / 100);
      const value = bundleValue(give, w);
      if (value > 0 && pl.ledger.apply(`donate:${day}`, 'donation', Object.fromEntries(RESOURCE_KEYS.map((k) => [k, -(give[k] ?? 0)])) as PartialBundle).ok) {
        const pass: PartialBundle = {};
        for (const k of ['materials', 'coins', 'research'] as const) pass[k] = Math.floor(((give[k] ?? 0) * cfg.team.donationPassThroughPct) / 100);
        team.grant(`donation:${i}:${day}`, 'donation_in', pass);
        donated += value;
        received += bundleValue(pass, w);
        m.donated += value;
        const xp = Math.min(cfg.team.donationXp.maxPerMemberPerDay, Math.floor((value * cfg.team.donationXp.per100Value) / 100));
        if (xp > 0) team.grant(`donation_xp:${i}:${day}`, 'donation_xp', { xp });
      }
      pl.settleDividends(day);
      playDay(pl);
    });

    if (day % 7 === 6) {
      const week = (day - 6) / 7;
      const sw = cfg.team.shipWeek;
      if (sw.enabled && n >= 2) {
        let qualifying = 0;
        for (const m of members) {
          let active = 0;
          for (let d = day - 6; d <= day; d++) if (m.feed.activeDays.has(d)) active++;
          if (active >= sw.minActiveDaysPerMember) qualifying++;
        }
        if (qualifying * 100 >= sw.minActiveMemberPct * n && team.grant(`shipweek:${week}`, 'ship_week', sw.reward)) shipWeeks++;
      }
    }
    team.settleDividends(day);
    playDay(team);
    for (const l of cfg.levels) if (reached[l.level] === null && team.level >= l.level) reached[l.level] = day;
  }

  const t = team.ledger.totalsByCategory();
  const minted = bundleValue(sumBundles([t.dividend, t.ship_week, t.donation_xp, t.level_reward]), w);
  const byMember = members.map((m) => Math.round(m.donated));
  const total = byMember.reduce((a, b) => a + b, 0);
  const conserved =
    opts.donatePct >= 0 &&
    cfg.team.donationPassThroughPct <= 100 &&
    members.every((m) => m.player.ledger.reconcile().ok) &&
    team.ledger.reconcile().ok &&
    received <= donated + 1e-9;
  return {
    config: cfg.id,
    members: profiles,
    days: opts.days,
    donatePct: opts.donatePct,
    teamLevelReachedOnDay: reached,
    teamLevelAtEnd: team.level,
    teamBuildings: team.metrics().buildingCount,
    treasuryEnd: { ...team.balance },
    donatedValue: Math.round(donated),
    receivedValue: Math.round(received),
    mintedValue: Math.round(minted),
    shipWeeksPaid: shipWeeks,
    conserved,
    memberLevelAtEnd: members.map((m) => m.player.level),
    donatedValueByMember: byMember,
    topDonorShare: total > 0 ? Math.round((Math.max(...byMember) / total) * 100) / 100 : 0,
    mintRatio: donated > 0 ? Math.round((minted / donated) * 100) / 100 : 0,
  };
}

function sumBundles(list: Array<Bundle | undefined>): Bundle {
  const out = emptyBundle();
  for (const b of list) if (b) for (const k of RESOURCE_KEYS) out[k] += b[k];
  return out;
}

