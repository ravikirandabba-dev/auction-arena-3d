import {
  DEFAULT_MAX_OVERSEAS,
  DEFAULT_MAX_SQUAD_SIZE,
  DEFAULT_MIN_SQUAD_SIZE,
  MAX_IMPACT_PLAYERS,
  MAX_SUBSTITUTES,
  MAX_XI_OVERSEAS,
  MIN_XI_INDIAN,
  PLAYING_XI_SIZE,
} from './constants.js';
import type {
  AuctionMode,
  FinalizedLineupState,
  FinalResultsSummary,
  FranchiseEvaluation,
  FranchisePurchaseSummary,
  FranchiseSquadBreakdown,
  FranchiseState,
  LineupSelectionInput,
  LineupValidationResult,
  PlayerProfile,
  RoomSettings,
  SquadRoleCounts,
  TacticalAdviceItem,
} from './types.js';

export function isPlayerConsideredOverseas(
  player: Pick<PlayerProfile, 'isOverseas' | 'nationality'>
): boolean {
  return Boolean(player.isOverseas || player.nationality === 'Unknown');
}

export function isPlayerVerifiedIndian(
  player: Pick<PlayerProfile, 'isOverseas' | 'nationality'>
): boolean {
  return !isPlayerConsideredOverseas(player);
}

export function getScoringRatingMode(auctionMode: AuctionMode): 'career' | 'prime' {
  return auctionMode === 'prime_legends' ? 'prime' : 'career';
}

/**
 * Returns the single consistent team-evaluation / Best-XI rating for a room:
 * - careerRating in regular historical / quick modes
 * - primeRating in Prime Legends mode
 * Never mixes scoring systems within the same room.
 */
export function getLineupScoringRating(
  player: PlayerProfile,
  auctionMode: AuctionMode
): number {
  return auctionMode === 'prime_legends'
    ? player.rating.primeRating
    : player.rating.careerRating;
}

export function computeFranchiseSquadBreakdown(
  franchise: FranchiseState,
  resolvePlayer: (playerId: string) => PlayerProfile | undefined,
  settings: Pick<RoomSettings, 'minSquadSize' | 'maxSquadSize' | 'maxOverseas'> = {
    minSquadSize: DEFAULT_MIN_SQUAD_SIZE,
    maxSquadSize: DEFAULT_MAX_SQUAD_SIZE,
    maxOverseas: DEFAULT_MAX_OVERSEAS,
  }
): FranchiseSquadBreakdown {
  const roleCounts: SquadRoleCounts = { BAT: 0, BOWL: 0, AR: 0, WK: 0 };
  let indianCount = 0;
  let unknownNationalityCount = 0;
  let computedOverseas = 0;

  for (const pid of franchise.rosterPlayerIds) {
    const p = resolvePlayer(pid);
    if (!p) continue;
    roleCounts[p.role] += 1;
    if (p.nationality === 'Unknown') {
      unknownNationalityCount += 1;
    }
    if (isPlayerConsideredOverseas(p)) {
      computedOverseas += 1;
    } else {
      indianCount += 1;
    }
  }

  const squadCount = franchise.rosterPlayerIds.length;
  const overseasCount = Math.max(franchise.overseasCount, computedOverseas);

  return {
    squadCount,
    remainingSlots: Math.max(0, settings.maxSquadSize - squadCount),
    overseasCount,
    remainingOverseasSlots: Math.max(0, settings.maxOverseas - overseasCount),
    indianCount,
    unknownNationalityCount,
    minSquadCompleted: squadCount >= settings.minSquadSize,
    roleCounts,
  };
}

