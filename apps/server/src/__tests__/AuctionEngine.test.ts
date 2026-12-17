import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROOM_SETTINGS,
  INITIAL_PURSE_LAKHS,
  REAL_IPL_PLAYERS,
  SAMPLE_PROTOTYPE_PLAYERS,
  getNextBidAmountLakhs,
  resolveFranchiseConfig,
} from '@auction-arena/shared';
import { AuctionEngine } from '../engine/AuctionEngine.js';

describe('AuctionEngine authoritative rules', () => {
  function setupTwoPlayerEngine() {
    const engine = new AuctionEngine({
      roomId: 'room-test',
      inviteCode: 'TEST99',
      roomName: 'Unit Test Arena',
      settings: { enableBasicAiFill: false, bidTimerMs: 15000, bidExtensionMs: 10000 },
    });
    const host = engine.addParticipant({ displayName: 'Host', role: 'host', preferredSlot: 0 });
    const rival = engine.addParticipant({ displayName: 'Rival', role: 'player', preferredSlot: 1 });
    if (!host.ok || !rival.ok) throw new Error('Setup failed');
    return { engine, hostId: host.data.participantId, rivalId: rival.data.participantId };
  }

  it('initializes all 10 real IPL franchises with 130 Cr (13,000 Lakhs) and preserves legacy mappings', () => {
    const { engine } = setupTwoPlayerEngine();
    const snap = engine.getSnapshot(1000);
    expect(snap.franchises).toHaveLength(10);

    const expectedTeams = new Map<string, string>([
      ['MI', 'Mumbai Indians'],
      ['CSK', 'Chennai Super Kings'],
      ['RCB', 'Royal Challengers Bengaluru'],
      ['KKR', 'Kolkata Knight Riders'],
      ['DC', 'Delhi Capitals'],
      ['SRH', 'Sunrisers Hyderabad'],
      ['RR', 'Rajasthan Royals'],
      ['PBKS', 'Punjab Kings'],
      ['LSG', 'Lucknow Super Giants'],
      ['GT', 'Gujarat Titans'],
    ]);

    for (const f of snap.franchises) {
      expect(f.purseRemainingLakhs).toBe(INITIAL_PURSE_LAKHS);
      expect(f.config.stableId).toBe(`franchise-${f.slotIndex}`);
      expect(expectedTeams.get(f.config.code)).toBe(f.config.name);
      expectedTeams.delete(f.config.code);
    }
    expect(expectedTeams.size).toBe(0);
    expect(resolveFranchiseConfig('MM')?.code).toBe('MI');
    expect(resolveFranchiseConfig('BS')?.code).toBe('RCB');
    expect(resolveFranchiseConfig('KV')?.code).toBe('KKR');
    expect(resolveFranchiseConfig('AC')?.code).toBe('GT');
  });

  it('prevents concurrent stale bids, self-outbids, and unauthorized start', () => {
    const { engine, hostId, rivalId } = setupTwoPlayerEngine();

    const unauthStart = engine.startAuction(rivalId, 1000);
    expect(unauthStart.ok).toBe(false);

    const started = engine.startAuction(hostId, 1000);
    expect(started.ok).toBe(true);
    if (!started.ok) return;

    const lot = started.data;
    const openingBid = lot.basePriceLakhs;
    const nextBid = getNextBidAmountLakhs(openingBid, lot.basePriceLakhs);
    // Both host and rival click for base price simultaneously
    const b1 = engine.placeHumanBid(hostId, lot.id, openingBid, 1200);
    expect(b1.ok).toBe(true);

    const concurrentStale = engine.placeHumanBid(rivalId, lot.id, openingBid, 1201);
    expect(concurrentStale.ok).toBe(false);
    if (!concurrentStale.ok) {
      expect(concurrentStale.code).toBe('STALE_BID_AMOUNT');
    }

    // Host cannot outbid self
    const selfBid = engine.placeHumanBid(hostId, lot.id, nextBid, 1202);
    expect(selfBid.ok).toBe(false);
    if (!selfBid.ok) {
      expect(selfBid.code).toBe('ALREADY_HIGHEST');
    }

    // Rival places valid next increment
    const b2 = engine.placeHumanBid(rivalId, lot.id, nextBid, 1300);
    expect(b2.ok).toBe(true);
  });

  it('resolves sold lot atomically and deducts integer purse & overseas count', () => {
    const engine = new AuctionEngine({
      roomId: 'room-overseas',
      inviteCode: 'OVR123',
      roomName: 'Overseas Test',
      settings: { enableBasicAiFill: false, maxOverseas: 1, minSquadSize: 1, minBasePriceLakhs: 20 },
      players: [SAMPLE_PROTOTYPE_PLAYERS[1]!, SAMPLE_PROTOTYPE_PLAYERS[3]!], // two overseas players
    });
    const host = engine.addParticipant({ displayName: 'Host', role: 'host', preferredSlot: 0 });
    if (!host.ok) throw new Error('Failed');

    const start = engine.startAuction(host.data.participantId, 1000);
    expect(start.ok).toBe(true);
    if (!start.ok) return;

    const bid = engine.placeHumanBid(host.data.participantId, start.data.id, 200, 1500);
    expect(bid.ok).toBe(true);

    const outcome = engine.resolveLotIfExpired(20000);
    expect(outcome?.status).toBe('sold');
    expect(outcome?.winningSlotIndex).toBe(0);
    expect(outcome?.finalPriceLakhs).toBe(200);

    const snap = engine.getSnapshot(20000);
    expect(snap.franchises[0]!.purseRemainingLakhs).toBe(12800);
    expect(snap.franchises[0]!.overseasCount).toBe(1);

    // Advance to second overseas player -> slot 0 should be blocked by OVERSEAS_LIMIT
    const next = engine.advanceToNextLot(host.data.participantId, 21000);
    expect(next.ok).toBe(true);
    if (!next.ok || !next.data) return;

    const blockedBid = engine.placeHumanBid(host.data.participantId, next.data.id, 150, 21500);
    expect(blockedBid.ok).toBe(false);
    if (!blockedBid.ok) {
      expect(blockedBid.code).toBe('OVERSEAS_LIMIT');
    }
  });

  it('loads real 2016-2026 IPL players in normal gameplay, supports watchlists, and runs AI valuation', () => {
    expect(REAL_IPL_PLAYERS.length).toBeGreaterThan(1000);
    const fullEngine = new AuctionEngine({
      roomId: 'room-real',
      inviteCode: 'REAL26',
      roomName: 'Real Historical Arena',
      settings: { auctionMode: 'full_historical', enableBasicAiFill: true },
    });
    const host = fullEngine.addParticipant({ displayName: 'Host', role: 'host', preferredSlot: 0 });
    expect(host.ok).toBe(true);
    if (!host.ok) return;

    const snapLobby = fullEngine.getSnapshot(1000);
    expect(snapLobby.totalLotsCount).toBe(REAL_IPL_PLAYERS.length);

    const start = fullEngine.startAuction(host.data.participantId, 1000);
    expect(start.ok).toBe(true);
    if (!start.ok) return;
    expect(start.data.player.isPlaceholderStats).toBe(false);

    // Watchlist toggle
    const added = fullEngine.toggleWatchlist(host.data.participantId, start.data.player.id);
    expect(added.ok && added.data).toBe(true);
    expect(fullEngine.getSnapshot(1100).watchlists[host.data.participantId]).toContain(
      start.data.player.id
    );

    // Intelligent AI places an opening bid on marquee star
    const aiBid = fullEngine.evaluatePrototypeAiBid(3000);
    expect(aiBid).not.toBeNull();

    // Data quality checks:
    // 1. Unknown-style bowlers are never falsely classified as 'fast' or 'fast_bowlers'
    const unknownStyleBowlers = REAL_IPL_PLAYERS.filter(
      (p) => p.role === 'BOWL' && p.bowlingStyle === 'Not Recorded'
    );
    expect(unknownStyleBowlers.length).toBeGreaterThan(0);
    for (const b of unknownStyleBowlers) {
      expect(b.bowlingCategory).toBe('unknown');
      expect(b.auctionSet).not.toBe('fast_bowlers');
    }

    // 2. Unknown-nationality players are marked overseas-restricted so they cannot bypass overseas cap
    const unknownNatPlayers = REAL_IPL_PLAYERS.filter((p) => p.nationality === 'Unknown');
    expect(unknownNatPlayers.length).toBeGreaterThan(0);
    for (const p of unknownNatPlayers) {
      expect(p.isOverseas).toBe(true);
    }
  });

  it('prevents unknown-nationality players from bypassing overseas player limits', () => {
    const unknownNat = REAL_IPL_PLAYERS.find((p) => p.nationality === 'Unknown')!;
    const engine = new AuctionEngine({
      roomId: 'room-unknown-os',
      inviteCode: 'UNK123',
      roomName: 'Unknown Nationality Overseas Guard',
      settings: { enableBasicAiFill: false, maxOverseas: 0, minSquadSize: 1, minBasePriceLakhs: 30 },
      players: [unknownNat],
    });
    const host = engine.addParticipant({ displayName: 'Host', role: 'host', preferredSlot: 0 });
    expect(host.ok).toBe(true);
    if (!host.ok) return;

    const start = engine.startAuction(host.data.participantId, 1000);
    expect(start.ok).toBe(true);
    if (!start.ok) return;

    const bid = engine.placeHumanBid(host.data.participantId, start.data.id, unknownNat.basePriceLakhs, 1200);
    expect(bid.ok).toBe(false);
    if (!bid.ok) {
      expect(bid.code).toBe('OVERSEAS_LIMIT');
    }
  });

  it('enforces full random mystery box draw, phase validation, uniqueness, AI fill, and reconnect safety', () => {
    const engine = new AuctionEngine({
      roomId: 'room-mystery',
      inviteCode: 'MYST01',
      roomName: 'Mystery Draw Arena',
      settings: {
        allocationMode: 'random_draw',
        enableBasicAiFill: true,
        bidTimerMs: 12000,
      },
      players: [SAMPLE_PROTOTYPE_PLAYERS[0]!],
    });

    const p1 = engine.addParticipant({ displayName: 'Owner 1', role: 'host' });
    const p2 = engine.addParticipant({ displayName: 'Owner 2', role: 'player' });
    const spec = engine.addParticipant({ displayName: 'Viewer', role: 'spectator' });
    expect(p1.ok && p2.ok && spec.ok).toBe(true);
    if (!p1.ok || !p2.ok || !spec.ok) return;

    // Lobby starts with unassigned franchises and hidden box contents
    const lobbySnap = engine.getSnapshot(1000);
    expect(lobbySnap.phase).toBe('LOBBY');
    expect(lobbySnap.mysteryBoxes).toHaveLength(10);
    for (const box of lobbySnap.mysteryBoxes) {
      expect(box.isOpened).toBe(false);
      expect(box.revealedSlotIndex).toBeNull();
      expect(box.revealedFranchiseCode).toBeNull();
    }
    expect(lobbySnap.participants.find((p) => p.id === p1.data.participantId)?.assignedSlot).toBeNull();
    expect(lobbySnap.participants.find((p) => p.id === p2.data.participantId)?.assignedSlot).toBeNull();

    // Cannot select a box while still in LOBBY
    const earlyBox = engine.selectMysteryBox(p1.data.participantId, 0, 1100);
    expect(earlyBox.ok).toBe(false);

    // Readiness toggle in lobby
    expect(engine.setParticipantReady(p2.data.participantId, true).ok).toBe(true);

    // Host begins mystery box draw
    const drawRes = engine.beginFranchiseDraw(p1.data.participantId, 2000);
    expect(drawRes.ok && drawRes.data).toBe('FRANCHISE_DRAW');

    // No lot timer starts during ceremony phases
    expect(engine.getSnapshot(2100).activeLot).toBeNull();

    // Unopened boxes remain secret
    for (const box of engine.getSnapshot(2100).mysteryBoxes) {
      expect(box.revealedFranchiseCode).toBeNull();
    }

    // Spectator cannot open a box
    const specPick = engine.selectMysteryBox(spec.data.participantId, 4, 2200);
    expect(specPick.ok).toBe(false);

    // First participant opens Box #4
    const pick1 = engine.selectMysteryBox(p1.data.participantId, 3, 2500);
    expect(pick1.ok).toBe(true);
    if (!pick1.ok) return;
    const slot1 = pick1.data.revealedSlotIndex!;
    expect(slot1).toBeGreaterThanOrEqual(0);
    expect(slot1).toBeLessThanOrEqual(9);

    // Concurrent second participant attempting same Box #4 is safely rejected
    const collision = engine.selectMysteryBox(p2.data.participantId, 3, 2505);
    expect(collision.ok).toBe(false);
    if (!collision.ok) expect(collision.code).toBe('BOX_ALREADY_OPENED');

    // Owner 1 cannot open a second box
    const secondTry = engine.selectMysteryBox(p1.data.participantId, 7, 2510);
    expect(secondTry.ok).toBe(false);
    if (!secondTry.ok) expect(secondTry.code).toBe('ALREADY_ASSIGNED');

    // Owner 2 opens Box #8 and gets a distinct unique franchise
    const pick2 = engine.selectMysteryBox(p2.data.participantId, 7, 2600);
    expect(pick2.ok).toBe(true);
    if (!pick2.ok) return;
    expect(pick2.data.revealedSlotIndex).not.toBe(slot1);

    // Reconnecting during draw preserves assigned franchise immutably
    engine.markDisconnected(p1.data.participantId);
    const reconnected = engine.addParticipant({
      displayName: 'Owner 1',
      role: 'player',
      reconnectToken: p1.data.reconnectToken,
    });
    expect(reconnected.ok).toBe(true);
    expect(
      engine.getSnapshot(2700).participants.find((p) => p.id === p1.data.participantId)?.assignedSlot
    ).toBe(slot1);

    // Server advances automatically through TEAM_INTRODUCTION -> OPENING_CEREMONY -> AUCTION_ACTIVE
    expect(engine.advanceCeremonyIfReady(6200).phaseChanged).toBe(true);
    expect(engine.getSnapshot(6200).phase).toBe('TEAM_INTRODUCTION');

    // Remaining 8 franchises are now filled by AI teams
    const teamIntroSnap = engine.getSnapshot(6200);
    const aiTeams = teamIntroSnap.franchises.filter((f) => f.isAi);
    expect(aiTeams).toHaveLength(8);
    const assignedSlots = new Set(teamIntroSnap.franchises.map((f) => f.slotIndex));
    expect(assignedSlots.size).toBe(10);

    expect(engine.advanceCeremonyIfReady(10600).phaseChanged).toBe(true);
    expect(engine.getSnapshot(10600).phase).toBe('OPENING_CEREMONY');
    expect(engine.getSnapshot(10600).activeLot).toBeNull();

    // Bidding activates only when Opening Ceremony completes
    expect(engine.advanceCeremonyIfReady(17500).phaseChanged).toBe(true);
    const activeSnap = engine.getSnapshot(17500);
    expect(activeSnap.phase).toBe('AUCTION_ACTIVE');
    expect(activeSnap.activeLot?.endsAtMs).toBeGreaterThan(17500);

    // Place bid and resolve -> enters AUCTION_COMPLETED cleanly on final lot
    const lotId = activeSnap.activeLot!.id;
    expect(engine.placeHumanBid(p1.data.participantId, lotId, activeSnap.activeLot!.basePriceLakhs, 18000).ok).toBe(
      true
    );
    const outcome = engine.resolveLotIfExpired(35000);
    expect(outcome?.status).toBe('sold');
    expect(outcome?.winningSlotIndex).toBe(slot1);
    expect(engine.getSnapshot(35000).phase).toBe('AUCTION_COMPLETED');
    // Calling resolve again after lot resolved produces null (single gavel guarantee)
    expect(engine.resolveLotIfExpired(35500)).toBeNull();
  });
});
