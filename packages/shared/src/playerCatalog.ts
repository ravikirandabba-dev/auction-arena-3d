import rawPlayers from './data/iplPlayers2016_2026.json' with { type: 'json' };
import {
  ALL_AUCTION_SETS,
  DEFAULT_MAX_OVERSEAS,
  DEFAULT_MIN_SQUAD_SIZE,
} from './constants.js';
import { applyManualRatingOverride } from './ratingOverrides.js';
import type { AuctionMode, AuctionSetCategory, PlayerProfile } from './types.js';

export const MS_DHONI_PLAYER_ID = '4a8a2e3b';

export const REAL_IPL_PLAYERS: readonly PlayerProfile[] = (
  rawPlayers as unknown as PlayerProfile[]
).map((p) => applyManualRatingOverride(p));

export const REAL_IPL_PLAYERS_BY_ID: ReadonlyMap<string, PlayerProfile> = new Map(
  REAL_IPL_PLAYERS.map((p) => [p.id, p])
);

const SET_ORDER = new Map<AuctionSetCategory, number>(
  ALL_AUCTION_SETS.map((s, idx) => [s, idx])
);

export interface PoolSufficiencyAssessment {
  isOfficialRulePool: boolean;
  totalPlayers: number;
  minRequiredPlayers: number;
  domesticPlayers: number;
  minRequiredDomestic: number;
  warningMessage: string | null;
}

/**
 * Assesses whether an auction player pool contains enough eligible players
 * (total >= 180 and non-overseas domestic >= 100 for 10 teams at 18 min / max 8 overseas)
 * to support official-rule squad assembly across all franchises.
 */
export function assessAuctionPoolSufficiency(
  players: readonly PlayerProfile[],
  franchiseCount = 10,
  minSquadSize = DEFAULT_MIN_SQUAD_SIZE,
  maxOverseas = DEFAULT_MAX_OVERSEAS
): PoolSufficiencyAssessment {
  const minRequiredPlayers = franchiseCount * minSquadSize;
  const minDomesticPerTeam = Math.max(0, minSquadSize - maxOverseas);
  const minRequiredDomestic = franchiseCount * minDomesticPerTeam;
  const domesticPlayers = players.filter(
    (p) => !p.isOverseas && p.nationality !== 'Unknown'
  ).length;

  const isOfficialRulePool =
    players.length >= minRequiredPlayers && domesticPlayers >= minRequiredDomestic;

  let warningMessage: string | null = null;
  if (players.length < minRequiredPlayers) {
    warningMessage = `Relaxed Exhibition Pool: ${players.length} players is fewer than ${minRequiredPlayers} needed for 10×${minSquadSize} official squads.`;
  } else if (domesticPlayers < minRequiredDomestic) {
    warningMessage = `Relaxed Exhibition Pool: ${domesticPlayers} domestic players is fewer than ${minRequiredDomestic} required under max-${maxOverseas} overseas rules.`;
  }

  return {
    isOfficialRulePool,
    totalPlayers: players.length,
    minRequiredPlayers,
    domesticPlayers,
    minRequiredDomestic,
    warningMessage,
  };
}

export function getPlayersForAuctionMode(
  mode: AuctionMode,
  selectedSets: readonly AuctionSetCategory[] = ALL_AUCTION_SETS,
  basePriceOverrides?: Record<string, number>
): PlayerProfile[] {
  const allowedSets = new Set(selectedSets.length > 0 ? selectedSets : ALL_AUCTION_SETS);

  let filtered = REAL_IPL_PLAYERS.filter((p) => allowedSets.has(p.auctionSet));

  if (mode === 'quick') {
    // Redesigned Official-Rule Quick Pool (up to 224 players across sets, >= 180 total & >= 130 Indian)
    // so all 10 franchises can legally complete 18-player squads within max-8 overseas restrictions.
    const bySet = new Map<AuctionSetCategory, PlayerProfile[]>();
    for (const p of filtered) {
      const list = bySet.get(p.auctionSet) ?? [];
      list.push(p);
      bySet.set(p.auctionSet, list);
    }
    const quickPick: PlayerProfile[] = [];
    const caps: Record<AuctionSetCategory, number> = {
      marquee: 20,
      batters: 34,
      wicketkeepers: 18,
      all_rounders: 38,
      fast_bowlers: 28,
      spin_bowlers: 18,
      bowlers: 24,
      uncapped: 36,
      unsold: 8,
    };
    for (const setKey of ALL_AUCTION_SETS) {
      const candidates = [...(bySet.get(setKey) ?? [])].sort(
        (a, b) =>
          b.rating.overallRating - a.rating.overallRating ||
          b.careerStats.matches - a.careerStats.matches
      );
      // Reserve domestic priority slots in sets that supply core Indian depth
      const picked: PlayerProfile[] = [];
      const seen = new Set<string>();
      const cap = caps[setKey];
      const domesticTarget = Math.min(cap, Math.ceil(cap * 0.62));
      for (const c of candidates) {
        if (picked.length >= domesticTarget) break;
        if (!c.isOverseas && c.nationality !== 'Unknown') {
          picked.push(c);
          seen.add(c.id);
        }
      }
      for (const c of candidates) {
        if (picked.length >= cap) break;
        if (!seen.has(c.id)) {
          picked.push(c);
          seen.add(c.id);
        }
      }
      quickPick.push(...picked);
    }
    filtered = quickPick;
  } else if (mode === 'prime_legends') {
    // Prime-performance ranking across verified IPL veterans & legends (min 20 matches)
    filtered = filtered
      .filter((p) => p.careerStats.matches >= 20)
      .sort(
        (a, b) =>
          b.rating.primeRating - a.rating.primeRating ||
          b.careerStats.matches - a.careerStats.matches
      );
  }

  // Always guarantee MS Dhoni is included in Quick, Full Historical, and Prime Legends pools
  if (!filtered.some((p) => p.id === MS_DHONI_PLAYER_ID)) {
    const dhoni = REAL_IPL_PLAYERS_BY_ID.get(MS_DHONI_PLAYER_ID);
    if (dhoni) {
      filtered.unshift(dhoni);
    }
  }

  // Order by Auction Set order, then by effective mode rating descending
  const sorted = [...filtered].sort((a, b) => {
    const sa = SET_ORDER.get(a.auctionSet) ?? 99;
    const sb = SET_ORDER.get(b.auctionSet) ?? 99;
    if (sa !== sb) return sa - sb;
    const ra = mode === 'prime_legends' ? a.rating.primeRating : a.rating.overallRating;
    const rb = mode === 'prime_legends' ? b.rating.primeRating : b.rating.overallRating;
    return rb - ra || b.careerStats.matches - a.careerStats.matches;
  });

  if (!basePriceOverrides || Object.keys(basePriceOverrides).length === 0) {
    return sorted;
  }

  return sorted.map((p) => {
    const customBase = basePriceOverrides[p.id];
    return customBase && Number.isInteger(customBase) && customBase > 0
      ? { ...p, basePriceLakhs: customBase }
      : p;
  });
}
