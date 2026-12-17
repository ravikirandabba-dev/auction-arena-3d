import crypto from 'node:crypto';
import {
  DEFAULT_ROOM_SETTINGS,
  FRANCHISES,
  REAL_IPL_PLAYERS_BY_ID,
  assertIntegerLakhs,
  assessAuctionPoolSufficiency,
  calculateMaxAllowedBidLakhs,
  evaluateAllFranchises,
  getNextBidAmountLakhs,
  getPlayersForAuctionMode,
  isPlayerConsideredOverseas,
  selectOptimalPlayingXi,
  validateFinalLineup,
  type AuctionLotState,
  type BidEventRecord,
  type CeremonyState,
  type EarlyEndAuctionMode,
  type FinalResultsSummary,
  type FinalizedLineupState,
  type FranchiseState,
  type LastHammerOutcome,
  type LineupSelectionInput,
  type MysteryBoxPublicState,
  type ParticipantInfo,
  type ParticipantRole,
  type PlayerProfile,
  type PlayerRole,
  type RoomPhase,
  type RoomSettings,
  type RoomSnapshot,
  type RoomStatus,
} from '@auction-arena/shared';

interface InternalParticipant extends ParticipantInfo {
  reconnectToken: string;
}

interface InternalMysteryBox {
  boxIndex: number;
  assignedSlot: number;
  isOpened: boolean;
  openedByParticipantId: string | null;
  openedByName: string | null;
  openedAtMs: number | null;
}

function unbiasedShuffleSlots(): number[] {
  const slots = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = slots.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = slots[i]!;
    slots[i] = slots[j]!;
    slots[j] = tmp;
  }
  return slots;
}

export interface SerializedRoomState {
  version: 1;
  roomId: string;
  inviteCode: string;
  roomName: string;
  settings: RoomSettings;
  status: RoomStatus;
  phase: RoomPhase;
  ceremony: CeremonyState | null;
  hostParticipantId: string;
  franchises: FranchiseState[];
  mysteryBoxes: InternalMysteryBox[];
  participants: InternalParticipant[];
  lots: Array<{
    id: string;
    lotOrder: number;
    playerId: string;
    customPlayer?: PlayerProfile;
    status: AuctionLotState['status'];
    basePriceLakhs: number;
    currentBidLakhs: number | null;
    highestBidderSlot: number | null;
    winningSlotIndex: number | null;
    finalPriceLakhs: number | null;
    bidSequence: number;
    endsAtMs: number | null;
    recentBids: BidEventRecord[];
  }>;
  activeLotIndex: number;
  pausedRemainingMs: number | null;
  history: LastHammerOutcome[];
  lastOutcome: LastHammerOutcome | null;
  watchlists: Record<string, string[]>;
  isCustomPool: boolean;
  terminationRequested: boolean;
  endedEarlyByHost: boolean;
  squadCompletionRoundActive: boolean;
  auctionCompletedAtMs: number | null;
  finalizationEndsAtMs: number | null;
  lineups: Record<number, FinalizedLineupState>;
  finalResults: FinalResultsSummary | null;
}

export type EngineResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string };

export class AuctionEngine {
  public readonly roomId: string;
  public readonly inviteCode: string;
  public readonly roomName: string;
  public readonly settings: RoomSettings;

  private status: RoomStatus = 'lobby';
  private phase: RoomPhase = 'LOBBY';
  private ceremony: CeremonyState | null = null;
  private hostParticipantId = '';
  private franchises: FranchiseState[];
  private mysteryBoxes: InternalMysteryBox[] = [];
  private participants = new Map<string, InternalParticipant>();
  private lots: AuctionLotState[];
  private activeLotIndex = -1;
  private pausedRemainingMs: number | null = null;
  private history: LastHammerOutcome[] = [];
  private lastOutcome: LastHammerOutcome | null = null;
  private nextAiCheckAtMs = 0;
  private playerCatalogById = new Map<string, PlayerProfile>();
  private watchlists = new Map<string, Set<string>>();
  private isCustomPool = false;
  private terminationRequested = false;
  private endedEarlyByHost = false;
  private squadCompletionRoundActive = false;
  private auctionCompletedAtMs: number | null = null;
  private finalizationEndsAtMs: number | null = null;
  private lineups: Record<number, FinalizedLineupState> = {};
  private finalResults: FinalResultsSummary | null = null;

  constructor(params: {
    roomId: string;
    inviteCode: string;
    roomName: string;
    settings?: Partial<RoomSettings>;
    players?: readonly PlayerProfile[];
    basePriceOverrides?: Record<string, number>;
  }) {
    this.roomId = params.roomId;
    this.inviteCode = params.inviteCode;
    this.roomName = params.roomName;
    this.settings = { ...DEFAULT_ROOM_SETTINGS, ...params.settings };

    assertIntegerLakhs(this.settings.initialPurseLakhs, 'initialPurseLakhs');
    assertIntegerLakhs(this.settings.minBasePriceLakhs, 'minBasePriceLakhs');

    const isRandomDraw = this.settings.allocationMode === 'random_draw';
    this.franchises = FRANCHISES.map((config) => ({
      slotIndex: config.slotIndex,
      config,
      participantId: null,
      managerName: isRandomDraw
        ? 'Sealed Mystery Draw'
        : this.settings.enableBasicAiFill
          ? `AI • ${config.code}`
          : 'Open Seat',
      isAi: !isRandomDraw && this.settings.enableBasicAiFill,
      isConnected: false,
      purseRemainingLakhs: this.settings.initialPurseLakhs,
      totalSpentLakhs: 0,
      squadCount: 0,
      overseasCount: 0,
      rosterPlayerIds: [],
      purchasePricesByPlayerId: {},
    }));

    this.resetMysteryBoxes();

    this.isCustomPool = Boolean(params.players);
    const pool =
      params.players ??
      getPlayersForAuctionMode(
        this.settings.auctionMode,
        this.settings.selectedSets,
        params.basePriceOverrides
      );

    const poolCheck = assessAuctionPoolSufficiency(
      pool,
      10,
      this.settings.minSquadSize,
      this.settings.maxOverseas
    );
    this.settings.isOfficialRulePool = poolCheck.isOfficialRulePool;
    this.settings.ruleModeLabel = poolCheck.isOfficialRulePool
      ? 'official_2026'
      : 'relaxed_exhibition';

    for (const p of pool) {
      this.playerCatalogById.set(p.id, p);
    }

    this.lots = pool.map((player, idx) => ({
      id: `${this.roomId}-lot-${idx + 1}`,
      lotOrder: idx + 1,
      player,
      status: 'queued',
      basePriceLakhs: player.basePriceLakhs,
      currentBidLakhs: null,
      highestBidderSlot: null,
      winningSlotIndex: null,
      finalPriceLakhs: null,
      bidSequence: 0,
      endsAtMs: null,
      recentBids: [],
    }));
  }

  private resetMysteryBoxes(): void {
    const shuffled = unbiasedShuffleSlots();
    this.mysteryBoxes = shuffled.map((assignedSlot, boxIndex) => ({
      boxIndex,
      assignedSlot,
      isOpened: false,
      openedByParticipantId: null,
      openedByName: null,
      openedAtMs: null,
    }));
  }

