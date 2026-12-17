import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  CreateRoomPayload,
  EarlyEndAuctionMode,
  JoinRoomPayload,
  LineupSelectionInput,
  MysteryBoxPublicState,
  PlayerProfile,
  RoomSnapshot,
  ServerToClientEvents,
} from '@auction-arena/shared';
import { soundController } from '../audio/soundEffects';
import { auctioneerNarration } from '../audio/auctioneerNarration';
import { getServerBaseUrl } from '../config/serverUrl';

const SERVER_URL = getServerBaseUrl();

function buildStatsSummary(player: PlayerProfile): string {
  const s = player.careerStats;
  if (!s || s.matches <= 0) {
    return `${player.seasonsPlayed.length > 0 ? `${player.seasonsPlayed.length} IPL seasons listed` : 'Listed in historical pool'}`;
  }
  if (player.role === 'BOWL') {
    const eco = s.economyRate !== null ? `, economy ${s.economyRate.toFixed(2)}` : '';
    return `${s.matches} matches, ${s.wickets} wickets${eco}`;
  }
  if (player.role === 'AR') {
    const sr = s.strikeRate !== null ? `, strike rate ${s.strikeRate.toFixed(1)}` : '';
    return `${s.matches} matches, ${s.runs} runs, ${s.wickets} wickets${sr}`;
  }
  const sr = s.strikeRate !== null ? `, strike rate ${s.strikeRate.toFixed(1)}` : '';
  return `${s.matches} matches, ${s.runs} runs${sr}`;
}

export interface UseAuctionClientOptions {
  enabled?: boolean;
  betaToken?: string | null;
  onBetaAuthRequired?: () => void;
}

