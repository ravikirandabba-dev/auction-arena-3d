import type { PlayerProfile } from './types.js';

function makeTestProfile(params: {
  id: string;
  fullName: string;
  nationality: string;
  isOverseas: boolean;
  role: PlayerProfile['role'];
  basePriceLakhs: number;
}): PlayerProfile {
  return {
    id: params.id,
    slug: params.id,
    fullName: params.fullName,
    dateOfBirth: null,
    age: null,
    nationality: params.nationality,
    isOverseas: params.isOverseas,
    cappedStatus: 'unknown',
    role: params.role,
    bowlingCategory: params.role === 'BOWL' ? 'fast' : 'none',
    battingStyle: 'Right-hand Bat',
    bowlingStyle: 'Right-arm Medium',
    seasonsPlayed: [2026],
    previousFranchises: [],
    basePriceLakhs: params.basePriceLakhs,
    photoUrl: null,
    photoAttribution: null,
    isPlaceholderStats: true,
    statsProvenance: 'Automated Test Fixture (Not Used in Live Gameplay)',
    dataStatus: 'placeholder',
    auctionSet: 'marquee',
    rating: {
      careerRating: 75,
      primeRating: 78,
      overallRating: 76,
      battingRating: 75,
      bowlingRating: 70,
      fieldingRating: 72,
      confidence: 'low',
      disclaimer: 'Test Fixture',
    },
    careerStats: {
      matches: 0,
      innings: 0,
      runs: 0,
      notOuts: 0,
      battingAvg: null,
      strikeRate: null,
      highestScore: null,
      highestScoreNotOut: false,
      hundreds: 0,
      fifties: 0,
      fours: 0,
      sixes: 0,
      wickets: 0,
      ballsBowled: 0,
      runsConceded: 0,
      bowlingAvg: null,
      economyRate: null,
      bowlingStrikeRate: null,
      bestBowlingDisplay: null,
      catches: 0,
      stumpings: 0,
    },
    seasonStats: [],
    historicalAuctions: [],
    recentStats: null,
  };
}

/**
 * Retained strictly for unit/integration test fixtures.
 * Normal gameplay uses REAL_IPL_PLAYERS from playerCatalog.ts.
 */
export const SAMPLE_PROTOTYPE_PLAYERS: readonly PlayerProfile[] = [
  makeTestProfile({
    id: 'test-001',
    fullName: 'Test Indian Batter',
    nationality: 'India',
    isOverseas: false,
    role: 'BAT',
    basePriceLakhs: 200,
  }),
  makeTestProfile({
    id: 'test-002',
    fullName: 'Test Overseas All-Rounder',
    nationality: 'England',
    isOverseas: true,
    role: 'AR',
    basePriceLakhs: 200,
  }),
  makeTestProfile({
    id: 'test-003',
    fullName: 'Test Indian Bowler',
    nationality: 'India',
    isOverseas: false,
    role: 'BOWL',
    basePriceLakhs: 150,
  }),
  makeTestProfile({
    id: 'test-004',
    fullName: 'Test Overseas Keeper',
    nationality: 'New Zealand',
    isOverseas: true,
    role: 'WK',
    basePriceLakhs: 150,
  }),
];