  public addParticipant(params: {
    displayName: string;
    role: ParticipantRole;
    preferredSlot?: number;
    reconnectToken?: string;
  }): EngineResult<{ participantId: string; reconnectToken: string }> {
    const cleanName = params.displayName.trim();
    if (!cleanName) {
      return { ok: false, code: 'INVALID_NAME', message: 'Display name is required.' };
    }

    if (params.reconnectToken) {
      for (const existing of this.participants.values()) {
        if (existing.reconnectToken === params.reconnectToken) {
          existing.isConnected = true;
          existing.displayName = cleanName;
          if (existing.assignedSlot !== null) {
            const franchise = this.franchises[existing.assignedSlot];
            if (franchise) {
              franchise.isConnected = true;
              franchise.managerName = cleanName;
            }
          }
          return {
            ok: true,
            data: { participantId: existing.id, reconnectToken: existing.reconnectToken },
          };
        }
      }
    }

    if (params.role !== 'spectator' && this.phase !== 'LOBBY') {
      return {
        ok: false,
        code: 'DRAW_IN_PROGRESS',
        message: 'Room has already left the lobby. Join as a Spectator to watch.',
      };
    }

    let assignedSlot: number | null = null;
    if (params.role !== 'spectator') {
      const activePlayersCount = Array.from(this.participants.values()).filter(
        (p) => p.role !== 'spectator'
      ).length;
      if (activePlayersCount >= 10) {
        return {
          ok: false,
          code: 'ROOM_FULL',
          message: 'All 10 franchise seats are occupied. Join as a spectator instead.',
        };
      }

      if (this.settings.allocationMode === 'manual_select') {
        assignedSlot = this.findAvailableSlot(params.preferredSlot);
        if (assignedSlot === null) {
          return {
            ok: false,
            code: 'ROOM_FULL',
            message: 'All 10 franchise seats are occupied. Join as a spectator instead.',
          };
        }
      }
    }

    const participantId = crypto.randomUUID();
    const reconnectToken = crypto.randomUUID();

    if (params.role === 'host') {
      this.hostParticipantId = participantId;
    }

    const participant: InternalParticipant = {
      id: participantId,
      displayName: cleanName,
      role: params.role,
      assignedSlot,
      isConnected: true,
      isReady: params.role === 'host',
      reconnectToken,
    };
    this.participants.set(participantId, participant);
    this.watchlists.set(participantId, new Set());

    if (assignedSlot !== null) {
      const franchise = this.franchises[assignedSlot]!;
      franchise.participantId = participantId;
      franchise.managerName = cleanName;
      franchise.isAi = false;
      franchise.isConnected = true;
    }

    return { ok: true, data: { participantId, reconnectToken } };
  }