export function useAuctionClient(options: UseAuctionClientOptions = {}) {
  const { enabled = true, betaToken = null, onBetaAuthRequired } = options;
  const socketRef = useRef<Socket<ServerToClientEvents, ClientToServerEvents> | null>(null);
  const [connected, setConnected] = useState(false);
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const snapshotRef = useRef<RoomSnapshot | null>(null);
  const [participantId, setParticipantId] = useState<string | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [pulseSlot, setPulseSlot] = useState<number | null>(null);
  const [hammerFlashAt, setHammerFlashAt] = useState<number>(0);
  const [lastRevealedBox, setLastRevealedBox] = useState<MysteryBoxPublicState | null>(null);
  const seededHistoryRef = useRef<boolean>(false);
  const serverOffsetRef = useRef<number>(0);
  const lastIntroducedLotIdRef = useRef<string | null>(null);
  const celebratedTimerRef = useRef<number | null>(null);

  const showError = useCallback((msg: string) => {
    setErrorToast(msg);
    setTimeout(() => {
      setErrorToast((prev) => (prev === msg ? null : prev));
    }, 4000);
  }, []);

  useEffect(() => {
    if (!enabled) {
      setConnected(false);
      return;
    }

    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(SERVER_URL, {
      transports: ['websocket', 'polling'],
      withCredentials: true,
      auth: betaToken ? { betaToken } : undefined,
    });
    socketRef.current = socket;

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', (err) => {
      setConnected(false);
      if (err?.message === 'BETA_ACCESS_REQUIRED') {
        onBetaAuthRequired?.();
      }
    });

    socket.on('room:snapshot', (nextSnap) => {
      const offset = nextSnap.serverNowMs - Date.now();
      serverOffsetRef.current = offset;
      setServerOffsetMs(offset);
      snapshotRef.current = nextSnap;

      if (!seededHistoryRef.current) {
        seededHistoryRef.current = true;
        const pastIds = nextSnap.history.map((h) => h.lotId);
        if (nextSnap.lastOutcome) pastIds.push(nextSnap.lastOutcome.lotId);
        soundController.markHistoricalLotsSeen(pastIds);
        auctioneerNarration.markKeysSeen(
          pastIds.flatMap((id) => [`intro:${id}`, `sold:${id}`, `unsold:${id}`])
        );
      }

      const inCeremony =
        nextSnap.phase === 'FRANCHISE_DRAW' ||
        nextSnap.phase === 'TEAM_INTRODUCTION' ||
        nextSnap.phase === 'OPENING_CEREMONY';
      soundController.setCeremonyMusicActive(inCeremony);

      if (nextSnap.phase === 'OPENING_CEREMONY') {
        void auctioneerNarration.enqueue({
          cueType: 'opening_welcome',
          dedupeKey: `opening:${nextSnap.roomId}`,
          totalLots: nextSnap.totalLotsCount,
        });
      }

      if (
        nextSnap.phase === 'AUCTION_ACTIVE' &&
        nextSnap.activeLot &&
        nextSnap.activeLot.status === 'active' &&
        nextSnap.activeLot.id !== lastIntroducedLotIdRef.current
      ) {
        lastIntroducedLotIdRef.current = nextSnap.activeLot.id;
        soundController.fadeOutCelebrationMusic();
        const p = nextSnap.activeLot.player;
        void auctioneerNarration.enqueue({
          cueType: 'lot_intro',
          dedupeKey: `intro:${nextSnap.activeLot.id}`,
          playerName: p.fullName,
          nationality: p.nationality,
          role: p.role,
          statsSummary: buildStatsSummary(p),
          basePriceLakhs: nextSnap.activeLot.basePriceLakhs,
          lotNumber: nextSnap.completedLotsCount + 1,
          totalLots: nextSnap.totalLotsCount,
        });
      }

      setSnapshot(nextSnap);
    });

    socket.on('mystery:box_revealed', (ev) => {
      setLastRevealedBox(ev.box);
      soundController.playMysteryBoxReveal();
      if (ev.box.revealedFranchiseName) {
        void auctioneerNarration.enqueue({
          cueType: 'franchise_intro',
          dedupeKey: `box:${ev.box.boxIndex}:${ev.box.revealedSlotIndex}`,
          franchiseName: ev.box.revealedFranchiseName,
          managerName: ev.participantName,
        });
      }
    });

    socket.on('bid:accepted', (ev) => {
      setPulseSlot(ev.bid.slotIndex);
      // Realistic quiet auditorium bidding: subtle cloth/chair movement only (NO electronic chime/drop)
      soundController.playSubtleMovement();
      const curSnap = snapshotRef.current;
      const franchiseName = curSnap?.franchises[ev.bid.slotIndex]?.config.name ?? ev.bid.franchiseCode;
      const playerName = curSnap?.activeLot?.player.fullName;
      const isWar = ev.bid.sequenceNum >= 5 && ev.bid.sequenceNum % 3 === 0;
      void auctioneerNarration.enqueue({
        cueType: isWar ? 'bidding_war' : 'bid_call',
        playerName,
        franchiseName,
        franchiseCode: ev.bid.franchiseCode,
        currentBidLakhs: ev.bid.amountLakhs,
        bidCount: ev.bid.sequenceNum,
      });
      setTimeout(() => setPulseSlot((cur) => (cur === ev.bid.slotIndex ? null : cur)), 600);
    });

    socket.on('lot:resolved', (ev) => {
      const estimatedServerNow = Date.now() + serverOffsetRef.current;
      const isFresh = Math.abs(estimatedServerNow - ev.outcome.resolvedAtMs) < 5000;
      if (!isFresh) return;

      setHammerFlashAt(Date.now());
      if (celebratedTimerRef.current !== null) {
        window.clearTimeout(celebratedTimerRef.current);
        celebratedTimerRef.current = null;
      }

      // Exact frame-synchronized contact fires from PodiumAndAuctioneer at 0.42s;
      // 460ms fallback guarantees tap if canvas tab is hidden/throttled (deduped by lotId).
      setTimeout(() => {
        soundController.triggerSynchronizedGavelTap(ev.outcome.lotId);
      }, 460);

      if (ev.outcome.status === 'sold' && ev.outcome.finalPriceLakhs !== null) {
        // Trigger energetic original celebration sting immediately after hammer lands (SOLD only)
        celebratedTimerRef.current = window.setTimeout(() => {
          soundController.triggerSoldCelebrationMusic(ev.outcome.lotId);
        }, 620);

        void auctioneerNarration.enqueue({
          cueType: 'sold',
          dedupeKey: `sold:${ev.outcome.lotId}`,
          playerName: ev.outcome.playerName,
          franchiseName: ev.outcome.winningFranchiseName ?? undefined,
          franchiseCode: ev.outcome.winningFranchiseCode ?? undefined,
          currentBidLakhs: ev.outcome.finalPriceLakhs,
        });
      } else {
        // UNSOLD: single gavel tap only, NO celebration music
        void auctioneerNarration.enqueue({
          cueType: 'unsold',
          dedupeKey: `unsold:${ev.outcome.lotId}`,
          playerName: ev.outcome.playerName,
        });
      }
    });

    socket.on('room:error', (err) => {
      showError(err.message);
    });

    socket.on('auction:champion_declared', (ev) => {
      const firstChamp = ev.results.evaluations.find((e) => e.isChampion);
      if (!ev.results.isOfficialRuleEligible || !firstChamp) {
        soundController.playAudienceApplause(0.25);
        return;
      }
      soundController.playAudienceApplause(0.85);
      soundController.triggerSoldCelebrationMusic(`champion_${ev.roomId}`);
      void auctioneerNarration.enqueue({
        cueType: 'champion_crowned',
        dedupeKey: `champion:${ev.roomId}:${ev.results.declaredAtMs}`,
        franchiseName: ev.results.championTitle,
        statsSummary: `Playing XI Rating ${firstChamp.teamRatingRounded}/100`,
      });
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [showError, enabled, betaToken, onBetaAuthRequired]);

  const createRoom = useCallback(
    (payload: CreateRoomPayload) => {
      return new Promise<boolean>((resolve) => {
        const socket = socketRef.current;
        if (!socket) return resolve(false);
        socket.emit('room:create', payload, (res) => {
          if (!res.ok) {
            showError(res.message);
            resolve(false);
            return;
          }
          const pastIds = res.snapshot.history.map((h) => h.lotId);
          if (res.snapshot.lastOutcome) pastIds.push(res.snapshot.lastOutcome.lotId);
          soundController.markHistoricalLotsSeen(pastIds);
          auctioneerNarration.markKeysSeen(
            pastIds.flatMap((id) => [`intro:${id}`, `sold:${id}`, `unsold:${id}`])
          );
          snapshotRef.current = res.snapshot;
          seededHistoryRef.current = true;
          setParticipantId(res.participantId);
          setServerOffsetMs(res.snapshot.serverNowMs - Date.now());
          setSnapshot(res.snapshot);
          sessionStorage.setItem(`aa3d_token_${res.snapshot.inviteCode}`, res.reconnectToken);
          resolve(true);
        });
      });
    },
    [showError]
  );

  const joinRoom = useCallback(
    (payload: JoinRoomPayload) => {
      return new Promise<boolean>((resolve) => {
        const socket = socketRef.current;
        if (!socket) return resolve(false);
        const savedToken = sessionStorage.getItem(
          `aa3d_token_${payload.inviteCode.trim().toUpperCase()}`
        );
        socket.emit(
          'room:join',
          { ...payload, reconnectToken: payload.reconnectToken ?? savedToken ?? undefined },
          (res) => {
            if (!res.ok) {
              showError(res.message);
              resolve(false);
              return;
            }
            const pastIds = res.snapshot.history.map((h) => h.lotId);
            if (res.snapshot.lastOutcome) pastIds.push(res.snapshot.lastOutcome.lotId);
            soundController.markHistoricalLotsSeen(pastIds);
            auctioneerNarration.markKeysSeen(
              pastIds.flatMap((id) => [`intro:${id}`, `sold:${id}`, `unsold:${id}`])
            );
            snapshotRef.current = res.snapshot;
            seededHistoryRef.current = true;
            setParticipantId(res.participantId);
            setServerOffsetMs(res.snapshot.serverNowMs - Date.now());
            setSnapshot(res.snapshot);
            sessionStorage.setItem(`aa3d_token_${res.snapshot.inviteCode}`, res.reconnectToken);
            resolve(true);
          }
        );
      });
    },
    [showError]
  );

  const setReady = useCallback(
    (ready: boolean) => {
      if (!socketRef.current || !snapshot) return;
      socketRef.current.emit('room:set_ready', { roomId: snapshot.roomId, ready }, (res) => {
        if (!res.ok) showError(res.message);
      });
    },
    [snapshot, showError]
  );

  const beginDraw = useCallback(() => {
    if (!socketRef.current || !snapshot) return;
    soundController.unlockAudio();
    socketRef.current.emit('room:begin_draw', { roomId: snapshot.roomId }, (res) => {
      if (!res.ok) showError(res.message);
    });
  }, [snapshot, showError]);

  const selectMysteryBox = useCallback(
    (boxIndex: number) => {
      if (!socketRef.current || !snapshot) return;
      soundController.unlockAudio();
      socketRef.current.emit(
        'mystery:select_box',
        { roomId: snapshot.roomId, boxIndex },
        (res) => {
          if (!res.ok) showError(res.message);
        }
      );
    },
    [snapshot, showError]
  );

  const advancePhase = useCallback(() => {
    if (!socketRef.current || !snapshot) return;
    socketRef.current.emit('room:advance_phase', { roomId: snapshot.roomId }, (res) => {
      if (!res.ok) showError(res.message);
    });
  }, [snapshot, showError]);

  const skipCeremony = useCallback(() => {
    if (!socketRef.current || !snapshot) return;
    socketRef.current.emit('room:skip_ceremony', { roomId: snapshot.roomId }, (res) => {
      if (!res.ok) showError(res.message);
    });
  }, [snapshot, showError]);

  const startAuction = useCallback(() => {
    if (!socketRef.current || !snapshot) return;
    socketRef.current.emit('room:start', { roomId: snapshot.roomId }, (res) => {
      if (!res.ok) showError(res.message);
    });
  }, [snapshot, showError]);

  const nextLot = useCallback(() => {
    if (!socketRef.current || !snapshot) return;
    socketRef.current.emit('room:next_lot', { roomId: snapshot.roomId }, (res) => {
      if (!res.ok) showError(res.message);
    });
  }, [snapshot, showError]);

  const togglePause = useCallback(() => {
    if (!socketRef.current || !snapshot) return;
    socketRef.current.emit('room:toggle_pause', { roomId: snapshot.roomId }, (res) => {
      if (!res.ok) showError(res.message);
    });
  }, [snapshot, showError]);

  const placeBid = useCallback(
    (lotId: string, expectedAmountLakhs: number) => {
      if (!socketRef.current || !snapshot) return;
      socketRef.current.emit(
        'bid:place',
        { roomId: snapshot.roomId, lotId, expectedAmountLakhs },
        (res) => {
          if (!res.ok) showError(res.message);
        }
      );
    },
    [snapshot, showError]
  );

  const toggleWatchlist = useCallback(
    (playerId: string) => {
      if (!socketRef.current || !snapshot) return;
      socketRef.current.emit(
        'watchlist:toggle',
        { roomId: snapshot.roomId, playerId },
        (res) => {
          if (!res.ok) showError(res.message);
        }
      );
    },
    [snapshot, showError]
  );

  const endAuctionEarly = useCallback(
    (mode: EarlyEndAuctionMode) => {
      if (!socketRef.current || !snapshot) return;
      socketRef.current.emit(
        'room:end_auction',
        { roomId: snapshot.roomId, mode },
        (res) => {
          if (!res.ok) showError(res.message);
        }
      );
    },
    [snapshot, showError]
  );

  const proceedToFinalization = useCallback(() => {
    if (!socketRef.current || !snapshot) return;
    socketRef.current.emit('room:proceed_to_finalization', { roomId: snapshot.roomId }, (res) => {
      if (!res.ok) showError(res.message);
    });
  }, [snapshot, showError]);

  const updateLineup = useCallback(
    (slotIndex: number, lineup: LineupSelectionInput) => {
      if (!socketRef.current || !snapshot) return;
      socketRef.current.emit(
        'lineup:update',
        { roomId: snapshot.roomId, slotIndex, lineup },
        (res) => {
          if (!res.ok) showError(res.message);
        }
      );
    },
    [snapshot, showError]
  );

  const lockLineup = useCallback(
    (slotIndex: number, lineup: LineupSelectionInput): Promise<boolean> => {
      return new Promise((resolve) => {
        if (!socketRef.current || !snapshot) return resolve(false);
        socketRef.current.emit(
          'lineup:lock',
          { roomId: snapshot.roomId, slotIndex, lineup },
          (res) => {
            if (!res.ok) {
              showError(res.message);
              resolve(false);
              return;
            }
            resolve(true);
          }
        );
      });
    },
    [snapshot, showError]
  );

  const finalizeAllLineups = useCallback(() => {
    if (!socketRef.current || !snapshot) return;
    socketRef.current.emit('lineup:finalize_all', { roomId: snapshot.roomId }, (res) => {
      if (!res.ok) showError(res.message);
    });
  }, [snapshot, showError]);

  const myParticipant = useMemo(() => {
    if (!snapshot || !participantId) return null;
    return snapshot.participants.find((p) => p.id === participantId) ?? null;
  }, [snapshot, participantId]);

  const myFranchise = useMemo(() => {
    if (!snapshot || !myParticipant || myParticipant.assignedSlot === null) return null;
    return snapshot.franchises[myParticipant.assignedSlot] ?? null;
  }, [snapshot, myParticipant]);

  const myWatchlist = useMemo(() => {
    if (!snapshot || !participantId) return new Set<string>();
    return new Set(snapshot.watchlists[participantId] ?? []);
  }, [snapshot, participantId]);

  return {
    connected,
    snapshot,
    participantId,
    myParticipant,
    myFranchise,
    myWatchlist,
    serverOffsetMs,
    errorToast,
    pulseSlot,
    hammerFlashAt,
    lastRevealedBox,
    createRoom,
    joinRoom,
    setReady,
    beginDraw,
    selectMysteryBox,
    advancePhase,
    skipCeremony,
    startAuction,
    nextLot,
    togglePause,
    placeBid,
    toggleWatchlist,
    endAuctionEarly,
    proceedToFinalization,
    updateLineup,
    lockLineup,
    finalizeAllLineups,
  };
}