export function getSquadRegulationViolations(
  franchise: FranchiseState,
  settings: Pick<RoomSettings, 'minSquadSize' | 'maxSquadSize' | 'maxOverseas'> = {
    minSquadSize: DEFAULT_MIN_SQUAD_SIZE,
    maxSquadSize: DEFAULT_MAX_SQUAD_SIZE,
    maxOverseas: DEFAULT_MAX_OVERSEAS,
  }
): string[] {
  const reasons: string[] = [];
  if (franchise.squadCount < settings.minSquadSize) {
    reasons.push(
      `Squad below official minimum (${franchise.squadCount}/${settings.minSquadSize} players).`
    );
  }
  if (franchise.squadCount > settings.maxSquadSize) {
    reasons.push(
      `Squad exceeds maximum limit (${franchise.squadCount}/${settings.maxSquadSize} players).`
    );
  }
  if (franchise.overseasCount > settings.maxOverseas) {
    reasons.push(
      `Squad exceeds overseas limit (${franchise.overseasCount}/${settings.maxOverseas}).`
    );
  }
  return reasons;
}

export function validateFinalLineup(
  franchise: FranchiseState,
  resolvePlayer: (playerId: string) => PlayerProfile | undefined,
  lineup: LineupSelectionInput,
  _settings: Pick<RoomSettings, 'minSquadSize' | 'maxSquadSize' | 'maxOverseas'> = {
    minSquadSize: DEFAULT_MIN_SQUAD_SIZE,
    maxSquadSize: DEFAULT_MAX_SQUAD_SIZE,
    maxOverseas: DEFAULT_MAX_OVERSEAS,
  }
): LineupValidationResult {
  const errors: string[] = [];
  const ownedSet = new Set(franchise.rosterPlayerIds);

  const startingXiSet = new Set<string>();
  let duplicateXi = false;
  let unownedDetected = false;

  for (const pid of lineup.startingXiIds) {
    if (!ownedSet.has(pid)) {
      unownedDetected = true;
    }
    if (startingXiSet.has(pid)) {
      duplicateXi = true;
    }
    startingXiSet.add(pid);
  }

  if (unownedDetected) {
    errors.push('Starting XI contains a player not owned by this franchise.');
  }
  if (duplicateXi) {
    errors.push('Duplicate players are not allowed in the Starting XI.');
  }
  if (lineup.startingXiIds.length !== PLAYING_XI_SIZE) {
    errors.push(
      `Starting XI must contain exactly ${PLAYING_XI_SIZE} unique players (currently ${lineup.startingXiIds.length}).`
    );
  }

  const resolvedXi = lineup.startingXiIds
    .map((pid) => resolvePlayer(pid))
    .filter((p): p is PlayerProfile => Boolean(p));

  const overseasXiCount = resolvedXi.filter((p) => isPlayerConsideredOverseas(p)).length;
  const indianXiCount = resolvedXi.filter((p) => isPlayerVerifiedIndian(p)).length;

  if (overseasXiCount > MAX_XI_OVERSEAS) {
    errors.push(
      `Maximum ${MAX_XI_OVERSEAS} overseas/unknown-nationality players allowed in Starting XI (found ${overseasXiCount}).`
    );
  }
  if (lineup.startingXiIds.length === PLAYING_XI_SIZE && indianXiCount < MIN_XI_INDIAN) {
    errors.push(
      `Minimum ${MIN_XI_INDIAN} verified Indian players required in Starting XI (found ${indianXiCount}).`
    );
  }

  // Substitutes validation (up to 5 unique non-XI bench players)
  const subSet = new Set<string>();
  for (const pid of lineup.substituteIds) {
    if (!ownedSet.has(pid)) {
      errors.push('Substitute list contains an unowned player.');
      break;
    }
    if (startingXiSet.has(pid)) {
      errors.push('A Starting XI player cannot also be listed as a substitute.');
      break;
    }
    if (subSet.has(pid)) {
      errors.push('Duplicate players are not allowed in substitutes.');
      break;
    }
    subSet.add(pid);
  }
  if (lineup.substituteIds.length > MAX_SUBSTITUTES) {
    errors.push(`Maximum ${MAX_SUBSTITUTES} substitutes allowed.`);
  }

  // Captain & designated Wicketkeeper
  if (!lineup.captainId || !startingXiSet.has(lineup.captainId)) {
    errors.push('Exactly one captain from your Starting XI must be designated.');
  }
  if (!lineup.wicketkeeperId || !startingXiSet.has(lineup.wicketkeeperId)) {
    errors.push('One wicketkeeper from your Starting XI must be designated.');
  }

  // Impact Player rules (IPL 2026 overseas restriction)
  const overseasImpactAllowed = overseasXiCount < MAX_XI_OVERSEAS;
  if (lineup.impactPlayerId) {
    const impactPlayer = resolvePlayer(lineup.impactPlayerId);
    if (!ownedSet.has(lineup.impactPlayerId) || !impactPlayer) {
      errors.push('Selected Impact Player is not owned by this franchise.');
    } else if (startingXiSet.has(lineup.impactPlayerId)) {
      errors.push('Impact Player must come from the bench/substitutes, not the Starting XI.');
    } else {
      if (
        lineup.substituteIds.length >= MAX_SUBSTITUTES &&
        !subSet.has(lineup.impactPlayerId)
      ) {
        errors.push(
          `Impact Player must be included among your ${MAX_SUBSTITUTES} named substitutes.`
        );
      }
      if (isPlayerConsideredOverseas(impactPlayer) && !overseasImpactAllowed) {
        errors.push(
          'Overseas Impact Player is forbidden when 4 overseas players are already in the Starting XI.'
        );
      }
    }
  } else if (franchise.rosterPlayerIds.length > PLAYING_XI_SIZE && MAX_IMPACT_PLAYERS > 0) {
    // Only require Impact Player selection if valid bench candidates exist; if 4 overseas in XI & only overseas on bench, allow empty.
    const eligibleBenchExists = franchise.rosterPlayerIds.some((pid) => {
      if (startingXiSet.has(pid)) return false;
      const p = resolvePlayer(pid);
      if (!p) return false;
      return overseasImpactAllowed || !isPlayerConsideredOverseas(p);
    });
    if (eligibleBenchExists && lineup.substituteIds.length > 0) {
      // Optional unless user explicitly clears it; not fatal for validity if squad lacks eligible domestic bench
    }
  }

  // Non-binding tactical recommendations (explicitly NOT official IPL restrictions)
  const naturalWks = resolvedXi.filter((p) => p.role === 'WK').length;
  const bowlingOptions = resolvedXi.filter((p) => p.role === 'BOWL' || p.role === 'AR').length;
  const battingCore = resolvedXi.filter(
    (p) => p.role === 'BAT' || p.role === 'WK' || p.role === 'AR'
  ).length;

  const tacticalAdvice: TacticalAdviceItem[] = [
    {
      id: 'wk_depth',
      message: 'Tactical advice (not an official rule): Include at least 1 natural WK role in XI.',
      satisfied: naturalWks >= 1,
    },
    {
      id: 'bowling_attack',
      message: 'Tactical advice (not an official rule): Field at least 5 bowling options (BOWL/AR).',
      satisfied: bowlingOptions >= 5,
    },
    {
      id: 'batting_core',
      message: 'Tactical advice (not an official rule): Field at least 5 specialist/all-round batters.',
      satisfied: battingCore >= 5,
    },
  ];

  return {
    isValid: errors.length === 0,
    errors,
    startingXiCount: lineup.startingXiIds.length,
    overseasXiCount,
    indianXiCount,
    overseasImpactAllowed,
    tacticalAdvice,
  };
}

