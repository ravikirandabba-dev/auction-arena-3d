import type { RoleCode } from './ratings.js';

/**
 * Persistent, explicitly documented manual custom game-rating and verified-role overrides.
 *
 * Future runs of `npm run ingest` read this module so manually verified
 * roles and custom game ratings survive CSV/match-ingest regeneration.
 *
 * IMPORTANT:
 * - Game-rating overrides modify ONLY the custom Auction Arena 3D game rating fields
 *   (overallRating, careerRating, primeRating) and the rating disclaimer.
 * - Role overrides fix verified CSV/ingest misclassifications without altering
 *   any career/season match statistics, base price, nationality, or photo URL.
 */
export interface ManualPlayerRatingOverride {
  playerId: string;
  playerName: string;
  overallRating: number;
  careerRating: number;
  primeRating: number;
  preserveBasePriceLakhs?: number;
  reason: string;
  disclaimer: string;
}

export interface ManualPlayerRoleOverride {
  playerId: string;
  playerName: string;
  role: RoleCode;
  reason: string;
}

export const MANUAL_PLAYER_RATING_OVERRIDES: Readonly<Record<string, ManualPlayerRatingOverride>> = {
  '4a8a2e3b': {
    playerId: '4a8a2e3b',
    playerName: 'MS Dhoni',
    overallRating: 91,
    careerRating: 91,
    primeRating: 91,
    preserveBasePriceLakhs: 125,
    reason:
      'Persistent manual legend-tier game rating override per game design specification; preserves all verified career/season statistics, WK role, and 125L base price.',
    disclaimer:
      'Custom Manual Game Rating Override (91/100; Statistical Rating: 79/100 — Not an Official IPL Rating)',
  },
};

export const MANUAL_PLAYER_ROLE_OVERRIDES: Readonly<Record<string, ManualPlayerRoleOverride>> = {
  '4a8a2e3b': {
    playerId: '4a8a2e3b',
    playerName: 'MS Dhoni',
    role: 'WK',
    reason: 'Verified primary IPL wicketkeeper-batter (24 IPL stumpings, 100 catches in 2016–2025 dataset); CSV auction label misclassified as BAT.',
  },
  b17e2f24: {
    playerId: 'b17e2f24',
    playerName: 'KL Rahul',
    role: 'WK',
    reason: 'Verified IPL wicketkeeper-batter (8 IPL stumpings, 76 catches in 2016–2025 dataset).',
  },
  '1c17e270': {
    playerId: '1c17e270',
    playerName: 'Robin Uthappa',
    role: 'WK',
    reason: 'Verified IPL wicketkeeper-batter (10 IPL stumpings, 36 catches in 2016–2025 dataset).',
  },
  '989889ff': {
    playerId: '989889ff',
    playerName: 'Josh Inglis',
    role: 'WK',
    reason: 'Verified specialist wicketkeeper-batter (stumpings & catches recorded; IPL squad WK).',
  },
  '9d430b40': {
    playerId: '9d430b40',
    playerName: 'Sunil Narine',
    role: 'AR',
    reason: 'Verified IPL all-rounder (1780 runs + 133 wickets in 2016–2025 dataset; regular top-order batter and frontline bowler).',
  },
};
