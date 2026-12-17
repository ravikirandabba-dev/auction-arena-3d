export type RoleCode = 'BAT' | 'BOWL' | 'AR' | 'WK';
export type BowlingCat = 'fast' | 'spin' | 'none' | 'unknown';
export type RatingConfidence = 'high' | 'medium' | 'low';

export interface StatLine {
  matches: number;
  innings: number;
  runs: number;
  ballsFaced: number;
  notOuts: number;
  highestScore: number;
  highestScoreNotOut: boolean;
  hundreds: number;
  fifties: number;
  fours: number;
  sixes: number;
  wickets: number;
  ballsBowled: number;
  runsConceded: number;
  catches: number;
  stumpings: number;
}

export interface ComputedRating {
  careerRating: number;
  primeRating: number;
  overallRating: number;
  battingRating: number;
  bowlingRating: number;
  fieldingRating: number;
  confidence: RatingConfidence;
  fantasyBasePriceLakhs: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function scale(v: number, minIn: number, maxIn: number, minOut = 35, maxOut = 97): number {
  const ratio = clamp((v - minIn) / (maxIn - minIn || 1), 0, 1);
  return minOut + ratio * (maxOut - minOut);
}

/**
 * Computes custom batting rating (0-100) using average, strike rate, consistency,
 * boundary scoring and sample-size shrinkage.
 */
export function computeBattingScore(s: StatLine): number {
  if (s.runs <= 0 && s.ballsFaced <= 0) return 28;
  const dismissals = Math.max(1, s.innings - s.notOuts);
  const avg = s.runs / dismissals;
  const sr = s.ballsFaced > 0 ? (s.runs / s.ballsFaced) * 100 : 100;
  const boundaryRuns = s.fours * 4 + s.sixes * 6;
  const boundaryRatio = s.runs > 0 ? boundaryRuns / s.runs : 0;
  const fiftyPlusRate = s.innings > 0 ? (s.fifties + s.hundreds * 1.5) / s.innings : 0;

  const avgScore = scale(avg, 12, 46, 38, 96);
  const srScore = scale(sr, 102, 168, 38, 96);
  const consistencyScore = scale(fiftyPlusRate, 0.04, 0.42, 42, 95);
  const boundaryScore = scale(boundaryRatio, 0.35, 0.72, 42, 95);
  const expFactor = clamp(s.innings / 30, 0, 1);

  const raw =
    avgScore * 0.34 +
    srScore * 0.32 +
    consistencyScore * 0.18 +
    boundaryScore * 0.16;

  // Shrink small samples toward 52 baseline so 1-innings outliers don't inflate ratings
  const shrunk = 52 + (raw - 52) * (0.42 + 0.58 * expFactor);
  const expBonus = clamp(Math.log10(Math.max(1, s.runs)) * 1.8, 0, 6);
  return Math.round(clamp(shrunk + expBonus - 2, 28, 98));
}

/**
 * Computes custom bowling rating (0-100) using wickets, economy, average, strike rate & volume.
 */
export function computeBowlingScore(s: StatLine): number {
  if (s.ballsBowled < 6) return 25;
  const overs = s.ballsBowled / 6;
  const econ = s.runsConceded / overs;
  const wkts = s.wickets;
  const bowlAvg = wkts > 0 ? s.runsConceded / wkts : 65;
  const bowlSr = wkts > 0 ? s.ballsBowled / wkts : 55;
  const wktsPerMatch = s.matches > 0 ? wkts / s.matches : 0;

  const econScore = scale(10.6 - econ, 0, 4.4, 38, 96);
  const avgScore = scale(48 - bowlAvg, 0, 31, 38, 96);
  const srScore = scale(36 - bowlSr, 0, 22, 38, 96);
  const strikeImpact = scale(wktsPerMatch, 0.2, 1.55, 40, 96);
  const expFactor = clamp(s.ballsBowled / 600, 0, 1);

  const raw =
    econScore * 0.34 +
    avgScore * 0.24 +
    srScore * 0.22 +
    strikeImpact * 0.2;

  const shrunk = 52 + (raw - 52) * (0.4 + 0.6 * expFactor);
  const expBonus = clamp(Math.log10(Math.max(1, wkts + 1)) * 2.5, 0, 5.5);
  return Math.round(clamp(shrunk + expBonus - 2, 28, 98));
}

export function computeFieldingScore(s: StatLine, role: RoleCode): number {
  if (s.matches <= 0) return 50;
  const perMatch = (s.catches + s.stumpings * 1.6) / s.matches;
  const capMax = role === 'WK' ? 1.1 : 0.65;
  return Math.round(scale(perMatch, 0.08, capMax, 48, 95));
}

export function computeRoleOverall(
  role: RoleCode,
  bat: number,
  bowl: number,
  field: number,
  s: StatLine
): number {
  if (s.matches === 0) return 52;
  if (role === 'BAT') {
    return Math.round(clamp(bat * 0.92 + field * 0.08, 35, 98));
  }
  if (role === 'WK') {
    return Math.round(clamp(bat * 0.8 + field * 0.2, 35, 97));
  }
  if (role === 'BOWL') {
    return Math.round(clamp(bowl * 0.9 + bat * 0.05 + field * 0.05, 35, 98));
  }
  // All-rounder: balanced blend + dual-skill bonus
  const synergy = bat >= 68 && bowl >= 68 ? 4 : bat >= 60 && bowl >= 60 ? 2 : 0;
  return Math.round(clamp(bat * 0.5 + bowl * 0.44 + field * 0.06 + synergy, 35, 98));
}

export function determineConfidence(matches: number): RatingConfidence {
  if (matches >= 25) return 'high';
  if (matches >= 8) return 'medium';
  return 'low';
}

export function computeFullPlayerRatings(params: {
  role: RoleCode;
  career: StatLine;
  seasonMap: Map<number, StatLine>;
  cappedStatus: 'capped' | 'uncapped' | 'unknown';
}): ComputedRating {
  const { role, career, seasonMap, cappedStatus } = params;

  const battingRating = computeBattingScore(career);
  const bowlingRating = computeBowlingScore(career);
  const fieldingRating = computeFieldingScore(career, role);
  const careerRating = computeRoleOverall(role, battingRating, bowlingRating, fieldingRating, career);

  // Prime-performance rating: best 2-season rolling window (or single standout season >= 10 matches)
  let primeRating = careerRating;
  const years = Array.from(seasonMap.keys()).sort((a, b) => a - b);

  for (let i = 0; i < years.length; i++) {
    const y1 = years[i]!;
    const s1 = seasonMap.get(y1)!;
    if (s1.matches >= 9) {
      const b1 = computeBattingScore(s1);
      const w1 = computeBowlingScore(s1);
      const f1 = computeFieldingScore(s1, role);
      const ov1 = computeRoleOverall(role, b1, w1, f1, s1);
      primeRating = Math.max(primeRating, ov1);
    }

    if (i + 1 < years.length) {
      const y2 = years[i + 1]!;
      if (y2 - y1 <= 2) {
        const s2 = seasonMap.get(y2)!;
        const combined: StatLine = {
          matches: s1.matches + s2.matches,
          innings: s1.innings + s2.innings,
          runs: s1.runs + s2.runs,
          ballsFaced: s1.ballsFaced + s2.ballsFaced,
          notOuts: s1.notOuts + s2.notOuts,
          highestScore: Math.max(s1.highestScore, s2.highestScore),
          highestScoreNotOut: s1.highestScore >= s2.highestScore ? s1.highestScoreNotOut : s2.highestScoreNotOut,
          hundreds: s1.hundreds + s2.hundreds,
          fifties: s1.fifties + s2.fifties,
          fours: s1.fours + s2.fours,
          sixes: s1.sixes + s2.sixes,
          wickets: s1.wickets + s2.wickets,
          ballsBowled: s1.ballsBowled + s2.ballsBowled,
          runsConceded: s1.runsConceded + s2.runsConceded,
          catches: s1.catches + s2.catches,
          stumpings: s1.stumpings + s2.stumpings,
        };
        if (combined.matches >= 12) {
          const b2 = computeBattingScore(combined);
          const w2 = computeBowlingScore(combined);
          const f2 = computeFieldingScore(combined, role);
          const ov2 = computeRoleOverall(role, b2, w2, f2, combined);
          primeRating = Math.max(primeRating, ov2);
        }
      }
    }
  }

  // Blend 70% career + 30% prime for standard auction overall rating
  const overallRating = Math.round(clamp(careerRating * 0.7 + primeRating * 0.3, 35, 98));
  const confidence = determineConfidence(career.matches);

  // Fantasy Base Price Slabs: 30, 50, 75, 100, 125, 150, 200 Lakhs
  let fantasyBasePriceLakhs = 30;
  if (overallRating >= 85 && career.matches >= 35) {
    fantasyBasePriceLakhs = 200;
  } else if (overallRating >= 79 && career.matches >= 20) {
    fantasyBasePriceLakhs = 150;
  } else if (overallRating >= 74 && career.matches >= 12) {
    fantasyBasePriceLakhs = 125;
  } else if (overallRating >= 68) {
    fantasyBasePriceLakhs = 100;
  } else if (overallRating >= 60) {
    fantasyBasePriceLakhs = 75;
  } else if (overallRating >= 52 || cappedStatus === 'capped') {
    fantasyBasePriceLakhs = 50;
  }

  return {
    careerRating,
    primeRating,
    overallRating,
    battingRating,
    bowlingRating,
    fieldingRating,
    confidence,
    fantasyBasePriceLakhs,
  };
}
