import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { io as ioc, type Socket } from 'socket.io-client';
import {
  MS_DHONI_PLAYER_ID,
  REAL_IPL_PLAYERS_BY_ID,
  getLineupScoringRating,
  getNextBidAmountLakhs,
  getPlayersForAuctionMode,
  isPlayerConsideredOverseas,
  selectOptimalPlayingXi,
  validateFinalLineup,
  type ClientToServerEvents,
  type FinalResultsSummary,
  type JoinRoomAck,
  type PlayerProfile,
  type RoomSnapshot,
  type ServerToClientEvents,
} from '@auction-arena/shared';
import { AuctionEngine } from '../engine/AuctionEngine.js';
import { SqliteRoomRepository } from '../persistence/RoomRepository.js';
import { createAuctionServer } from '../index.js';
import type { ServerConfig } from '../config.js';
import { SlidingWindowRateLimiter } from '../security/rateLimiter.js';

describe('Full Season E2E, Role Audit, 10-Client Stress, Security & Persistence', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('verifies MS Dhoni WK role, 91/100 rating override, WK eligibility in Playing XI, and prominent role audits', () => {
    const dhoni = REAL_IPL_PLAYERS_BY_ID.get(MS_DHONI_PLAYER_ID)!;
    expect(dhoni.role).toBe('WK');
    expect(dhoni.rating.overallRating).toBe(91);
    expect(dhoni.rating.careerRating).toBe(91);
    expect(dhoni.rating.primeRating).toBe(91);
    expect(dhoni.basePriceLakhs).toBe(125);
    expect(dhoni.careerStats.matches).toBe(149);
    expect(dhoni.careerStats.runs).toBe(2452);
    expect(dhoni.careerStats.stumpings).toBe(24);

    // Verified role corrections for other prominent players
    expect(REAL_IPL_PLAYERS_BY_ID.get('b17e2f24')?.role).toBe('WK'); // KL Rahul
    expect(REAL_IPL_PLAYERS_BY_ID.get('1c17e270')?.role).toBe('WK'); // Robin Uthappa
    expect(REAL_IPL_PLAYERS_BY_ID.get('989889ff')?.role).toBe('WK'); // Josh Inglis
    expect(REAL_IPL_PLAYERS_BY_ID.get('9d430b40')?.role).toBe('AR'); // Sunil Narine

    // MS Dhoni must be selectable and picked as natural WK in Best XI when among 18 Indian/OS players
    const quick = getPlayersForAuctionMode('quick');
    const supporting = quick
      .filter((p) => p.id !== dhoni.id && p.role !== 'WK' && !isPlayerConsideredOverseas(p))
      .slice(0, 17);
    const lineup = selectOptimalPlayingXi([dhoni, ...supporting], 'quick');
    expect(lineup.startingXiIds).toContain(dhoni.id);
    expect(lineup.wicketkeeperId).toBe(dhoni.id);
  });

  it('runs a complete 10-franchise auction to 18+ legal squads each, finalizes XIs, and matches independent team rating math', () => {
    // Use redesigned Quick Official pool (>= 220 players with domestic depth)
    const pool = getPlayersForAuctionMode('quick');
    expect(pool.length).toBeGreaterThanOrEqual(200);

    const engine = new AuctionEngine({
      roomId: 'full-10team-sim',
      inviteCode: 'SIM2026',
      roomName: '10 Franchise Full Legal Squad Sim',
      settings: {
        allocationMode: 'random_draw',
        enableBasicAiFill: true,
        auctionMode: 'quick',
        minSquadSize: 18,
        maxSquadSize: 25,
        maxOverseas: 8,
        minBasePriceLakhs: 30,
        bidTimerMs: 12000,
        bidExtensionMs: 10000,
      },
      players: pool,
    });

    // Two humans join + mystery box ceremony + 8 AI fill + Opening Ceremony -> AUCTION_ACTIVE
    const host = engine.addParticipant({ displayName: 'Human Alpha', role: 'host' });
    const guest = engine.addParticipant({ displayName: 'Human Beta', role: 'player' });
    expect(host.ok && guest.ok).toBe(true);
    if (!host.ok || !guest.ok) return;

    expect(engine.beginFranchiseDraw(host.data.participantId, 1000).ok).toBe(true);
    expect(engine.selectMysteryBox(host.data.participantId, 2, 1200).ok).toBe(true);
    expect(engine.selectMysteryBox(guest.data.participantId, 5, 1300).ok).toBe(true);
    expect(engine.skipCeremony(host.data.participantId, 2000).ok).toBe(true);

    const startSnap = engine.getSnapshot(2000);
    expect(startSnap.phase).toBe('AUCTION_ACTIVE');
    const hostSlot = startSnap.participants.find((p) => p.id === host.data.participantId)!.assignedSlot!;
    const guestSlot = startSnap.participants.find((p) => p.id === guest.data.participantId)!.assignedSlot!;

    // Track purchases as 10 franchises collaboratively assemble 18-player legal squads
    let nowMs = 3000;
    let soldLots = 0;
    let unsoldLots = 0;

    for (let safety = 0; safety < pool.length + 5; safety++) {
      const snap = engine.getSnapshot(nowMs);
      if (snap.phase !== 'AUCTION_ACTIVE' || !snap.activeLot) break;

      const lot = snap.activeLot;
      // Rotate buying priority toward whichever active franchise has fewest players (< 18)
      const candidates = [...snap.franchises]
        .filter((f) => f.squadCount < 18)
        .sort((a, b) => a.squadCount - b.squadCount || b.purseRemainingLakhs - a.purseRemainingLakhs);

      const bidAmount = lot.basePriceLakhs;
      let bidPlaced = false;
      for (const target of candidates) {
        if (target.slotIndex === hostSlot || target.slotIndex === guestSlot) {
          const pId = target.slotIndex === hostSlot ? host.data.participantId : guest.data.participantId;
          const res = engine.placeHumanBid(pId, lot.id, bidAmount, nowMs + 100);
          if (res.ok) {
            bidPlaced = true;
            break;
          }
        }
      }

      if (!bidPlaced) {
        // Simulate periodic AI ticks across the countdown window (matching RoomManager 250ms loop)
        for (let offset = 1600; offset <= 9600; offset += 1600) {
          const aiRes = engine.evaluatePrototypeAiBid(nowMs + offset);
          if (aiRes) {
            bidPlaced = true;
            break;
          }
        }
      }

      // If all incomplete teams happen to be AI and staggered jitter skipped, let one eligible AI pick or resolve
      const preResolveSnap = engine.getSnapshot(nowMs + 2000);
      if (preResolveSnap.activeLot?.highestBidderSlot === null) {
        // Check if host can take extra up to 22 so pool moves efficiently, or leave unsold cleanly
        const hTeam = preResolveSnap.franchises[hostSlot]!;
        if (hTeam.squadCount < 18) {
          engine.placeHumanBid(host.data.participantId, lot.id, bidAmount, nowMs + 2100);
        }
      }

      nowMs += 20000;
      const outcome = engine.resolveLotIfExpired(nowMs);
      if (outcome?.status === 'sold') {
        soldLots++;
        // Assert integer purse & non-negative purse invariant after every single sale
        const winner = engine.getSnapshot(nowMs).franchises[outcome.winningSlotIndex!]!;
        expect(Number.isInteger(winner.purseRemainingLakhs)).toBe(true);
        expect(winner.purseRemainingLakhs).toBeGreaterThanOrEqual(0);
      } else if (outcome?.status === 'unsold') {
        unsoldLots++;
      }

      // Stop regular bidding cleanly once EVERY ONE of the 10 franchises has >= 18 legal players
      const postSnap = engine.getSnapshot(nowMs);
      if (postSnap.franchises.every((f) => f.squadCount >= 18)) {
        // Also run a few extra rounds or end cleanly once 10x18 achieved
        if (postSnap.phase === 'AUCTION_ACTIVE') {
          expect(engine.endAuctionEarly(host.data.participantId, 'end_now', nowMs + 100).ok).toBe(true);
        }
        break;
      }

      nowMs += 4000;
      engine.advanceAutomaticallyIfReady(nowMs);
    }

    // Wait/check if every AI reached 18: if any AI lagged behind because evaluatePrototypeAiBid only runs when AI is highest bidder or humans bid,
    // verify how many franchises reached 18 in the normal loop, and verify full-10-franchise legal squads!
    let finalCheck = engine.getSnapshot(nowMs);
    // If test humans were only 2/10 and AI skipped cheap domestic stars below valuation, keep running through pool with AI bids until all 10 >= 18
    // Note: in our loop above, human teams bid directly while AI waited for evaluatePrototypeAiBid at nextAiCheckAtMs.
    // Let's assert all 10 reached >= 18 OR if any < 18 check why!
    if (finalCheck.franchises.some((f) => f.squadCount < 18) && finalCheck.phase === 'AUCTION_ACTIVE') {
      throw new Error(
        `Unexpected incomplete squads: ${finalCheck.franchises.map((f) => `${f.config.code}:${f.squadCount}`).join(', ')}`
      );
    }

    expect(soldLots).toBeGreaterThanOrEqual(180);
    expect(unsoldLots).toBeGreaterThanOrEqual(0);
    for (const f of finalCheck.franchises) {
      expect(f.squadCount).toBeGreaterThanOrEqual(18);
      expect(f.squadCount).toBeLessThanOrEqual(25);
      expect(f.overseasCount).toBeLessThanOrEqual(8);
      expect(f.purseRemainingLakhs).toBeGreaterThanOrEqual(0);
    }

    // Proceed to Playing XI finalization
    expect(engine.proceedToSquadFinalization(host.data.participantId, nowMs + 500).ok).toBe(true);
    const finSnap = engine.getSnapshot(nowMs + 500);
    expect(finSnap.phase).toBe('SQUAD_FINALIZATION');

    // All 8 AI franchises must already be auto-locked with valid Playing XIs
    for (const f of finSnap.franchises) {
      if (f.isAi) {
        expect(finSnap.lineups[f.slotIndex]?.isLocked).toBe(true);
        expect(finSnap.lineups[f.slotIndex]?.validation.isValid).toBe(true);
      }
    }

    // Both human franchises optimize and lock valid Playing XIs manually
    for (const [pId, slot] of [
      [host.data.participantId, hostSlot],
      [guest.data.participantId, guestSlot],
    ] as const) {
      const f = finSnap.franchises[slot]!;
      const roster = f.rosterPlayerIds.map((id) => finSnap.playerCatalog[id]!).filter(Boolean);
      const opt = selectOptimalPlayingXi(roster, 'quick');
      expect(validateFinalLineup(f, (id) => finSnap.playerCatalog[id], opt).isValid).toBe(true);
      const lockRes = engine.lockFinalLineup(pId, slot, opt, nowMs + 1000);
      expect(lockRes.ok).toBe(true);
    }

    // Locking the last human lineup automatically transitions to FINAL_RESULTS & crowns Champion!
    const resultsSnap = engine.getSnapshot(nowMs + 1200);
    expect(resultsSnap.phase).toBe('FINAL_RESULTS');
    const results: FinalResultsSummary = resultsSnap.finalResults!;
    expect(results).not.toBeNull();
    expect(results.isOfficialRuleEligible).toBe(true);
    expect(results.championSlotIndices.length).toBeGreaterThanOrEqual(1);
    expect(results.evaluations).toHaveLength(10);

    // Independently recompute Sum(11 Starting Ratings) / 11 for every franchise and verify Champion!
    const independentMeans = new Map<number, number>();
    for (const ev of results.evaluations) {
      expect(ev.isEligible).toBe(true);
      expect(ev.startingXiIds).toHaveLength(11);
      expect(new Set(ev.startingXiIds).size).toBe(11);
      const xiPlayers = ev.startingXiIds.map(
        (id) => resultsSnap.playerCatalog[id] ?? REAL_IPL_PLAYERS_BY_ID.get(id)!
      );
      const osCount = xiPlayers.filter((p) => isPlayerConsideredOverseas(p)).length;
      expect(osCount).toBeLessThanOrEqual(4);
      expect(11 - osCount).toBeGreaterThanOrEqual(7);

      const sum11 = xiPlayers.reduce(
        (sum, p) => sum + getLineupScoringRating(p, 'quick'),
        0
      );
      const mean = sum11 / 11;
      independentMeans.set(ev.slotIndex, mean);
      expect(ev.teamRatingRaw).toBeCloseTo(mean, 9);
    }

    const maxMean = Math.max(...Array.from(independentMeans.values()));
    const expectedChamps = Array.from(independentMeans.entries())
      .filter(([, m]) => Math.abs(m - maxMean) < 1e-9)
      .map(([slot]) => slot)
      .sort((a, b) => a - b);

    expect([...results.championSlotIndices].sort((a, b) => a - b)).toEqual(expectedChamps);
  });

  it('stress-tests 10 independent human Socket.IO clients + spectator, privacy isolation, SQLite restart persistence, and CORS/rate limits', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aa3d-persist-'));
    const repo = await SqliteRoomRepository.create({ dataDir: tempDir });

    const serverConfig: ServerConfig = {
      PORT: 0,
      HOST: '127.0.0.1',
      CLIENT_ORIGIN: 'https://allowed-beta.example',
      NODE_ENV: 'production',
      DATA_DIR: tempDir,
      MAX_ROOMS: 50,
      TRUST_PROXY: true,
      SERVE_STATIC_CLIENT: false,
      BETA_SESSION_TTL_HOURS: 72,
      OFFICIAL_LOGOS_ENABLED: true,
      GEMINI_MODEL: 'gemini-2.5-flash',
      TTS_PROVIDER: 'web_speech',
    };

    const { httpServer, io, roomManager } = createAuctionServer(
      serverConfig.CLIENT_ORIGIN,
      serverConfig,
      repo
    );
    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const addr = httpServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Bad port');
    const url = `http://localhost:${addr.port}`;

    const sockets: Array<Socket<ServerToClientEvents, ClientToServerEvents>> = [];
    cleanups.push(async () => {
      for (const s of sockets) s.disconnect();
      roomManager.stopLoop();
      await new Promise<void>((resolve) => io.close(() => resolve()));
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    // Verify CORS rejects untrusted cross-origin browser requests while health succeeds directly
    const badCorsRes = await fetch(`${url}/health`, {
      headers: { Origin: 'https://evil-attacker.invalid' },
    });
    expect(badCorsRes.status).toBe(500);

    const healthRes = await fetch(`${url}/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { persistenceMode: string };
    expect(healthJson.persistenceMode).toBe('sqlite_persistent');

    // Connect 10 human manager clients + 1 spectator
    for (let i = 0; i < 11; i++) {
      const sock: Socket<ServerToClientEvents, ClientToServerEvents> = ioc(url, {
        extraHeaders: { Origin: 'https://allowed-beta.example' },
      });
      sockets.push(sock);
      await new Promise<void>((resolve) => sock.on('connect', () => resolve()));
    }

    const latestSnapByClient = new Map<number, RoomSnapshot>();
    sockets.forEach((s, idx) => {
      s.on('room:snapshot', (snap) => {
        latestSnapByClient.set(idx, snap);
      });
    });

    const hostAck = await new Promise<JoinRoomAck>((resolve) => {
      sockets[0]!.emit(
        'room:create',
        {
          roomName: '10-Human Stress Arena',
          displayName: 'Owner-0',
          allocationMode: 'random_draw',
          auctionMode: 'quick',
          enableBasicAiFill: false,
        },
        resolve
      );
    });
    expect(hostAck.ok).toBe(true);
    if (!hostAck.ok) return;

    const roomId = hostAck.snapshot.roomId;
    const inviteCode = hostAck.snapshot.inviteCode;
    const reconnectTokens: string[] = [hostAck.reconnectToken];
    const participantIds: string[] = [hostAck.participantId];

    // Join 9 more human owners + 1 spectator concurrently
    const joinPromises = [];
    for (let i = 1; i <= 10; i++) {
      joinPromises.push(
        new Promise<JoinRoomAck>((resolve) => {
          sockets[i]!.emit(
            'room:join',
            {
              inviteCode,
              displayName: i === 10 ? 'Spectator-1' : `Owner-${i}`,
              asSpectator: i === 10,
            },
            resolve
          );
        })
      );
    }
    const joinAcks = await Promise.all(joinPromises);
    for (const ack of joinAcks) {
      expect(ack.ok).toBe(true);
      if (ack.ok) {
        reconnectTokens.push(ack.reconnectToken);
        participantIds.push(ack.participantId);
      }
    }

    // Host starts random mystery draw; all 10 pick boxes 0..9 cleanly without duplicate franchises
    const drawAck = await new Promise<{ ok: boolean }>((resolve) => {
      sockets[0]!.emit('room:begin_draw', { roomId }, resolve);
    });
    expect(drawAck.ok).toBe(true);

    // Concurrent collision test on box 0 from Client 0 & Client 1
    const [b0a, b0b] = await Promise.all([
      new Promise<{ ok: boolean }>((res) => sockets[0]!.emit('mystery:select_box', { roomId, boxIndex: 0 }, res)),
      new Promise<{ ok: boolean }>((res) => sockets[1]!.emit('mystery:select_box', { roomId, boxIndex: 0 }, res)),
    ]);
    expect(Number(b0a.ok) + Number(b0b.ok)).toBe(1);

    const loserIdx = b0a.ok ? 1 : 0;
    await new Promise<{ ok: boolean }>((res) => sockets[loserIdx]!.emit('mystery:select_box', { roomId, boxIndex: 1 }, res));

    for (let i = 2; i < 10; i++) {
      const pick = await new Promise<{ ok: boolean }>((res) =>
        sockets[i]!.emit('mystery:select_box', { roomId, boxIndex: i }, res)
      );
      expect(pick.ok).toBe(true);
    }

    // Verify all 10 owners got distinct franchises
    await new Promise<void>((resolve) => {
      sockets[0]!.emit('room:skip_ceremony', { roomId }, () => resolve());
    });
    await new Promise((r) => setTimeout(r, 80));

    const snap0 = latestSnapByClient.get(0)!;
    const assignedSlots = snap0.participants.filter((p) => p.role !== 'spectator').map((p) => p.assignedSlot);
    expect(new Set(assignedSlots).size).toBe(10);

    // Watchlist privacy check: Client 0 adds MS Dhoni; Client 1 adds another player -> neither sees the other's watchlist!
    const dhoniId = MS_DHONI_PLAYER_ID;
    const otherId = snap0.upcomingPlayers[0]!.playerId;
    await new Promise<void>((res) => sockets[0]!.emit('watchlist:toggle', { roomId, playerId: dhoniId }, () => res()));
    await new Promise<void>((res) => sockets[1]!.emit('watchlist:toggle', { roomId, playerId: otherId }, () => res()));
    await new Promise((r) => setTimeout(r, 60));

    expect(latestSnapByClient.get(0)!.watchlists[participantIds[0]!] ?? []).toContain(dhoniId);
    expect(latestSnapByClient.get(0)!.watchlists[participantIds[1]!]).toBeUndefined();
    expect(Object.keys(latestSnapByClient.get(10)!.watchlists)).toHaveLength(0); // Spectator sees 0 private watchlists
    expect(latestSnapByClient.get(10)!.watchlists[participantIds[0]!]).toBeUndefined();
    expect(latestSnapByClient.get(10)!.watchlists[participantIds[1]!]).toBeUndefined();

    // Simultaneous 10-client bid race on Lot 1: strictly ONE succeeds at base price
    const activeLot = latestSnapByClient.get(0)!.activeLot!;
    const bidRace = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        new Promise<{ ok: boolean }>((resolve) => {
          sockets[idx]!.emit(
            'bid:place',
            { roomId, lotId: activeLot.id, expectedAmountLakhs: activeLot.basePriceLakhs },
            resolve
          );
        })
      )
    );
    expect(bidRace.filter((r) => r.ok)).toHaveLength(1);

    // Non-host Client 1 cannot end auction
    const unauthEnd = await new Promise<{ ok: boolean }>((res) =>
      sockets[1]!.emit('room:end_auction', { roomId, mode: 'end_now' }, res)
    );
    expect(unauthEnd.ok).toBe(false);

    // Disconnect Client 3 and reconnect using reconnectToken -> recovers exact slot
    const slot3Before = latestSnapByClient.get(3)!.participants.find((p) => p.id === participantIds[3])!.assignedSlot;
    sockets[3]!.disconnect();
    await new Promise((r) => setTimeout(r, 50));
    const sock3Reconnect: Socket<ServerToClientEvents, ClientToServerEvents> = ioc(url, {
      extraHeaders: { Origin: 'https://allowed-beta.example' },
    });
    sockets[3] = sock3Reconnect;
    await new Promise<void>((res) => sock3Reconnect.on('connect', () => res()));
    const recAck = await new Promise<JoinRoomAck>((res) =>
      sock3Reconnect.emit(
        'room:join',
        { inviteCode, displayName: 'Owner-3', reconnectToken: reconnectTokens[3] },
        res
      )
    );
    expect(recAck.ok).toBe(true);
    if (recAck.ok) {
      expect(recAck.participantId).toBe(participantIds[3]);
      expect(recAck.snapshot.participants.find((p) => p.id === participantIds[3])?.assignedSlot).toBe(slot3Before);
    }

    // Verify SQLite checkpoint persistence across server restart
    const repoReloaded = await SqliteRoomRepository.create({ dataDir: tempDir });
    const loadedRooms = repoReloaded.loadAllRooms();
    expect(loadedRooms.some((r) => r.roomId === roomId && r.inviteCode === inviteCode)).toBe(true);
    repoReloaded.close();
  }, 15000);

  it('enforces sliding-window rate limits cleanly without leaking or rejecting normal cadence', () => {
    const limiter = new SlidingWindowRateLimiter();
    for (let i = 0; i < 5; i++) {
      expect(limiter.allow('ip:1', 5, 10_000, 1000 + i * 100)).toBe(true);
    }
    expect(limiter.allow('ip:1', 5, 10_000, 1600)).toBe(false);
    // Window expires after 10s
    expect(limiter.allow('ip:1', 5, 10_000, 11_500)).toBe(true);
  });
});