  public setParticipantReady(participantId: string, ready: boolean): EngineResult<void> {
    if (this.phase !== 'LOBBY') {
      return { ok: false, code: 'INVALID_PHASE', message: 'Readiness can only be toggled in lobby.' };
    }
    const participant = this.participants.get(participantId);
    if (!participant) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Unknown participant.' };
    }
    participant.isReady = ready;
    return { ok: true, data: undefined };
  }

  public beginFranchiseDraw(participantId: string, nowMs: number): EngineResult<RoomPhase> {
    if (participantId !== this.hostParticipantId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Only the room host can launch the ceremony.' };
    }
    if (this.phase !== 'LOBBY') {
      return { ok: false, code: 'INVALID_PHASE', message: 'Ceremony has already begun.' };
    }
    if (this.lots.length === 0) {
      return { ok: false, code: 'NO_LOTS', message: 'No players are queued in this room.' };
    }

    if (this.settings.allocationMode === 'random_draw') {
      this.resetMysteryBoxes();
      this.phase = 'FRANCHISE_DRAW';
      this.status = 'ceremony';
      this.ceremony = {
        phaseStartedAtMs: nowMs,
        phaseEndsAtMs: null,
        spotlightSlotIndex: null,
        lastRevealedBoxIndex: null,
        lastRevealAtMs: null,
        drawCompletedAtMs: null,
      };
      return { ok: true, data: this.phase };
    }

    this.enterOpeningCeremony(nowMs);
    return { ok: true, data: this.phase };
  }

  public selectMysteryBox(
    participantId: string,
    boxIndex: number,
    nowMs: number
  ): EngineResult<MysteryBoxPublicState> {
    if (this.phase !== 'FRANCHISE_DRAW') {
      return { ok: false, code: 'INVALID_PHASE', message: 'Mystery box draw is not currently active.' };
    }
    const participant = this.participants.get(participantId);
    if (!participant || participant.role === 'spectator') {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Spectators cannot open mystery boxes.' };
    }
    if (participant.assignedSlot !== null) {
      return { ok: false, code: 'ALREADY_ASSIGNED', message: 'You have already drawn your franchise.' };
    }
    if (!Number.isInteger(boxIndex) || boxIndex < 0 || boxIndex >= 10) {
      return { ok: false, code: 'INVALID_BOX', message: 'Box number must be between 1 and 10.' };
    }

    const box = this.mysteryBoxes[boxIndex]!;
    if (box.isOpened) {
      return { ok: false, code: 'BOX_ALREADY_OPENED', message: `Box #${boxIndex + 1} was already selected.` };
    }

    // Atomic box claim
    box.isOpened = true;
    box.openedByParticipantId = participant.id;
    box.openedByName = participant.displayName;
    box.openedAtMs = nowMs;

    const assignedSlot = box.assignedSlot;
    participant.assignedSlot = assignedSlot;
    participant.isReady = true;

    const franchise = this.franchises[assignedSlot]!;
    franchise.participantId = participant.id;
    franchise.managerName = participant.displayName;
    franchise.isAi = false;
    franchise.isConnected = participant.isConnected;
    franchise.purseRemainingLakhs = this.settings.initialPurseLakhs;

    if (!this.ceremony) {
      this.ceremony = {
        phaseStartedAtMs: nowMs,
        phaseEndsAtMs: null,
        spotlightSlotIndex: assignedSlot,
        lastRevealedBoxIndex: boxIndex,
        lastRevealAtMs: nowMs,
        drawCompletedAtMs: null,
      };
    } else {
      this.ceremony.spotlightSlotIndex = assignedSlot;
      this.ceremony.lastRevealedBoxIndex = boxIndex;
      this.ceremony.lastRevealAtMs = nowMs;
    }

    const remainingHumanDrawers = Array.from(this.participants.values()).filter(
      (p) => p.role !== 'spectator' && p.isConnected && p.assignedSlot === null
    );
    if (remainingHumanDrawers.length === 0) {
      this.ceremony.drawCompletedAtMs = nowMs;
      // Pause 3.5s on final box celebration before advancing to Owner Arrival
      this.ceremony.phaseEndsAtMs = nowMs + 3500;
    }

    return { ok: true, data: this.toPublicMysteryBox(box) };
  }

  private finalizeRemainingFranchisesWithAi(nowMs: number): void {
    // Assign any disconnected/un-drawn player slots cleanly from unopened boxes first
    const unopenedBoxes = this.mysteryBoxes.filter((b) => !b.isOpened);
    for (const p of this.participants.values()) {
      if (p.role !== 'spectator' && p.assignedSlot === null && unopenedBoxes.length > 0) {
        const box = unopenedBoxes.shift()!;
        box.isOpened = true;
        box.openedByParticipantId = p.id;
        box.openedByName = p.displayName;
        box.openedAtMs = nowMs;
        p.assignedSlot = box.assignedSlot;
        const franchise = this.franchises[box.assignedSlot]!;
        franchise.participantId = p.id;
        franchise.managerName = p.displayName;
        franchise.isAi = false;
        franchise.isConnected = p.isConnected;
      }
    }

    // Remaining unclaimed franchises become AI-controlled teams (or Open Seats if AI disabled)
    for (const f of this.franchises) {
      if (f.participantId === null) {
        f.isAi = this.settings.enableBasicAiFill;
        f.managerName = this.settings.enableBasicAiFill ? `AI • ${f.config.code}` : 'Open Seat';
        f.isConnected = false;
      }
    }

    for (const box of unopenedBoxes) {
      const franchise = this.franchises[box.assignedSlot]!;
      box.isOpened = true;
      box.openedByName = franchise.managerName;
      box.openedAtMs = nowMs;
    }
  }

  private enterTeamIntroduction(nowMs: number): void {
    this.finalizeRemainingFranchisesWithAi(nowMs);
    this.phase = 'TEAM_INTRODUCTION';
    this.status = 'ceremony';
    this.ceremony = {
      phaseStartedAtMs: nowMs,
      phaseEndsAtMs: nowMs + 4200,
      spotlightSlotIndex: null,
      lastRevealedBoxIndex: this.ceremony?.lastRevealedBoxIndex ?? null,
      lastRevealAtMs: this.ceremony?.lastRevealAtMs ?? null,
      drawCompletedAtMs: this.ceremony?.drawCompletedAtMs ?? nowMs,
    };
  }

  private enterOpeningCeremony(nowMs: number): void {
    if (this.settings.allocationMode === 'random_draw') {
      this.finalizeRemainingFranchisesWithAi(nowMs);
    }
    this.phase = 'OPENING_CEREMONY';
    this.status = 'ceremony';
    this.ceremony = {
      phaseStartedAtMs: nowMs,
      phaseEndsAtMs: nowMs + 6800,
      spotlightSlotIndex: 0,
      lastRevealedBoxIndex: this.ceremony?.lastRevealedBoxIndex ?? null,
      lastRevealAtMs: this.ceremony?.lastRevealAtMs ?? null,
      drawCompletedAtMs: this.ceremony?.drawCompletedAtMs ?? nowMs,
    };
  }

  public advancePhase(participantId: string, nowMs: number): EngineResult<RoomPhase> {
    if (participantId !== this.hostParticipantId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Only the host can advance ceremony phases.' };
    }
    if (this.phase === 'LOBBY') {
      return this.beginFranchiseDraw(participantId, nowMs);
    }
    if (this.phase === 'FRANCHISE_DRAW') {
      this.enterTeamIntroduction(nowMs);
      return { ok: true, data: this.phase };
    }
    if (this.phase === 'TEAM_INTRODUCTION') {
      this.enterOpeningCeremony(nowMs);
      return { ok: true, data: this.phase };
    }
    if (this.phase === 'OPENING_CEREMONY') {
      const started = this.enterAuctionActive(nowMs);
      if (!started.ok) return started;
      return { ok: true, data: this.phase };
    }
    return { ok: false, code: 'INVALID_PHASE', message: 'No ceremony phase to advance.' };
  }

  public skipCeremony(participantId: string, nowMs: number): EngineResult<AuctionLotState> {
    if (participantId !== this.hostParticipantId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Only the host can skip the ceremony.' };
    }
    if (
      this.phase !== 'FRANCHISE_DRAW' &&
      this.phase !== 'TEAM_INTRODUCTION' &&
      this.phase !== 'OPENING_CEREMONY'
    ) {
      return { ok: false, code: 'INVALID_PHASE', message: 'Not in a skippable ceremony phase.' };
    }
    if (this.settings.allocationMode === 'random_draw') {
      this.finalizeRemainingFranchisesWithAi(nowMs);
    }
    return this.enterAuctionActive(nowMs);
  }

  public advanceCeremonyIfReady(nowMs: number): { phaseChanged: boolean; changed: boolean } {
    if (!this.ceremony) return { phaseChanged: false, changed: false };

    if (this.phase === 'OPENING_CEREMONY') {
      const elapsed = nowMs - this.ceremony.phaseStartedAtMs;
      const newSpotlight = Math.min(9, Math.floor(elapsed / 550));
      let changed = false;
      if (newSpotlight !== this.ceremony.spotlightSlotIndex) {
        this.ceremony.spotlightSlotIndex = newSpotlight;
        changed = true;
      }
      if (this.ceremony.phaseEndsAtMs !== null && nowMs >= this.ceremony.phaseEndsAtMs) {
        const res = this.enterAuctionActive(nowMs);
        return { phaseChanged: res.ok, changed: res.ok || changed };
      }
      return { phaseChanged: false, changed };
    }

    if (this.ceremony.phaseEndsAtMs !== null && nowMs >= this.ceremony.phaseEndsAtMs) {
      if (this.phase === 'FRANCHISE_DRAW') {
        this.enterTeamIntroduction(nowMs);
        return { phaseChanged: true, changed: true };
      }
      if (this.phase === 'TEAM_INTRODUCTION') {
        this.enterOpeningCeremony(nowMs);
        return { phaseChanged: true, changed: true };
      }
    }
    return { phaseChanged: false, changed: false };
  }

  private enterAuctionActive(nowMs: number): EngineResult<AuctionLotState> {
    this.phase = 'AUCTION_ACTIVE';
    this.status = 'bidding';
    this.ceremony = null;
    return this.activateNextLot(nowMs);
  }

  private toPublicMysteryBox(box: InternalMysteryBox): MysteryBoxPublicState {
    if (!box.isOpened) {
      return {
        boxIndex: box.boxIndex,
        isOpened: false,
        openedByParticipantId: null,
        openedByName: null,
        openedAtMs: null,
        revealedSlotIndex: null,
        revealedFranchiseCode: null,
        revealedFranchiseName: null,
      };
    }
    const franchise = this.franchises[box.assignedSlot]!;
    return {
      boxIndex: box.boxIndex,
      isOpened: true,
      openedByParticipantId: box.openedByParticipantId,
      openedByName: box.openedByName,
      openedAtMs: box.openedAtMs,
      revealedSlotIndex: box.assignedSlot,
      revealedFranchiseCode: franchise.config.code,
      revealedFranchiseName: franchise.config.name,
    };
  }

  public toggleWatchlist(participantId: string, playerId: string): EngineResult<boolean> {
    if (!this.participants.has(participantId)) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Unknown participant.' };
    }
    let set = this.watchlists.get(participantId);
    if (!set) {
      set = new Set();
      this.watchlists.set(participantId, set);
    }
    if (set.has(playerId)) {
      set.delete(playerId);
      return { ok: true, data: false };
    }
    set.add(playerId);
    return { ok: true, data: true };
  }

  public markDisconnected(participantId: string): void {
    const participant = this.participants.get(participantId);
    if (!participant) return;
    participant.isConnected = false;
    if (participant.assignedSlot !== null) {
      const franchise = this.franchises[participant.assignedSlot];
      if (franchise) {
        franchise.isConnected = false;
      }
    }
  }

  public startAuction(participantId: string, nowMs: number): EngineResult<AuctionLotState> {
    if (participantId !== this.hostParticipantId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Only the room host can start the auction.' };
    }
    if (this.phase === 'AUCTION_ACTIVE' || this.phase === 'AUCTION_COMPLETED') {
      return { ok: false, code: 'INVALID_STATE', message: 'Auction has already started.' };
    }
    if (this.lots.length === 0) {
      return { ok: false, code: 'NO_LOTS', message: 'No players are queued in this room.' };
    }
    if (this.settings.allocationMode === 'random_draw') {
      this.finalizeRemainingFranchisesWithAi(nowMs);
    }
    this.phase = 'AUCTION_ACTIVE';
    this.status = 'bidding';
    this.ceremony = null;
    return this.activateNextLot(nowMs);
  }

  public advanceToNextLot(participantId: string, nowMs: number): EngineResult<AuctionLotState | null> {
    if (participantId !== this.hostParticipantId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Only the room host can advance lots.' };
    }
    if (this.phase !== 'AUCTION_ACTIVE' || this.status !== 'bidding') {
      return { ok: false, code: 'INVALID_STATE', message: 'Auction is not active.' };
    }
    const active = this.getActiveLot();
    if (active && active.status === 'active') {
      return { ok: false, code: 'LOT_STILL_ACTIVE', message: 'Current lot is still open for bidding.' };
    }
    return this.activateNextLot(nowMs);
  }

  public advanceAutomaticallyIfReady(nowMs: number): {
    nextLot: AuctionLotState | null;
    phaseChanged: boolean;
    championDeclared: FinalResultsSummary | null;
  } {
    if (this.phase === 'AUCTION_COMPLETED' && this.auctionCompletedAtMs !== null) {
      if (nowMs - this.auctionCompletedAtMs >= 2800) {
        this.enterSquadFinalization(nowMs);
        return { nextLot: null, phaseChanged: true, championDeclared: null };
      }
      return { nextLot: null, phaseChanged: false, championDeclared: null };
    }

    if (this.phase === 'SQUAD_FINALIZATION' && this.finalizationEndsAtMs !== null) {
      if (nowMs >= this.finalizationEndsAtMs) {
        const results = this.finalizeAllLineupsAndDeclareResults(nowMs);
        return { nextLot: null, phaseChanged: true, championDeclared: results };
      }
      return { nextLot: null, phaseChanged: false, championDeclared: null };
    }

    if (this.phase !== 'AUCTION_ACTIVE' || this.status !== 'bidding') {
      return { nextLot: null, phaseChanged: false, championDeclared: null };
    }
    const active = this.getActiveLot();
    if (active && active.status === 'active') {
      return { nextLot: null, phaseChanged: false, championDeclared: null };
    }
    if (this.lastOutcome && nowMs - this.lastOutcome.resolvedAtMs < 3500) {
      return { nextLot: null, phaseChanged: false, championDeclared: null };
    }

    if (!this.hasAnyLegalBidPossibleOnRemainingLots()) {
      this.transitionToAuctionCompleted(nowMs, false);
      return { nextLot: null, phaseChanged: true, championDeclared: null };
    }

    const res = this.activateNextLot(nowMs);
    if (!res.ok && res.code === 'AUCTION_COMPLETED') {
      return { nextLot: null, phaseChanged: true, championDeclared: null };
    }
    return {
      nextLot: res.ok ? res.data : null,
      phaseChanged: false,
      championDeclared: null,
    };
  }

  private transitionToAuctionCompleted(nowMs: number, endedEarly: boolean): void {
    this.status = 'completed';
    this.phase = 'AUCTION_COMPLETED';
    this.activeLotIndex = -1;
    this.endedEarlyByHost = this.endedEarlyByHost || endedEarly;
    this.squadCompletionRoundActive = false;
    this.auctionCompletedAtMs = nowMs;
  }

  private activateNextLot(nowMs: number): EngineResult<AuctionLotState> {
    if (this.terminationRequested) {
      this.transitionToAuctionCompleted(nowMs, this.endedEarlyByHost);
      return { ok: false, code: 'AUCTION_COMPLETED', message: 'Auction terminated by host.' };
    }
    if (this.franchises.every((f) => f.squadCount >= this.settings.maxSquadSize)) {
      this.transitionToAuctionCompleted(nowMs, false);
      return { ok: false, code: 'AUCTION_COMPLETED', message: 'All franchises have full 25-player squads.' };
    }

    const nextIdx = this.lots.findIndex((l) => l.status === 'queued');
    if (nextIdx === -1) {
      this.transitionToAuctionCompleted(nowMs, false);
      return { ok: false, code: 'AUCTION_COMPLETED', message: 'All lots have been completed.' };
    }

    this.activeLotIndex = nextIdx;
    const lot = this.lots[nextIdx]!;
    lot.status = 'active';
    lot.endsAtMs = nowMs + this.settings.bidTimerMs;
    this.nextAiCheckAtMs = nowMs + 1400;

    return { ok: true, data: lot };
  }

  public togglePause(participantId: string, nowMs: number): EngineResult<RoomStatus> {
    if (participantId !== this.hostParticipantId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Only the room host can pause or resume.' };
    }
    const active = this.getActiveLot();
    if (this.status === 'bidding') {
      this.status = 'paused';
      if (active && active.status === 'active' && active.endsAtMs !== null) {
        this.pausedRemainingMs = Math.max(1000, active.endsAtMs - nowMs);
        active.endsAtMs = null;
      }
      return { ok: true, data: this.status };
    }
    if (this.status === 'paused') {
      this.status = 'bidding';
      if (active && active.status === 'active') {
        active.endsAtMs = nowMs + (this.pausedRemainingMs ?? this.settings.bidTimerMs);
        this.pausedRemainingMs = null;
      }
      return { ok: true, data: this.status };
    }
    return { ok: false, code: 'INVALID_STATE', message: 'Cannot pause in current room status.' };
  }

  public placeHumanBid(
    participantId: string,
    lotId: string,
    expectedAmountLakhs: number,
    nowMs: number
  ): EngineResult<{ bid: BidEventRecord; endsAtMs: number }> {
    const participant = this.participants.get(participantId);
    if (!participant || participant.assignedSlot === null || participant.role === 'spectator') {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Spectators or unassigned users cannot bid.' };
    }
    return this.executeBid(participant.assignedSlot, lotId, expectedAmountLakhs, false, nowMs);
  }

  /**
   * Intelligent AI bidding engine evaluating player rating, role needs, purse pacing,
   * overseas limits, and deterministic per-team valuation variance.
   */
  public evaluatePrototypeAiBid(nowMs: number): { bid: BidEventRecord; endsAtMs: number } | null {
    if (!this.settings.enableBasicAiFill || this.status !== 'bidding') return null;
    if (nowMs < this.nextAiCheckAtMs) return null;

    const lot = this.getActiveLot();
    if (!lot || lot.status !== 'active' || lot.endsAtMs === null) return null;
    if (nowMs >= lot.endsAtMs) return null;

    // Staggered realistic reaction cadence
    const jitter = 1300 + ((lot.bidSequence * 379 + lot.lotOrder * 197) % 1100);
    this.nextAiCheckAtMs = nowMs + jitter;

    const nextBid = getNextBidAmountLakhs(lot.currentBidLakhs, lot.basePriceLakhs);

    const eligibleWithValuation = this.franchises
      .filter((f) => f.isAi && f.slotIndex !== lot.highestBidderSlot)
      .filter((f) => this.validateSlotEligibility(f, lot.player, nextBid).ok)
      .map((f) => ({
        franchise: f,
        maxWillingLakhs: this.computeAiValuationLakhs(f, lot.player, lot.lotOrder),
      }))
      .filter((entry) => nextBid <= entry.maxWillingLakhs)
      .sort((a, b) => b.maxWillingLakhs - a.maxWillingLakhs);

    if (eligibleWithValuation.length === 0) return null;

    // Pick among top willing AI bidders deterministically so two AI rivals battle naturally
    const pickIdx = (lot.bidSequence + lot.lotOrder) % Math.min(2, eligibleWithValuation.length);
    const picked = eligibleWithValuation[pickIdx]!.franchise;
    const result = this.executeBid(picked.slotIndex, lot.id, nextBid, true, nowMs);
    return result.ok ? result.data : null;
  }

  public computeAiValuationLakhs(
    franchise: FranchiseState,
    player: PlayerProfile,
    lotOrder: number
  ): number {
    const rating =
      this.settings.auctionMode === 'prime_legends'
        ? player.rating.primeRating
        : player.rating.overallRating;

    // Base market valuation curve from rating (in Lakhs INR)
    let baseVal = player.basePriceLakhs;
    if (rating >= 88) baseVal = 1450;
    else if (rating >= 84) baseVal = 1050;
    else if (rating >= 80) baseVal = 720;
    else if (rating >= 75) baseVal = 440;
    else if (rating >= 70) baseVal = 240;
    else if (rating >= 64) baseVal = 130;
    else if (rating >= 56) baseVal = 75;
    else baseVal = player.basePriceLakhs + 20;

    // Role need adjustment
    const roleCounts: Record<PlayerRole, number> = { BAT: 0, WK: 0, AR: 0, BOWL: 0 };
    for (const pid of franchise.rosterPlayerIds) {
      const rp = this.playerCatalogById.get(pid);
      if (rp) roleCounts[rp.role]++;
    }

    const targets: Record<PlayerRole, number> = { BAT: 7, WK: 2, AR: 4, BOWL: 6 };
    const currentInRole = roleCounts[player.role];
    let needMult = 1.0;
    if (player.role === 'WK' && currentInRole === 0) {
      needMult = 1.3;
    } else if (currentInRole < targets[player.role]) {
      needMult = 1.12;
    } else if (currentInRole >= targets[player.role] + 1) {
      needMult = 0.55;
    }

    // Confidence dampener for low-sample players
    const confMult =
      player.rating.confidence === 'high'
        ? 1.0
        : player.rating.confidence === 'medium'
          ? 0.9
          : 0.72;

    // Per-franchise deterministic scouting preference variance (0.82 .. 1.22)
    const hash = ((franchise.slotIndex + 3) * 73 + lotOrder * 41) % 41;
    const scoutMult = 0.82 + hash / 100;

    const baselineAllowed = calculateMaxAllowedBidLakhs(
      franchise.purseRemainingLakhs,
      franchise.squadCount,
      this.settings.minSquadSize,
      this.settings.minBasePriceLakhs
    );
    const maxLegal = Math.min(
      baselineAllowed,
      Math.max(0, franchise.purseRemainingLakhs - this.getEffectiveReserveRequiredLakhs(franchise, true))
    );

    // Purse pacing: don't spend > 42% of remaining purse on marquee or > 26% on standard players
    const maxShare = rating >= 84 ? 0.42 : 0.26;
    const pursePacedCap = Math.max(
      player.basePriceLakhs,
      Math.floor(maxLegal * maxShare)
    );

    const computed = Math.round(baseVal * needMult * confMult * scoutMult);
    return Math.min(maxLegal, pursePacedCap, Math.max(player.basePriceLakhs, computed));
  }

  private executeBid(
    slotIndex: number,
    lotId: string,
    expectedAmountLakhs: number,
    isAiBid: boolean,
    nowMs: number
  ): EngineResult<{ bid: BidEventRecord; endsAtMs: number }> {
    if (this.terminationRequested) {
      return { ok: false, code: 'AUCTION_TERMINATING', message: 'Host is closing the auction.' };
    }
    if (this.status !== 'bidding') {
      return { ok: false, code: 'AUCTION_NOT_ACTIVE', message: 'Bidding is currently paused or closed.' };
    }

    const lot = this.getActiveLot();
    if (!lot || lot.id !== lotId || lot.status !== 'active') {
      return { ok: false, code: 'LOT_NOT_ACTIVE', message: 'This lot is no longer open for bidding.' };
    }

    if (lot.endsAtMs !== null && nowMs >= lot.endsAtMs) {
      return { ok: false, code: 'BID_DEADLINE_PASSED', message: 'Bidding clock has already expired.' };
    }

    const franchise = this.franchises[slotIndex];
    if (!franchise) {
      return { ok: false, code: 'INVALID_SLOT', message: 'Invalid franchise slot.' };
    }

    if (lot.highestBidderSlot === slotIndex) {
      return { ok: false, code: 'ALREADY_HIGHEST', message: 'Your franchise already holds the highest bid.' };
    }

    if (franchise.rosterPlayerIds.includes(lot.player.id)) {
      return { ok: false, code: 'DUPLICATE_PLAYER', message: 'Player is already in your franchise squad.' };
    }

    const requiredAmount = getNextBidAmountLakhs(lot.currentBidLakhs, lot.basePriceLakhs);
    if (!Number.isInteger(expectedAmountLakhs) || expectedAmountLakhs !== requiredAmount) {
      return {
        ok: false,
        code: 'STALE_BID_AMOUNT',
        message: `Expected bid of ${requiredAmount}L, received ${expectedAmountLakhs}L.`,
      };
    }

    const eligibility = this.validateSlotEligibility(franchise, lot.player, requiredAmount);
    if (!eligibility.ok) {
      return eligibility;
    }

    lot.bidSequence += 1;
    lot.currentBidLakhs = requiredAmount;
    lot.highestBidderSlot = slotIndex;
    const extendedEndsAtMs = Math.max(lot.endsAtMs ?? nowMs, nowMs + this.settings.bidExtensionMs);
    lot.endsAtMs = extendedEndsAtMs;

    const bidRecord: BidEventRecord = {
      id: `${lot.id}-b-${lot.bidSequence}`,
      lotId: lot.id,
      slotIndex,
      franchiseCode: franchise.config.code,
      amountLakhs: requiredAmount,
      sequenceNum: lot.bidSequence,
      isAiBid,
      serverTimestampMs: nowMs,
    };
    lot.recentBids = [bidRecord, ...lot.recentBids].slice(0, 12);

    return { ok: true, data: { bid: bidRecord, endsAtMs: extendedEndsAtMs } };
  }

  private concludeLot(lot: AuctionLotState, nowMs: number): LastHammerOutcome {
    lot.endsAtMs = null;

    let outcome: LastHammerOutcome;
    if (lot.highestBidderSlot !== null && lot.currentBidLakhs !== null) {
      const winner = this.franchises[lot.highestBidderSlot]!;
      assertIntegerLakhs(lot.currentBidLakhs, 'finalPriceLakhs');

      if (winner.purseRemainingLakhs < lot.currentBidLakhs) {
        throw new Error('Invariant violation: winning bid exceeds remaining purse.');
      }
      if (winner.rosterPlayerIds.includes(lot.player.id)) {
        throw new Error('Invariant violation: duplicate player assignment.');
      }

      winner.purseRemainingLakhs -= lot.currentBidLakhs;
      winner.totalSpentLakhs += lot.currentBidLakhs;
      winner.squadCount += 1;
      if (lot.player.isOverseas || lot.player.nationality === 'Unknown') {
        winner.overseasCount += 1;
      }
      winner.rosterPlayerIds.push(lot.player.id);
      winner.purchasePricesByPlayerId[lot.player.id] = lot.currentBidLakhs;

      lot.status = 'sold';
      lot.winningSlotIndex = winner.slotIndex;
      lot.finalPriceLakhs = lot.currentBidLakhs;

      outcome = {
        lotId: lot.id,
        playerName: lot.player.fullName,
        status: 'sold',
        winningSlotIndex: winner.slotIndex,
        winningFranchiseCode: winner.config.code,
        winningFranchiseName: winner.config.name,
        finalPriceLakhs: lot.currentBidLakhs,
        resolvedAtMs: nowMs,
      };
    } else {
      lot.status = 'unsold';
      lot.winningSlotIndex = null;
      lot.finalPriceLakhs = null;

      outcome = {
        lotId: lot.id,
        playerName: lot.player.fullName,
        status: 'unsold',
        winningSlotIndex: null,
        winningFranchiseCode: null,
        winningFranchiseName: null,
        finalPriceLakhs: null,
        resolvedAtMs: nowMs,
      };
    }

    this.lastOutcome = outcome;
    this.history.unshift(outcome);
    return outcome;
  }

  private hasAnyLegalBidPossibleOnRemainingLots(): boolean {
    const queuedLots = this.lots.filter((l) => l.status === 'queued');
    if (queuedLots.length === 0) return false;
    const activeBidders = this.franchises.filter((f) => f.participantId !== null || f.isAi);
    const biddersToCheck = activeBidders.length > 0 ? activeBidders : this.franchises;
    for (const f of biddersToCheck) {
      if (f.squadCount >= this.settings.maxSquadSize) continue;
      for (const lot of queuedLots) {
        if (f.rosterPlayerIds.includes(lot.player.id)) continue;
        if (this.validateSlotEligibility(f, lot.player, lot.basePriceLakhs).ok) {
          return true;
        }
      }
    }
    return false;
  }

  public resolveLotIfExpired(nowMs: number): LastHammerOutcome | null {
    if (this.status !== 'bidding') return null;
    const lot = this.getActiveLot();
    if (!lot || lot.status !== 'active' || lot.endsAtMs === null) return null;
    if (nowMs < lot.endsAtMs) return null;

    const outcome = this.concludeLot(lot, nowMs);

    const allFull = this.franchises.every((f) => f.squadCount >= this.settings.maxSquadSize);
    const hasMoreQueued = this.lots.some((l) => l.status === 'queued');
    const exhaustedByRules = !this.isCustomPool && !this.hasAnyLegalBidPossibleOnRemainingLots();
    const completionTargetDone =
      this.squadCompletionRoundActive &&
      this.franchises
        .filter((f) => f.participantId !== null || f.isAi)
        .every((f) => f.squadCount >= this.settings.minSquadSize);

    if (allFull || !hasMoreQueued || exhaustedByRules || completionTargetDone) {
      if (completionTargetDone || exhaustedByRules || allFull) {
        this.lots = this.lots.filter((l) => l.status === 'sold' || l.status === 'unsold');
      }
      this.transitionToAuctionCompleted(nowMs, this.endedEarlyByHost);
    }

    return outcome;
  }

  /**
   * Authoritative, idempotent early auction termination for Host.
   * - 'end_now': prevents further bids, safely resolves any open active lot at its current highest bid,
   *   cancels queued lots, preserves all purchases, and transitions to AUCTION_COMPLETED.
   * - 'squad_completion_round': trims remaining pool to affordable reserve players so incomplete squads
   *   (< 18 players) have a targeted completion round before closing.
   */
  public endAuctionEarly(
    participantId: string,
    mode: EarlyEndAuctionMode,
    nowMs: number
  ): EngineResult<{ phase: RoomPhase; closedOutcome: LastHammerOutcome | null }> {
    if (participantId !== this.hostParticipantId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Only the room host can end the auction.' };
    }

    if (
      this.phase === 'AUCTION_COMPLETED' ||
      this.phase === 'SQUAD_FINALIZATION' ||
      this.phase === 'FINAL_RESULTS'
    ) {
      // Idempotent guard against duplicate end-auction requests
      return { ok: true, data: { phase: this.phase, closedOutcome: null } };
    }

    if (this.phase !== 'AUCTION_ACTIVE') {
      return { ok: false, code: 'INVALID_PHASE', message: 'Auction has not started yet.' };
    }

    if (mode === 'squad_completion_round') {
      const incompleteTeams = this.franchises.filter(
        (f) => (f.participantId !== null || f.isAi) && f.squadCount < this.settings.minSquadSize
      );
      if (incompleteTeams.length > 0 && this.lots.some((l) => l.status === 'queued')) {
        this.squadCompletionRoundActive = true;
        this.endedEarlyByHost = true;
        const neededSlots = incompleteTeams.reduce(
          (sum, f) => sum + Math.max(0, this.settings.minSquadSize - f.squadCount),
          0
        );
        const keepCount = Math.max(10, Math.min(neededSlots + 8, 45));
        const resolved = this.lots.filter((l) => l.status !== 'queued');
        const active = this.lots.filter((l) => l.status === 'active');
        const queued = this.lots
          .filter((l) => l.status === 'queued')
          .sort((a, b) => a.basePriceLakhs - b.basePriceLakhs || b.player.rating.overallRating - a.player.rating.overallRating)
          .slice(0, keepCount);
        const completedOnly = resolved.filter((l) => l.status !== 'active');
        this.lots = [...completedOnly, ...active, ...queued];
        if (!active.length) {
          this.activateNextLot(nowMs);
        }
        return { ok: true, data: { phase: this.phase, closedOutcome: null } };
      }
    }

    // Immediate safe termination
    this.terminationRequested = true;
    this.endedEarlyByHost = true;

    let closedOutcome: LastHammerOutcome | null = null;
    const active = this.getActiveLot();
    if (active && active.status === 'active') {
      closedOutcome = this.concludeLot(active, nowMs);
    }

    this.lots = this.lots.filter((l) => l.status === 'sold' || l.status === 'unsold');
    this.transitionToAuctionCompleted(nowMs, true);
    return { ok: true, data: { phase: this.phase, closedOutcome } };
  }

  public proceedToSquadFinalization(participantId: string, nowMs: number): EngineResult<RoomPhase> {
    if (participantId !== this.hostParticipantId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Only the host can advance to squad finalization.' };
    }
    if (this.phase === 'SQUAD_FINALIZATION' || this.phase === 'FINAL_RESULTS') {
      return { ok: true, data: this.phase };
    }
    if (this.phase !== 'AUCTION_COMPLETED') {
      return { ok: false, code: 'INVALID_PHASE', message: 'Auction must complete first.' };
    }
    this.enterSquadFinalization(nowMs);
    return { ok: true, data: this.phase };
  }

  public enterSquadFinalization(nowMs: number): void {
    if (this.phase === 'SQUAD_FINALIZATION' || this.phase === 'FINAL_RESULTS') return;
    this.phase = 'SQUAD_FINALIZATION';
    this.status = 'ceremony';
    this.finalizationEndsAtMs = nowMs + this.settings.finalizationTimerMs;

    const nextLineups: Record<number, FinalizedLineupState> = {};
    for (const f of this.franchises) {
      const roster = f.rosterPlayerIds
        .map((pid) => this.playerCatalogById.get(pid))
        .filter((p): p is PlayerProfile => Boolean(p));
      const optimal = selectOptimalPlayingXi(roster, this.settings.auctionMode);
      const validation = validateFinalLineup(
        f,
        (pid) => this.playerCatalogById.get(pid),
        optimal,
        this.settings
      );

      if (f.isAi || f.participantId === null) {
        nextLineups[f.slotIndex] = {
          ...optimal,
          slotIndex: f.slotIndex,
          isLocked: true,
          lockedAtMs: nowMs,
          autoSelected: true,
          autoSelectedReason: 'ai_optimal',
          validation,
        };
      } else {
        nextLineups[f.slotIndex] = {
          ...optimal,
          slotIndex: f.slotIndex,
          isLocked: false,
          lockedAtMs: null,
          autoSelected: false,
          autoSelectedReason: null,
          validation,
        };
      }
    }
    this.lineups = nextLineups;
  }

  public updateLineupDraft(
    participantId: string,
    slotIndex: number,
    input: LineupSelectionInput
  ): EngineResult<FinalizedLineupState> {
    if (this.phase !== 'SQUAD_FINALIZATION') {
      return { ok: false, code: 'INVALID_PHASE', message: 'Playing XI can only be edited during Squad Finalization.' };
    }
    const franchise = this.franchises[slotIndex];
    if (!franchise || franchise.participantId !== participantId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You do not control this franchise.' };
    }
    const existing = this.lineups[slotIndex];
    if (existing?.isLocked) {
      return { ok: false, code: 'LINEUP_LOCKED', message: 'Your Playing XI is already locked.' };
    }

    const validation = validateFinalLineup(
      franchise,
      (pid) => this.playerCatalogById.get(pid),
      input,
      this.settings
    );
    const updated: FinalizedLineupState = {
      ...input,
      slotIndex,
      isLocked: false,
      lockedAtMs: null,
      autoSelected: false,
      autoSelectedReason: null,
      validation,
    };
    this.lineups[slotIndex] = updated;
    return { ok: true, data: updated };
  }

  public lockFinalLineup(
    participantId: string,
    slotIndex: number,
    input: LineupSelectionInput,
    nowMs: number
  ): EngineResult<{ lineup: FinalizedLineupState; resultsDeclared: FinalResultsSummary | null }> {
    if (this.phase === 'FINAL_RESULTS') {
      return {
        ok: false,
        code: 'RESULTS_DECLARED',
        message: 'Final results have already been declared; lineups cannot be modified.',
      };
    }
    if (this.phase !== 'SQUAD_FINALIZATION') {
      return { ok: false, code: 'INVALID_PHASE', message: 'Squad finalization is not currently active.' };
    }
    const franchise = this.franchises[slotIndex];
    if (!franchise || franchise.participantId !== participantId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You do not control this franchise.' };
    }
    if (this.lineups[slotIndex]?.isLocked) {
      return { ok: false, code: 'LINEUP_LOCKED', message: 'Playing XI is already locked.' };
    }

    const validation = validateFinalLineup(
      franchise,
      (pid) => this.playerCatalogById.get(pid),
      input,
      this.settings
    );

    // If team bought >= 11 players, enforce full Playing XI structural validity before locking
    if (franchise.squadCount >= 11 && !validation.isValid) {
      return {
        ok: false,
        code: 'INVALID_LINEUP',
        message: validation.errors[0] ?? 'Lineup violates Playing XI rules.',
      };
    }

    // Even when squad < 11, forbid duplicate/unowned players or >4 overseas
    if (
      franchise.squadCount < 11 &&
      validation.errors.some(
        (e) =>
          e.includes('not owned') ||
          e.includes('Duplicate') ||
          e.includes('overseas') ||
          e.includes('Overseas Impact')
      )
    ) {
      return {
        ok: false,
        code: 'INVALID_LINEUP',
        message: validation.errors[0] ?? 'Lineup violates ownership or overseas rules.',
      };
    }

    const locked: FinalizedLineupState = {
      ...input,
      slotIndex,
      isLocked: true,
      lockedAtMs: nowMs,
      autoSelected: false,
      autoSelectedReason: 'manual',
      validation,
    };
    this.lineups[slotIndex] = locked;

    const allLocked = Object.values(this.lineups).length === 10 && Object.values(this.lineups).every((l) => l.isLocked);
    let resultsDeclared: FinalResultsSummary | null = null;
    if (allLocked) {
      resultsDeclared = this.finalizeAllLineupsAndDeclareResults(nowMs);
    }

    return { ok: true, data: { lineup: locked, resultsDeclared } };
  }

  public forceFinalizeAllLineups(participantId: string, nowMs: number): EngineResult<FinalResultsSummary> {
    if (participantId !== this.hostParticipantId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'Only the host can finalize all squads.' };
    }
    if (this.phase === 'FINAL_RESULTS' && this.finalResults) {
      return { ok: true, data: this.finalResults };
    }
    if (this.phase !== 'SQUAD_FINALIZATION' && this.phase !== 'AUCTION_COMPLETED') {
      return { ok: false, code: 'INVALID_PHASE', message: 'Cannot finalize squads from current phase.' };
    }
    if (this.phase === 'AUCTION_COMPLETED') {
      this.enterSquadFinalization(nowMs);
    }
    const results = this.finalizeAllLineupsAndDeclareResults(nowMs);
    return { ok: true, data: results };
  }

  public finalizeAllLineupsAndDeclareResults(nowMs: number): FinalResultsSummary {
    if (this.phase === 'FINAL_RESULTS' && this.finalResults) {
      return this.finalResults;
    }
    for (const f of this.franchises) {
      const existing = this.lineups[f.slotIndex];
      if (existing && existing.isLocked) continue;

      const roster = f.rosterPlayerIds
        .map((pid) => this.playerCatalogById.get(pid))
        .filter((p): p is PlayerProfile => Boolean(p));

      // Use user's valid draft if valid; otherwise fall back safely to auto Best XI
      const useExistingDraft = existing && existing.validation.isValid;
      const input: LineupSelectionInput = useExistingDraft
        ? {
            startingXiIds: existing.startingXiIds,
            substituteIds: existing.substituteIds,
            impactPlayerId: existing.impactPlayerId,
            captainId: existing.captainId,
            wicketkeeperId: existing.wicketkeeperId,
          }
        : selectOptimalPlayingXi(roster, this.settings.auctionMode);

      const validation = validateFinalLineup(
        f,
        (pid) => this.playerCatalogById.get(pid),
        input,
        this.settings
      );

      this.lineups[f.slotIndex] = {
        ...input,
        slotIndex: f.slotIndex,
        isLocked: true,
        lockedAtMs: nowMs,
        autoSelected: true,
        autoSelectedReason: f.isAi ? 'ai_optimal' : 'timeout_autofill',
        validation,
      };
    }

    this.finalResults = evaluateAllFranchises({
      franchises: this.franchises,
      lineups: this.lineups,
      resolvePlayer: (pid) => this.playerCatalogById.get(pid),
      settings: this.settings,
      endedEarlyByHost: this.endedEarlyByHost,
      declaredAtMs: nowMs,
    });
    this.phase = 'FINAL_RESULTS';
    this.status = 'completed';
    this.finalizationEndsAtMs = null;
    return this.finalResults;
  }

  private getEffectiveReserveRequiredLakhs(
    franchise: FranchiseState,
    afterPurchase = true
  ): number {
    const slotsAfter = Math.max(
      0,
      this.settings.minSquadSize - franchise.squadCount - (afterPurchase ? 1 : 0)
    );
    if (slotsAfter === 0) return 0;

    const floorReserve = slotsAfter * this.settings.minBasePriceLakhs;
    if (this.isCustomPool) {
      return floorReserve;
    }

    const overseasSlotsLeft = Math.max(
      0,
      this.settings.maxOverseas - franchise.overseasCount
    );
    const queued = this.lots.filter(
      (l) => l.status === 'queued' && !franchise.rosterPlayerIds.includes(l.player.id)
    );
    const domesticPrices: number[] = [];
    const overseasPrices: number[] = [];
    for (const l of queued) {
      if (isPlayerConsideredOverseas(l.player)) {
        overseasPrices.push(l.basePriceLakhs);
      } else {
        domesticPrices.push(l.basePriceLakhs);
      }
    }
    domesticPrices.sort((a, b) => a - b);
    overseasPrices.sort((a, b) => a - b);

    const eligiblePrices = [
      ...domesticPrices,
      ...overseasPrices.slice(0, overseasSlotsLeft),
    ].sort((a, b) => a - b);

    if (eligiblePrices.length < slotsAfter) {
      return floorReserve;
    }

    let poolReserve = 0;
    for (let i = 0; i < slotsAfter; i += 1) {
      poolReserve += eligiblePrices[i]!;
    }
    return Math.max(floorReserve, poolReserve);
  }

  private validateSlotEligibility(
    franchise: FranchiseState,
    player: PlayerProfile,
    amountLakhs: number
  ): EngineResult<void> {
    if (franchise.squadCount >= this.settings.maxSquadSize) {
      return {
        ok: false,
        code: 'SQUAD_FULL',
        message: `Squad limit (${this.settings.maxSquadSize}) reached.`,
      };
    }
    if (
      isPlayerConsideredOverseas(player) &&
      franchise.overseasCount >= this.settings.maxOverseas
    ) {
      return {
        ok: false,
        code: 'OVERSEAS_LIMIT',
        message: `Overseas player limit (${this.settings.maxOverseas}) reached.`,
      };
    }
    const baselineAllowed = calculateMaxAllowedBidLakhs(
      franchise.purseRemainingLakhs,
      franchise.squadCount,
      this.settings.minSquadSize,
      this.settings.minBasePriceLakhs
    );
    const reserveAfter = this.getEffectiveReserveRequiredLakhs(franchise, true);
    const maxAllowed = Math.min(
      baselineAllowed,
      Math.max(0, franchise.purseRemainingLakhs - reserveAfter)
    );
    if (amountLakhs > maxAllowed) {
      return {
        ok: false,
        code: 'INSUFFICIENT_PURSE',
        message: `Insufficient purse after squad reserve (max allowed: ${maxAllowed}L to reach ${this.settings.minSquadSize} players).`,
      };
    }
    return { ok: true, data: undefined };
  }

  private findAvailableSlot(preferredSlot?: number): number | null {
    if (
      preferredSlot !== undefined &&
      Number.isInteger(preferredSlot) &&
      preferredSlot >= 0 &&
      preferredSlot < 10 &&
      this.franchises[preferredSlot]?.participantId === null
    ) {
      return preferredSlot;
    }
    const open = this.franchises.find((f) => f.participantId === null);
    return open ? open.slotIndex : null;
  }

  public getActiveLot(): AuctionLotState | null {
    if (this.activeLotIndex < 0 || this.activeLotIndex >= this.lots.length) {
      return null;
    }
    return this.lots[this.activeLotIndex] ?? null;
  }

  public getSnapshot(nowMs: number, viewerParticipantId?: string): RoomSnapshot {
    const completedLotsCount = this.lots.filter(
      (l) => l.status === 'sold' || l.status === 'unsold'
    ).length;

    // Keep snapshot payload lean: include custom test fixtures or signed roster players
    const compactCatalog: Record<string, PlayerProfile> = {};
    if (this.isCustomPool) {
      for (const [id, p] of this.playerCatalogById.entries()) {
        compactCatalog[id] = p;
      }
    } else {
      for (const f of this.franchises) {
        for (const pid of f.rosterPlayerIds) {
          const p = this.playerCatalogById.get(pid);
          if (p) compactCatalog[pid] = p;
        }
      }
      const active = this.getActiveLot();
      if (active) {
        compactCatalog[active.player.id] = active.player;
      }
    }

    // Privacy: scope private watchlists strictly to the requesting participant when known
    const watchlistObj: Record<string, string[]> = {};
    if (viewerParticipantId !== undefined) {
      const mySet = this.watchlists.get(viewerParticipantId);
      if (mySet && mySet.size > 0) {
        watchlistObj[viewerParticipantId] = Array.from(mySet);
      }
    } else {
      for (const [pid, set] of this.watchlists.entries()) {
        if (set.size > 0) {
          watchlistObj[pid] = Array.from(set);
        }
      }
    }

    // Privacy: during SQUAD_FINALIZATION, hide unlocked draft XIs from rival participants
    const viewerSlot =
      viewerParticipantId !== undefined
        ? this.participants.get(viewerParticipantId)?.assignedSlot ?? null
        : null;
    const scopedLineups: Record<number, FinalizedLineupState> = {};
    for (const [slotKey, lineup] of Object.entries(this.lineups)) {
      const slot = Number(slotKey);
      if (
        viewerParticipantId !== undefined &&
        this.phase === 'SQUAD_FINALIZATION' &&
        !lineup.isLocked &&
        slot !== viewerSlot
      ) {
        scopedLineups[slot] = {
          ...lineup,
          startingXiIds: [],
          substituteIds: [],
          impactPlayerId: null,
          captainId: null,
          wicketkeeperId: null,
        };
      } else {
        scopedLineups[slot] = lineup;
      }
    }

    return {
      roomId: this.roomId,
      inviteCode: this.inviteCode,
      roomName: this.roomName,
      status: this.status,
      phase: this.phase,
      serverNowMs: nowMs,
      hostParticipantId: this.hostParticipantId,
      settings: { ...this.settings },
      franchises: this.franchises.map((f) => ({
        ...f,
        rosterPlayerIds: [...f.rosterPlayerIds],
        purchasePricesByPlayerId: { ...f.purchasePricesByPlayerId },
      })),
      participants: Array.from(this.participants.values()).map((p) => ({
        id: p.id,
        displayName: p.displayName,
        role: p.role,
        assignedSlot: p.assignedSlot,
        isConnected: p.isConnected,
        isReady: p.isReady,
      })),
      mysteryBoxes: this.mysteryBoxes.map((b) => this.toPublicMysteryBox(b)),
      ceremony: this.ceremony ? { ...this.ceremony } : null,
      activeLot: this.getActiveLot() ? { ...this.getActiveLot()! } : null,
      completedLotsCount,
      totalLotsCount: this.lots.length,
      upcomingPlayers: this.lots
        .filter((l) => l.status === 'queued')
        .slice(0, 8)
        .map((l) => ({
          lotOrder: l.lotOrder,
          playerId: l.player.id,
          fullName: l.player.fullName,
          role: l.player.role,
          nationality: l.player.nationality,
          isOverseas: l.player.isOverseas,
          basePriceLakhs: l.basePriceLakhs,
          auctionSet: l.player.auctionSet,
          overallRating: l.player.rating.overallRating,
          primeRating: l.player.rating.primeRating,
        })),
      history: [...this.history].slice(0, 50),
      lastOutcome: this.lastOutcome,
      watchlists: watchlistObj,
      playerCatalog: compactCatalog,
      terminationRequested: this.terminationRequested,
      endedEarlyByHost: this.endedEarlyByHost,
      squadCompletionRoundActive: this.squadCompletionRoundActive,
      finalizationEndsAtMs: this.finalizationEndsAtMs,
      lineups: scopedLineups,
      finalResults: this.finalResults,
    };
  }

  public getParticipantCount(): number {
    return this.participants.size;
  }

  public serializeState(): SerializedRoomState {
    const watchlists: Record<string, string[]> = {};
    for (const [pid, set] of this.watchlists.entries()) {
      watchlists[pid] = Array.from(set);
    }
    return {
      version: 1,
      roomId: this.roomId,
      inviteCode: this.inviteCode,
      roomName: this.roomName,
      settings: { ...this.settings },
      status: this.status,
      phase: this.phase,
      ceremony: this.ceremony ? { ...this.ceremony } : null,
      hostParticipantId: this.hostParticipantId,
      franchises: this.franchises.map((f) => ({
        ...f,
        rosterPlayerIds: [...f.rosterPlayerIds],
        purchasePricesByPlayerId: { ...f.purchasePricesByPlayerId },
      })),
      mysteryBoxes: this.mysteryBoxes.map((b) => ({ ...b })),
      participants: Array.from(this.participants.values()).map((p) => ({ ...p })),
      lots: this.lots.map((l) => ({
        id: l.id,
        lotOrder: l.lotOrder,
        playerId: l.player.id,
        customPlayer: this.isCustomPool || !REAL_IPL_PLAYERS_BY_ID.has(l.player.id) ? l.player : undefined,
        status: l.status,
        basePriceLakhs: l.basePriceLakhs,
        currentBidLakhs: l.currentBidLakhs,
        highestBidderSlot: l.highestBidderSlot,
        winningSlotIndex: l.winningSlotIndex,
        finalPriceLakhs: l.finalPriceLakhs,
        bidSequence: l.bidSequence,
        endsAtMs: l.endsAtMs,
        recentBids: [...l.recentBids],
      })),
      activeLotIndex: this.activeLotIndex,
      pausedRemainingMs: this.pausedRemainingMs,
      history: [...this.history],
      lastOutcome: this.lastOutcome,
      watchlists,
      isCustomPool: this.isCustomPool,
      terminationRequested: this.terminationRequested,
      endedEarlyByHost: this.endedEarlyByHost,
      squadCompletionRoundActive: this.squadCompletionRoundActive,
      auctionCompletedAtMs: this.auctionCompletedAtMs,
      finalizationEndsAtMs: this.finalizationEndsAtMs,
      lineups: { ...this.lineups },
      finalResults: this.finalResults,
    };
  }

  public static fromSerializedState(data: SerializedRoomState, nowMs = Date.now()): AuctionEngine {
    const customPlayers: PlayerProfile[] = [];
    for (const l of data.lots) {
      if (l.customPlayer) customPlayers.push(l.customPlayer);
    }

    const engine = new AuctionEngine({
      roomId: data.roomId,
      inviteCode: data.inviteCode,
      roomName: data.roomName,
      settings: data.settings,
      players: data.isCustomPool && customPlayers.length > 0 ? customPlayers : [],
    });

    engine.status = data.status;
    engine.phase = data.phase;
    engine.ceremony = data.ceremony;
    engine.hostParticipantId = data.hostParticipantId;
    engine.franchises = data.franchises.map((f) => ({
      ...f,
      isConnected: false,
      rosterPlayerIds: [...f.rosterPlayerIds],
      purchasePricesByPlayerId: { ...(f.purchasePricesByPlayerId ?? {}) },
    }));
    engine.mysteryBoxes = data.mysteryBoxes.map((b) => ({ ...b }));
    engine.participants = new Map(
      data.participants.map((p) => [p.id, { ...p, isConnected: false }])
    );

    engine.playerCatalogById.clear();
    engine.lots = data.lots
      .map((l) => {
        const player = l.customPlayer ?? REAL_IPL_PLAYERS_BY_ID.get(l.playerId);
        if (!player) return null;
        engine.playerCatalogById.set(player.id, player);
        return {
          id: l.id,
          lotOrder: l.lotOrder,
          player,
          status: l.status,
          basePriceLakhs: l.basePriceLakhs,
          currentBidLakhs: l.currentBidLakhs,
          highestBidderSlot: l.highestBidderSlot,
          winningSlotIndex: l.winningSlotIndex,
          finalPriceLakhs: l.finalPriceLakhs,
          bidSequence: l.bidSequence,
          endsAtMs: l.endsAtMs,
          recentBids: l.recentBids,
        } satisfies AuctionLotState;
      })
      .filter((x): x is AuctionLotState => Boolean(x));

    engine.activeLotIndex = data.activeLotIndex;
    engine.pausedRemainingMs = data.pausedRemainingMs;
    engine.history = [...data.history];
    engine.lastOutcome = data.lastOutcome;
    engine.watchlists = new Map(
      Object.entries(data.watchlists).map(([pid, list]) => [pid, new Set(list)])
    );
    engine.isCustomPool = data.isCustomPool;
    engine.terminationRequested = data.terminationRequested;
    engine.endedEarlyByHost = data.endedEarlyByHost;
    engine.squadCompletionRoundActive = data.squadCompletionRoundActive;
    engine.auctionCompletedAtMs = data.auctionCompletedAtMs;
    engine.finalizationEndsAtMs = data.finalizationEndsAtMs;
    engine.lineups = { ...data.lineups };
    engine.finalResults = data.finalResults;

    // If a live bidding room was restored after server restart, pause the open lot safely
    // so timers don't expire while offline and the host can resume cleanly.
    if (engine.status === 'bidding') {
      const active = engine.getActiveLot();
      if (active && active.status === 'active') {
        engine.status = 'paused';
        engine.pausedRemainingMs =
          active.endsAtMs !== null
            ? Math.max(5000, active.endsAtMs - nowMs)
            : engine.settings.bidTimerMs;
        active.endsAtMs = null;
      }
    }

    return engine;
  }
}