/**
 * Exact provably-optimal Best XI selector:
 * Evaluates k = 0..4 overseas players paired with (11 - k) domestic players
 * to maximize the arithmetic sum of the 11 starting ratings for the room's scoring mode.
 */
export function selectOptimalPlayingXi(
  roster: readonly PlayerProfile[],
  auctionMode: AuctionMode
): LineupSelectionInput {
  if (roster.length === 0) {
    return {
      startingXiIds: [],
      substituteIds: [],
      impactPlayerId: null,
      captainId: null,
      wicketkeeperId: null,
    };
  }

  const byScoreDesc = (a: PlayerProfile, b: PlayerProfile) =>
    getLineupScoringRating(b, auctionMode) - getLineupScoringRating(a, auctionMode) ||
    b.careerStats.matches - a.careerStats.matches ||
    a.id.localeCompare(b.id);

  const domestic = roster.filter((p) => isPlayerVerifiedIndian(p)).sort(byScoreDesc);
  const overseas = roster.filter((p) => isPlayerConsideredOverseas(p)).sort(byScoreDesc);

  const targetCount = Math.min(PLAYING_XI_SIZE, roster.length);
  let bestCombo: PlayerProfile[] | null = null;
  let bestSum = -1;

  for (let k = 0; k <= Math.min(MAX_XI_OVERSEAS, overseas.length, targetCount); k += 1) {
    const needDomestic = targetCount - k;
    if (domestic.length < needDomestic) continue;
    // Enforce >= 7 Indian rule whenever selecting full 11
    if (targetCount === PLAYING_XI_SIZE && needDomestic < MIN_XI_INDIAN) continue;

    const picked = [...domestic.slice(0, needDomestic), ...overseas.slice(0, k)];
    const sum = picked.reduce((acc, p) => acc + getLineupScoringRating(p, auctionMode), 0);
    if (sum > bestSum) {
      bestSum = sum;
      bestCombo = picked;
    }
  }

  // Fallback for incomplete abnormal edge rosters (e.g., < 7 domestic bought in incomplete squad)
  if (!bestCombo) {
    const pickedOverseas = overseas.slice(0, Math.min(MAX_XI_OVERSEAS, overseas.length, targetCount));
    const remaining = targetCount - pickedOverseas.length;
    bestCombo = [...domestic.slice(0, remaining), ...pickedOverseas];
  }

  // Order cleanly: highest rated -> batting display order (BAT/WK -> AR -> BOWL)
  const roleOrder: Record<PlayerProfile['role'], number> = {
    BAT: 0,
    WK: 1,
    AR: 2,
    BOWL: 3,
  };
  const orderedXi = [...bestCombo].sort(
    (a, b) => roleOrder[a.role] - roleOrder[b.role] || byScoreDesc(a, b)
  );
  const xiSet = new Set(orderedXi.map((p) => p.id));

  const captain = [...orderedXi].sort(byScoreDesc)[0] ?? null;
  const wkCandidate =
    [...orderedXi].filter((p) => p.role === 'WK').sort(byScoreDesc)[0] ??
    [...orderedXi].sort((a, b) => b.rating.fieldingRating - a.rating.fieldingRating)[0] ??
    null;

  const xiOverseasCount = orderedXi.filter((p) => isPlayerConsideredOverseas(p)).length;
  const allowOverseasImpact = xiOverseasCount < MAX_XI_OVERSEAS;

  const bench = roster.filter((p) => !xiSet.has(p.id)).sort(byScoreDesc);
  let subs: PlayerProfile[];
  if (!allowOverseasImpact) {
    const domesticBench = bench.filter((p) => isPlayerVerifiedIndian(p));
    const overseasBench = bench.filter((p) => isPlayerConsideredOverseas(p));
    subs = [...domesticBench, ...overseasBench].slice(0, MAX_SUBSTITUTES);
  } else {
    subs = bench.slice(0, MAX_SUBSTITUTES);
  }

  const eligibleImpact =
    subs.find((p) => allowOverseasImpact || isPlayerVerifiedIndian(p)) ?? null;

  return {
    startingXiIds: orderedXi.map((p) => p.id),
    substituteIds: subs.map((p) => p.id),
    impactPlayerId: eligibleImpact?.id ?? null,
    captainId: captain?.id ?? null,
    wicketkeeperId: wkCandidate?.id ?? null,
  };
}

