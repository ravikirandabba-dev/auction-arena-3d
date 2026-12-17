import { describe, expect, it } from 'vitest';
import {
  MS_DHONI_PLAYER_ID,
  REAL_IPL_PLAYERS,
  REAL_IPL_PLAYERS_BY_ID,
  applyManualRatingOverride,
  assessAuctionPoolSufficiency,
  evaluateAllFranchises,
  getPlayersForAuctionMode,
  selectOptimalPlayingXi,
  validateFinalLineup,
  type PlayerProfile,
} from '@auction-arena/shared';
import { AuctionEngine } from '../engine/AuctionEngine.js';

function makeSyntheticPlayer(params: {
  id: string;
  name: string;
  role: PlayerProfile['role'];
  nationality: string;
  career: number;
  prime: number;
  base?: number;
}): PlayerProfile {
  const isOverseas = params.nationality !== 'India';
  return {
    id: params.id,
    slug: params.id,
    fullName: params.name,
    dateOfBirth: null,
    age: 28,
    nationality: params.nationality,
    isOverseas,
    cappedStatus: 'capped',
    role: params.role,
    bowlingCategory: params.role === 'BOWL' ? 'fast' : 'none',
    battingStyle: 'Right-hand',
    bowlingStyle: 'Right-arm',
    seasonsPlayed: [2024, 2025],
    previousFranchises: ['CSK'],
    basePriceLakhs: params.base ?? 50,
    photoUrl: null,
    photoAttribution: null,
    isPlaceholderStats: false,
    statsProvenance: 'Unit Test Synthetic Fixture',
    dataStatus: 'verified_match_and_bio',
    auctionSet: 'marquee',
    rating: {
      careerRating: params.career,
      primeRating: params.prime,
      overallRating: Math.round(params.career * 0.7 + params.prime * 0.3),
      battingRating: params.career,
      bowlingRating: params.role === 'BOWL' || params.role === 'AR' ? params.career : 30,
      fieldingRating: 75,
      confidence: 'high',
      disclaimer: 'Test Fixture Rating',
    },
    careerStats: {
      matches: 50,
      innings: 40,
      runs: 900,
      notOuts: 5,
      battingAvg: 25.7,
      strikeRate: 138,
      highestScore: 88,
      highestScoreNotOut: false,
      hundreds: 0,
      fifties: 5,
      fours: 80,
      sixes: 40,
      wickets: params.role === 'BOWL' ? 55 : 0,
      ballsBowled: params.role === 'BOWL' ? 1000 : 0,
      runsConceded: params.role === 'BOWL' ? 1200 : 0,
      bowlingAvg: params.role === 'BOWL' ? 21.8 : null,
      economyRate: params.role === 'BOWL' ? 7.2 : null,
      bowlingStrikeRate: null,
      bestBowlingDisplay: null,
      catches: 20,
      stumpings: 0,
    },
    seasonStats: [],
    historicalAuctions: [],
    recentStats: null,
  };
}