export function evaluateAllFranchises(params: {
  franchises: readonly FranchiseState[];
  lineups: Readonly<Record<number, FinalizedLineupState>>;
  resolvePlayer: (playerId: string) => PlayerProfile | undefined;
  settings: RoomSettings;
  endedEarlyByHost: boolean;
  declaredAtMs: number;
}): FinalResultsSummary {
  const { franchises, lineups, resolvePlayer, settings, endedEarlyByHost, declaredAtMs } = params;
  const ratingModeUsed = getScoringRatingMode(settings.auctionMode);

  const evaluations: FranchiseEvaluation[] = franchises.map((f) => {
    const roster = f.rosterPlayerIds
      .map((pid) => resolvePlayer(pid))
      .filter((p): p is PlayerProfile => Boolean(p));

    const lineup = lineups[f.slotIndex];
    const resolvedInput: LineupSelectionInput = lineup
      ? {
          startingXiIds: lineup.startingXiIds,
          substituteIds: lineup.substituteIds,
          impactPlayerId: lineup.impactPlayerId,
          captainId: lineup.captainId,
          wicketkeeperId: lineup.wicketkeeperId,
        }
      : selectOptimalPlayingXi(roster, settings.auctionMode);

    const validation = validateFinalLineup(f, resolvePlayer, resolvedInput, settings);
    const ineligibilityReasons = [
      ...getSquadRegulationViolations(f, settings),
      ...validation.errors,
    ];

    const startingPlayers = resolvedInput.startingXiIds
      .map((pid) => resolvePlayer(pid))
      .filter((p): p is PlayerProfile => Boolean(p));

    const xiSum = startingPlayers.reduce(
      (sum, p) => sum + getLineupScoringRating(p, settings.auctionMode),
      0
    );
    const teamRatingRaw =
      startingPlayers.length === PLAYING_XI_SIZE ? xiSum / PLAYING_XI_SIZE : 0;
    const teamRatingRounded = Number(teamRatingRaw.toFixed(2));

    const breakdown = computeFranchiseSquadBreakdown(f, resolvePlayer, settings);

    // Secondary statistics (must NEVER alter Champion ranking)
    const meanScore = (items: PlayerProfile[]) =>
      items.length > 0
        ? Number(
            (
              items.reduce((s, p) => s + getLineupScoringRating(p, settings.auctionMode), 0) /
              items.length
            ).toFixed(2)
          )
        : 0;

    const batList = startingPlayers.filter((p) => p.role === 'BAT' || p.role === 'WK');
    const bowlList = startingPlayers.filter((p) => p.role === 'BOWL');
    const arList = startingPlayers.filter((p) => p.role === 'AR');
    const wkList = startingPlayers.filter((p) => p.role === 'WK');
    const xiSet = new Set(resolvedInput.startingXiIds);
    const benchList = roster.filter((p) => !xiSet.has(p.id));

    let mostExpensivePurchase: FranchisePurchaseSummary | null = null;
    let bestValuePurchase: FranchisePurchaseSummary | null = null;

    for (const p of roster) {
      const priceLakhs = f.purchasePricesByPlayerId[p.id] ?? p.basePriceLakhs;
      const r = getLineupScoringRating(p, settings.auctionMode);
      const valueRatio = Number(((r * 100) / Math.max(1, priceLakhs)).toFixed(2));
      if (!mostExpensivePurchase || priceLakhs > mostExpensivePurchase.priceLakhs) {
        mostExpensivePurchase = {
          playerId: p.id,
          playerName: p.fullName,
          priceLakhs,
          rating: r,
          valueRatio,
        };
      }
      if (
        !bestValuePurchase ||
        valueRatio > bestValuePurchase.valueRatio ||
        (valueRatio === bestValuePurchase.valueRatio && r > bestValuePurchase.rating)
      ) {
        bestValuePurchase = {
          playerId: p.id,
          playerName: p.fullName,
          priceLakhs,
          rating: r,
          valueRatio,
        };
      }
    }

    const isEligible = ineligibilityReasons.length === 0;

    return {
      slotIndex: f.slotIndex,
      franchiseCode: f.config.code,
      franchiseName: f.config.name,
      managerName: f.managerName,
      isAi: f.isAi,
      rank: null,
      isEligible,
      isChampion: false,
      isJointWinner: false,
      ineligibilityReasons,
      ratingModeUsed,
      teamRatingRaw,
      teamRatingRounded,
      squadCount: breakdown.squadCount,
      overseasCount: breakdown.overseasCount,
      indianCount: breakdown.indianCount,
      startingXiIds: resolvedInput.startingXiIds,
      substituteIds: resolvedInput.substituteIds,
      impactPlayerId: resolvedInput.impactPlayerId,
      captainId: resolvedInput.captainId,
      wicketkeeperId: resolvedInput.wicketkeeperId,
      overallSquadRating: meanScore(roster),
      battingStrength:
        batList.length > 0
          ? Number(
              (
                batList.reduce((s, p) => s + p.rating.battingRating, 0) / batList.length
              ).toFixed(1)
            )
          : 0,
      bowlingStrength:
        bowlList.length + arList.length > 0
          ? Number(
              (
                [...bowlList, ...arList].reduce((s, p) => s + p.rating.bowlingRating, 0) /
                (bowlList.length + arList.length)
              ).toFixed(1)
            )
          : 0,
      allRounderStrength: meanScore(arList),
      wicketkeepingStrength:
        wkList.length > 0
          ? Number(
              (
                wkList.reduce((s, p) => s + p.rating.fieldingRating, 0) / wkList.length
              ).toFixed(1)
            )
          : 0,
      benchStrength: meanScore(benchList),
      totalSpentLakhs: f.totalSpentLakhs,
      purseRemainingLakhs: f.purseRemainingLakhs,
      mostExpensivePurchase,
      bestValuePurchase,
    };
  });

  // Sort strictly by official eligibility first, then FULL-PRECISION teamRatingRaw descending
  const sorted = [...evaluations].sort((a, b) => {
    if (a.isEligible !== b.isEligible) return a.isEligible ? -1 : 1;
    if (b.teamRatingRaw !== a.teamRatingRaw) return b.teamRatingRaw - a.teamRatingRaw;
    return a.slotIndex - b.slotIndex;
  });

  const eligibleTeams = sorted.filter((e) => e.isEligible);
  const championSlotIndices: number[] = [];

  if (eligibleTeams.length > 0) {
    let currentRank = 1;
    let prevScore: number | null = null;
    for (let i = 0; i < eligibleTeams.length; i += 1) {
      const ev = eligibleTeams[i]!;
      if (prevScore !== null && Math.abs(ev.teamRatingRaw - prevScore) >= 1e-9) {
        currentRank = i + 1;
      }
      ev.rank = currentRank;
      prevScore = ev.teamRatingRaw;
    }

    const topScore = eligibleTeams[0]!.teamRatingRaw;
    const winners = eligibleTeams.filter((e) => Math.abs(e.teamRatingRaw - topScore) < 1e-9);
    const isJoint = winners.length > 1;
    for (const w of winners) {
      w.isChampion = true;
      w.isJointWinner = isJoint;
      championSlotIndices.push(w.slotIndex);
    }
  }

  const championNames = championSlotIndices.map(
    (slot) => sorted.find((e) => e.slotIndex === slot)?.franchiseName ?? `Slot ${slot}`
  );

  const isOfficialRuleEligible = championSlotIndices.length > 0;
  const isJointChampion = championSlotIndices.length > 1;

  const championTitle =
    championSlotIndices.length === 0
      ? 'No Official-Rule Champion (All Squads Incomplete or Ineligible)'
      : isJointChampion
        ? `Joint Auction Champions: ${championNames.join(' & ')}`
        : `Auction Champion: ${championNames[0]}`;

  return {
    declaredAtMs,
    ratingModeUsed,
    endedEarlyByHost,
    isOfficialRuleEligible,
    championSlotIndices,
    isJointChampion,
    championTitle,
    evaluations: sorted,
  };
}