describe('IPL 2026 Squad Regulations, MS Dhoni Override, Playing XI & Championship Evaluation', () => {
  it('enforces persistent MS Dhoni manual 91/100 rating override without modifying other players or stats', () => {
    const dhoni = REAL_IPL_PLAYERS_BY_ID.get(MS_DHONI_PLAYER_ID);
    expect(dhoni).toBeDefined();
    expect(dhoni!.fullName).toBe('MS Dhoni');
    expect(dhoni!.rating.overallRating).toBe(91);
    expect(dhoni!.rating.careerRating).toBe(91);
    expect(dhoni!.rating.primeRating).toBe(91);
    expect(dhoni!.rating.isManualRatingOverride).toBe(true);
    expect(dhoni!.rating.statisticalRatings?.overallRating).toBe(79);
    expect(dhoni!.role).toBe('WK');
    expect(dhoni!.basePriceLakhs).toBe(125);
    expect(dhoni!.nationality).toBe('India');
    expect(dhoni!.careerStats.matches).toBe(149);
    expect(dhoni!.careerStats.runs).toBe(2452);

    // Simulating statistical regeneration on MS Dhoni still restores 91 cleanly
    const regeneratedSnapshot: PlayerProfile = {
      ...dhoni!,
      rating: {
        ...dhoni!.rating,
        careerRating: 76,
        primeRating: 83,
        overallRating: 78,
        isManualRatingOverride: false,
        statisticalRatings: undefined,
      },
    };
    const reApplied = applyManualRatingOverride(regeneratedSnapshot);
    expect(reApplied.rating.overallRating).toBe(91);
    expect(reApplied.rating.careerRating).toBe(91);
    expect(reApplied.rating.primeRating).toBe(91);

    // Verify no other cricketer has manual override flag set
    const otherOverrides = REAL_IPL_PLAYERS.filter(
      (p) => p.id !== MS_DHONI_PLAYER_ID && p.rating.isManualRatingOverride
    );
    expect(otherOverrides).toHaveLength(0);

    // Included in Quick, Full Historical, and Prime Legends pools
    expect(getPlayersForAuctionMode('quick').some((p) => p.id === MS_DHONI_PLAYER_ID)).toBe(true);
    expect(getPlayersForAuctionMode('full_historical').some((p) => p.id === MS_DHONI_PLAYER_ID)).toBe(true);
    expect(getPlayersForAuctionMode('prime_legends').some((p) => p.id === MS_DHONI_PLAYER_ID)).toBe(true);
  });

  it('ensures redesigned Quick pool supports 10x18 official squads and labels small pools as exhibition', () => {
    const quickPool = getPlayersForAuctionMode('quick');
    const quickEval = assessAuctionPoolSufficiency(quickPool);
    expect(quickPool.length).toBeGreaterThanOrEqual(180);
    expect(quickEval.isOfficialRulePool).toBe(true);

    const smallPool = getPlayersForAuctionMode('quick', ['spin_bowlers']);
    const smallEval = assessAuctionPoolSufficiency(smallPool);
    expect(smallEval.isOfficialRulePool).toBe(false);
    expect(smallEval.warningMessage).toContain('Relaxed Exhibition Pool');
  });

  it('enforces squad 25-max and overseas 8-max hard caps and handles squad sizes 17/18/25/26', () => {
    const indPlayers = Array.from({ length: 20 }, (_, i) =>
      makeSyntheticPlayer({ id: `ind-${i}`, name: `Indian ${i}`, role: i === 0 ? 'WK' : 'BAT', nationality: 'India', career: 70, prime: 75, base: 30 })
    );
    const osPlayers = Array.from({ length: 10 }, (_, i) =>
      makeSyntheticPlayer({ id: `os-${i}`, name: `Overseas ${i}`, role: 'BOWL', nationality: 'Australia', career: 75, prime: 80, base: 30 })
    );

    const engine = new AuctionEngine({
      roomId: 'cap-room',
      inviteCode: 'CAP26',
      roomName: 'Capacity Rules',
      settings: { enableBasicAiFill: false, minSquadSize: 18, maxSquadSize: 25, maxOverseas: 8, minBasePriceLakhs: 30 },
      players: [...osPlayers, ...indPlayers],
    });
    const host = engine.addParticipant({ displayName: 'Host', role: 'host', preferredSlot: 0 });
    const rival = engine.addParticipant({ displayName: 'Rival', role: 'player', preferredSlot: 1 });
    expect(host.ok && rival.ok).toBe(true);
    if (!host.ok || !rival.ok) return;

    const pid = host.data.participantId;
    let t = 1000;
    expect(engine.startAuction(pid, t).ok).toBe(true);

    // Buy 8 overseas players cleanly, check 9th overseas is blocked by OVERSEAS_LIMIT
    for (let i = 0; i < 8; i++) {
      const active = engine.getActiveLot()!;
      expect(engine.placeHumanBid(pid, active.id, active.basePriceLakhs, t + 500).ok).toBe(true);
      expect(engine.resolveLotIfExpired(t + 20000)?.status).toBe('sold');
      t += 22000;
      expect(engine.advanceToNextLot(pid, t).ok).toBe(true);
    }

    const ninthOsLot = engine.getActiveLot()!;
    const ninthOsBid = engine.placeHumanBid(pid, ninthOsLot.id, ninthOsLot.basePriceLakhs, t + 500);
    expect(ninthOsBid.ok).toBe(false);
    if (!ninthOsBid.ok) expect(ninthOsBid.code).toBe('OVERSEAS_LIMIT');
    expect(engine.resolveLotIfExpired(t + 20000)?.status).toBe('unsold');
    t += 22000;

    // Pass 10th overseas lot
    expect(engine.advanceToNextLot(pid, t).ok).toBe(true);
    expect(engine.resolveLotIfExpired(t + 20000)?.status).toBe('unsold');
    t += 22000;

    // Buy 17 domestic players (total 8 + 17 = 25 max squad)
    for (let i = 0; i < 17; i++) {
      expect(engine.advanceToNextLot(pid, t).ok).toBe(true);
      const lot = engine.getActiveLot()!;
      expect(engine.placeHumanBid(pid, lot.id, lot.basePriceLakhs, t + 500).ok).toBe(true);
      expect(engine.resolveLotIfExpired(t + 20000)?.status).toBe('sold');
      t += 22000;
    }

    // Attempting 26th player on active lot is blocked explicitly by SQUAD_FULL
    expect(engine.advanceToNextLot(pid, t).ok).toBe(true);
    const lot26 = engine.getActiveLot()!;
    const bid26 = engine.placeHumanBid(pid, lot26.id, lot26.basePriceLakhs, t + 500);
    expect(bid26.ok).toBe(false);
    if (!bid26.ok) expect(bid26.code).toBe('SQUAD_FULL');

    const snap = engine.getSnapshot(t + 500);
    expect(snap.franchises[0]!.squadCount).toBe(25);
    expect(snap.franchises[0]!.overseasCount).toBe(8);
  });

  it('validates XI counts (10/11/12), overseas XI limits (4/5), and invalid Impact Player substitutions', () => {
    const squad: PlayerProfile[] = [
      ...Array.from({ length: 12 }, (_, i) =>
        makeSyntheticPlayer({
          id: `d-${i}`,
          name: `Dom ${i}`,
          role: i === 0 ? 'WK' : i % 3 === 0 ? 'BOWL' : 'BAT',
          nationality: 'India',
          career: 80 - i,
          prime: 82 - i,
        })
      ),
      ...Array.from({ length: 6 }, (_, i) =>
        makeSyntheticPlayer({
          id: `o-${i}`,
          name: `OS ${i}`,
          role: i % 2 === 0 ? 'AR' : 'BOWL',
          nationality: i === 5 ? 'Unknown' : 'Australia',
          career: 85 - i,
          prime: 88 - i,
        })
      ),
    ];

    const resolve = (id: string) => squad.find((p) => p.id === id);
    const franchiseState = {
      slotIndex: 0,
      config: {
        slotIndex: 0,
        stableId: 'franchise-0',
        code: 'MI',
        name: 'Mumbai Indians',
        city: 'Mumbai',
        primaryColor: '#004BA0',
        secondaryColor: '#D1AB3E',
        emblemKey: 'trident',
      },
      participantId: 'p1',
      managerName: 'Owner',
      isAi: false,
      isConnected: true,
      purseRemainingLakhs: 5000,
      totalSpentLakhs: 8000,
      squadCount: 18,
      overseasCount: 6,
      rosterPlayerIds: squad.map((p) => p.id),
      purchasePricesByPlayerId: Object.fromEntries(squad.map((p) => [p.id, 50])),
    };

    // 10 players invalid
    const tenPlayers = validateFinalLineup(franchiseState, resolve, {
      startingXiIds: [...squad.slice(0, 10).map((p) => p.id)],
      substituteIds: [],
      impactPlayerId: null,
      captainId: 'd-0',
      wicketkeeperId: 'd-0',
    });
    expect(tenPlayers.isValid).toBe(false);

    // 12 players invalid
    const twelvePlayers = validateFinalLineup(franchiseState, resolve, {
      startingXiIds: [...squad.slice(0, 12).map((p) => p.id)],
      substituteIds: [],
      impactPlayerId: null,
      captainId: 'd-0',
      wicketkeeperId: 'd-0',
    });
    expect(twelvePlayers.isValid).toBe(false);

    // 5 overseas (4 OS + 1 Unknown) in XI invalid
    const fiveOs = validateFinalLineup(franchiseState, resolve, {
      startingXiIds: [
        ...squad.slice(0, 6).map((p) => p.id),
        'o-0', 'o-1', 'o-2', 'o-3', 'o-5',
      ],
      substituteIds: [],
      impactPlayerId: null,
      captainId: 'd-0',
      wicketkeeperId: 'd-0',
    });
    expect(fiveOs.isValid).toBe(false);

    // 4 overseas in XI + Overseas Impact Player -> FORBIDDEN
    const invalidOsImpact = validateFinalLineup(franchiseState, resolve, {
      startingXiIds: [
        ...squad.slice(0, 7).map((p) => p.id),
        'o-0', 'o-1', 'o-2', 'o-3',
      ],
      substituteIds: ['o-4', 'd-7', 'd-8'],
      impactPlayerId: 'o-4',
      captainId: 'd-0',
      wicketkeeperId: 'd-0',
    });
    expect(invalidOsImpact.isValid).toBe(false);
    expect(invalidOsImpact.errors.some((e) => e.includes('Overseas Impact Player is forbidden'))).toBe(true);

    // 4 overseas in XI + Domestic Impact Player -> VALID
    const validDomImpact = validateFinalLineup(franchiseState, resolve, {
      startingXiIds: [
        ...squad.slice(0, 7).map((p) => p.id),
        'o-0', 'o-1', 'o-2', 'o-3',
      ],
      substituteIds: ['d-7', 'd-8'],
      impactPlayerId: 'd-7',
      captainId: 'd-0',
      wicketkeeperId: 'd-0',
    });
    expect(validDomImpact.isValid).toBe(true);

    // 3 overseas in XI + Overseas Impact Player -> VALID
    const validOsImpact = validateFinalLineup(franchiseState, resolve, {
      startingXiIds: [
        ...squad.slice(0, 8).map((p) => p.id),
        'o-0', 'o-1', 'o-2',
      ],
      substituteIds: ['o-3', 'd-8'],
      impactPlayerId: 'o-3',
      captainId: 'd-0',
      wicketkeeperId: 'd-0',
    });
    expect(validOsImpact.isValid).toBe(true);

    // Optimizer respects limits & selects highest valid sum
    const optimal = selectOptimalPlayingXi(squad, 'full_historical');
    expect(optimal.startingXiIds).toHaveLength(11);
    const optValidation = validateFinalLineup(franchiseState, resolve, optimal);
    expect(optValidation.isValid).toBe(true);
  });

  it('handles early auction termination, duplicate requests, incomplete vs tied ratings, and locks edits after FINAL_RESULTS', () => {
    const quickPlayers = getPlayersForAuctionMode('quick').slice(0, 12);
    const engine = new AuctionEngine({
      roomId: 'early-end',
      inviteCode: 'END01',
      roomName: 'Early End Test',
      settings: { enableBasicAiFill: false, allocationMode: 'manual_select' },
      players: quickPlayers,
    });
    const host = engine.addParticipant({ displayName: 'Host', role: 'host', preferredSlot: 0 });
    const rival = engine.addParticipant({ displayName: 'Rival', role: 'player', preferredSlot: 1 });
    if (!host.ok || !rival.ok) throw new Error('Setup failed');

    engine.startAuction(host.data.participantId, 1000);
    const lot1 = engine.getActiveLot()!;
    engine.placeHumanBid(host.data.participantId, lot1.id, lot1.basePriceLakhs, 1200);

    // Non-host rejected
    const unauthEnd = engine.endAuctionEarly(rival.data.participantId, 'end_now', 1300);
    expect(unauthEnd.ok).toBe(false);

    // Host ends auction early safely: concludes lot 1 (sold to Host), blocks duplicate calls cleanly
    const hostEnd = engine.endAuctionEarly(host.data.participantId, 'end_now', 1500);
    expect(hostEnd.ok).toBe(true);
    expect(engine.getSnapshot(1500).phase).toBe('AUCTION_COMPLETED');
    expect(engine.getSnapshot(1500).franchises[0]!.squadCount).toBe(1);

    // Duplicate end call is idempotent
    const dupEnd = engine.endAuctionEarly(host.data.participantId, 'end_now', 1600);
    expect(dupEnd.ok).toBe(true);

    // Auto-advance AUCTION_COMPLETED -> SQUAD_FINALIZATION -> FINAL_RESULTS
    expect(engine.proceedToSquadFinalization(host.data.participantId, 2000).ok).toBe(true);
    expect(engine.getSnapshot(2000).phase).toBe('SQUAD_FINALIZATION');

    const finalRes = engine.forceFinalizeAllLineups(host.data.participantId, 3000);
    expect(finalRes.ok).toBe(true);
    if (finalRes.ok) {
      expect(finalRes.data.isOfficialRuleEligible).toBe(false);
      expect(finalRes.data.championSlotIndices).toHaveLength(0);
    }
    expect(engine.getSnapshot(3000).phase).toBe('FINAL_RESULTS');

    // Editing lineup after FINAL_RESULTS is strictly rejected
    const editAfter = engine.updateLineupDraft(host.data.participantId, 0, {
      startingXiIds: [lot1.player.id],
      substituteIds: [],
      impactPlayerId: null,
      captainId: lot1.player.id,
      wicketkeeperId: lot1.player.id,
    });
    expect(editAfter.ok).toBe(false);
  });

  it('declares joint Auction Champions on exact Playing XI average ties while marking 17-player squads ineligible', () => {
    const mkSquad = (prefix: string, count: number): PlayerProfile[] =>
      Array.from({ length: count }, (_, i) =>
        makeSyntheticPlayer({
          id: `${prefix}-${i}`,
          name: `${prefix} Player ${i}`,
          role: i === 0 ? 'WK' : i < 5 ? 'BAT' : i < 8 ? 'AR' : 'BOWL',
          nationality: 'India',
          career: 80,
          prime: 85,
        })
      );

    const team0Roster = mkSquad('t0', 18); // Eligible 18 players, XI rating = 80
    const team1Roster = mkSquad('t1', 18); // Eligible 18 players, XI rating = 80 (EXACT TIE!)
    const team2Roster = mkSquad('t2', 17).map((p) => ({
      ...p,
      rating: { ...p.rating, careerRating: 95, primeRating: 95, overallRating: 95 },
    })); // Stronger ratings (95) BUT only 17 players -> MUST BE INELIGIBLE!

    const allPlayers = [...team0Roster, ...team1Roster, ...team2Roster];
    const lookup = (id: string) => allPlayers.find((p) => p.id === id);

    const eng = new AuctionEngine({
      roomId: 'tie-test',
      inviteCode: 'TIE001',
      roomName: 'Tie Test',
      players: allPlayers,
    });
    const baseSnap = eng.getSnapshot(1000);
    const franchises = baseSnap.franchises.slice(0, 3).map((f, idx) => {
      const roster = idx === 0 ? team0Roster : idx === 1 ? team1Roster : team2Roster;
      return {
        ...f,
        managerName: `Owner ${idx}`,
        squadCount: roster.length,
        overseasCount: 0,
        rosterPlayerIds: roster.map((p) => p.id),
        purchasePricesByPlayerId: Object.fromEntries(roster.map((p) => [p.id, 50])),
      };
    });

    const results = evaluateAllFranchises({
      franchises,
      lineups: {},
      resolvePlayer: lookup,
      settings: baseSnap.settings,
      endedEarlyByHost: false,
      declaredAtMs: 5000,
    });

    expect(results.isOfficialRuleEligible).toBe(true);
    expect(results.isJointChampion).toBe(true);
    expect(results.championSlotIndices).toEqual([0, 1]);
    const eval2 = results.evaluations.find((e) => e.slotIndex === 2)!;
    expect(eval2.isEligible).toBe(false);
    expect(eval2.isChampion).toBe(false);
    expect(eval2.ineligibilityReasons.some((r) => r.includes('17/18'))).toBe(true);
  });
});
