import crypto from 'node:crypto';
import type { Server } from 'socket.io';
import type {
  ClientToServerEvents,
  CreateRoomPayload,
  EarlyEndAuctionMode,
  JoinRoomAck,
  JoinRoomPayload,
  LineupSelectionInput,
  PlaceBidPayload,
  ServerToClientEvents,
  SimpleAck,
} from '@auction-arena/shared';
import { AuctionEngine, type SerializedRoomState } from '../engine/AuctionEngine.js';
import { InMemoryRoomRepository, type RoomRepository } from '../persistence/RoomRepository.js';

interface SocketBinding {
  roomId: string;
  participantId: string;
}

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export class RoomManager {
  private roomsById = new Map<string, AuctionEngine>();
  private roomIdByInvite = new Map<string, string>();
  private socketBindings = new Map<string, SocketBinding>();
  private tickInterval: NodeJS.Timeout | null = null;
  private readonly repository: RoomRepository;
  private readonly maxRooms: number;

  constructor(
    private readonly io: Server<ClientToServerEvents, ServerToClientEvents>,
    options?: { repository?: RoomRepository; maxRooms?: number }
  ) {
    this.repository = options?.repository ?? new InMemoryRoomRepository();
    this.maxRooms = options?.maxRooms ?? 200;
    this.restorePersistedRooms();
  }

  private restorePersistedRooms(): void {
    const nowMs = Date.now();
    for (const rec of this.repository.loadAllRooms()) {
      try {
        const parsed = JSON.parse(rec.stateJson) as SerializedRoomState;
        const engine = AuctionEngine.fromSerializedState(parsed, nowMs);
        this.roomsById.set(engine.roomId, engine);
        this.roomIdByInvite.set(engine.inviteCode, engine.roomId);
      } catch {
        // Skip invalid persisted checkpoint cleanly
      }
    }
  }

  private persistRoom(
    engine: AuctionEngine,
    auditEvent?: string,
    auditPayload?: unknown,
    nowMs = Date.now()
  ): void {
    const snap = engine.getSnapshot(nowMs);
    this.repository.saveRoom({
      roomId: engine.roomId,
      inviteCode: engine.inviteCode,
      roomName: engine.roomName,
      phase: snap.phase,
      status: snap.status,
      stateJson: JSON.stringify(engine.serializeState()),
      updatedAtMs: nowMs,
    });
    if (auditEvent) {
      this.repository.appendAuditEvent(engine.roomId, auditEvent, auditPayload, nowMs);
    }
  }

  private emitRoomSnapshot(roomId: string, engine: AuctionEngine, nowMs = Date.now()): void {
    for (const [socketId, binding] of this.socketBindings.entries()) {
      if (binding.roomId === roomId) {
        this.io.to(socketId).emit('room:snapshot', engine.getSnapshot(nowMs, binding.participantId));
      }
    }
  }

  public startLoop(): void {
    if (this.tickInterval) return;
    this.tickInterval = setInterval(() => this.tick(Date.now()), 250);
  }

  public stopLoop(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
    this.repository.close();
  }

  public createRoom(socketId: string, payload: CreateRoomPayload): JoinRoomAck {
    if (this.roomsById.size >= this.maxRooms) {
      return {
        ok: false,
        code: 'CAPACITY_LIMIT',
        message: 'Active room capacity reached for this beta server instance.',
      };
    }

    const roomId = crypto.randomUUID();
    const inviteCode = this.generateUniqueInviteCode();
    const cleanRoomName = payload.roomName.trim() || 'Premier Auction Room';

    const engine = new AuctionEngine({
      roomId,
      inviteCode,
      roomName: cleanRoomName,
      settings: {
        enableBasicAiFill: payload.enableBasicAiFill ?? true,
        allocationMode: payload.allocationMode ?? 'manual_select',
        auctionMode: payload.auctionMode ?? 'quick',
        selectedSets: payload.selectedSets,
        finalizationTimerMs: payload.finalizationTimerMs ?? 120000,
      },
      basePriceOverrides: payload.basePriceOverrides,
    });

    const added = engine.addParticipant({
      displayName: payload.displayName,
      role: 'host',
      preferredSlot: payload.preferredSlot,
    });

    if (!added.ok) {
      return added;
    }

    const nowMs = Date.now();
    this.roomsById.set(roomId, engine);
    this.roomIdByInvite.set(inviteCode, roomId);
    this.socketBindings.set(socketId, { roomId, participantId: added.data.participantId });
    this.persistRoom(engine, 'room:create', { hostName: payload.displayName }, nowMs);

    return {
      ok: true,
      participantId: added.data.participantId,
      reconnectToken: added.data.reconnectToken,
      snapshot: engine.getSnapshot(nowMs, added.data.participantId),
    };
  }

  public joinRoom(socketId: string, payload: JoinRoomPayload): JoinRoomAck {
    const normalizedCode = payload.inviteCode.trim().toUpperCase();
    const roomId = this.roomIdByInvite.get(normalizedCode);
    if (!roomId) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'Invalid invite code.' };
    }

    const engine = this.roomsById.get(roomId);
    if (!engine) {
      return { ok: false, code: 'ROOM_NOT_FOUND', message: 'Room no longer exists.' };
    }

    const added = engine.addParticipant({
      displayName: payload.displayName,
      role: payload.asSpectator ? 'spectator' : 'player',
      reconnectToken: payload.reconnectToken,
    });

    if (!added.ok) {
      return added;
    }

    const nowMs = Date.now();
    this.socketBindings.set(socketId, { roomId, participantId: added.data.participantId });
    this.persistRoom(engine, 'room:join', { displayName: payload.displayName }, nowMs);
    this.emitRoomSnapshot(roomId, engine, nowMs);

    return {
      ok: true,
      participantId: added.data.participantId,
      reconnectToken: added.data.reconnectToken,
      snapshot: engine.getSnapshot(nowMs, added.data.participantId),
    };
  }

  public handleDisconnect(socketId: string): void {
    const binding = this.socketBindings.get(socketId);
    if (!binding) return;
    this.socketBindings.delete(socketId);

    const engine = this.roomsById.get(binding.roomId);
    if (!engine) return;

    const nowMs = Date.now();
    engine.markDisconnected(binding.participantId);
    this.persistRoom(engine, undefined, undefined, nowMs);
    this.emitRoomSnapshot(binding.roomId, engine, nowMs);
  }

  public setReady(socketId: string, roomId: string, ready: boolean): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(roomId);
    if (!binding || !engine || binding.roomId !== roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const res = engine.setParticipantReady(binding.participantId, ready);
    if (!res.ok) return res;
    const nowMs = Date.now();
    this.persistRoom(engine, undefined, undefined, nowMs);
    this.emitRoomSnapshot(roomId, engine, nowMs);
    return { ok: true };
  }

  public beginDraw(socketId: string, roomId: string): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(roomId);
    if (!binding || !engine || binding.roomId !== roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const nowMs = Date.now();
    const res = engine.beginFranchiseDraw(binding.participantId, nowMs);
    if (!res.ok) return res;
    const snap = engine.getSnapshot(nowMs);
    this.persistRoom(engine, 'room:begin_draw', { phase: snap.phase }, nowMs);
    this.io.to(roomId).emit('room:phase_changed', { roomId, phase: snap.phase, status: snap.status });
    this.emitRoomSnapshot(roomId, engine, nowMs);
    return { ok: true };
  }

  public selectMysteryBox(socketId: string, roomId: string, boxIndex: number): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(roomId);
    if (!binding || !engine || binding.roomId !== roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const nowMs = Date.now();
    const res = engine.selectMysteryBox(binding.participantId, boxIndex, nowMs);
    if (!res.ok) return res;
    this.persistRoom(engine, 'mystery:select_box', { boxIndex, slot: res.data.revealedSlotIndex }, nowMs);
    this.io.to(roomId).emit('mystery:box_revealed', {
      roomId,
      box: res.data,
      participantName: res.data.openedByName ?? 'Manager',
    });
    this.emitRoomSnapshot(roomId, engine, nowMs);
    return { ok: true };
  }

  public advancePhase(socketId: string, roomId: string): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(roomId);
    if (!binding || !engine || binding.roomId !== roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const nowMs = Date.now();
    const res = engine.advancePhase(binding.participantId, nowMs);
    if (!res.ok) return res;
    const snap = engine.getSnapshot(nowMs);
    this.persistRoom(engine, 'room:advance_phase', { phase: snap.phase }, nowMs);
    this.io.to(roomId).emit('room:phase_changed', { roomId, phase: snap.phase, status: snap.status });
    this.emitRoomSnapshot(roomId, engine, nowMs);
    return { ok: true };
  }

  public skipCeremony(socketId: string, roomId: string): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(roomId);
    if (!binding || !engine || binding.roomId !== roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const nowMs = Date.now();
    const res = engine.skipCeremony(binding.participantId, nowMs);
    if (!res.ok) return res;
    const snap = engine.getSnapshot(nowMs);
    this.persistRoom(engine, 'room:skip_ceremony', { phase: snap.phase }, nowMs);
    this.io.to(roomId).emit('room:phase_changed', { roomId, phase: snap.phase, status: snap.status });
    this.emitRoomSnapshot(roomId, engine, nowMs);
    return { ok: true };
  }

  public startAuction(socketId: string, roomId: string): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(roomId);
    if (!binding || !engine || binding.roomId !== roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const nowMs = Date.now();
    const res = engine.startAuction(binding.participantId, nowMs);
    if (!res.ok) return res;

    this.persistRoom(engine, 'room:start', { lotId: res.data.id }, nowMs);
    this.emitRoomSnapshot(roomId, engine, nowMs);
    return { ok: true };
  }

  public nextLot(socketId: string, roomId: string): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(roomId);
    if (!binding || !engine || binding.roomId !== roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const nowMs = Date.now();
    const res = engine.advanceToNextLot(binding.participantId, nowMs);
    if (!res.ok) return res;

    this.persistRoom(engine, undefined, undefined, nowMs);
    this.emitRoomSnapshot(roomId, engine, nowMs);
    return { ok: true };
  }

  public togglePause(socketId: string, roomId: string): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(roomId);
    if (!binding || !engine || binding.roomId !== roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const nowMs = Date.now();
    const res = engine.togglePause(binding.participantId, nowMs);
    if (!res.ok) return res;

    this.persistRoom(engine, 'room:toggle_pause', { status: res.data }, nowMs);
    this.emitRoomSnapshot(roomId, engine, nowMs);
    return { ok: true };
  }

  public placeBid(socketId: string, payload: PlaceBidPayload): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(payload.roomId);
    if (!binding || !engine || binding.roomId !== payload.roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const nowMs = Date.now();
    const res = engine.placeHumanBid(
      binding.participantId,
      payload.lotId,
      payload.expectedAmountLakhs,
      nowMs
    );
    if (!res.ok) return res;

    this.persistRoom(engine, 'bid:place', res.data.bid, nowMs);
    this.io.to(payload.roomId).emit('bid:accepted', {
      roomId: payload.roomId,
      lotId: payload.lotId,
      bid: res.data.bid,
      endsAtMs: res.data.endsAtMs,
    });
    this.emitRoomSnapshot(payload.roomId, engine, nowMs);
    return { ok: true };
  }

  public toggleWatchlist(socketId: string, roomId: string, playerId: string): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(roomId);
    if (!binding || !engine || binding.roomId !== roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const res = engine.toggleWatchlist(binding.participantId, playerId);
    if (!res.ok) return res;

    const nowMs = Date.now();
    this.persistRoom(engine, undefined, undefined, nowMs);
    // Send private watchlist update strictly to the owning socket
    this.io.to(socketId).emit('room:snapshot', engine.getSnapshot(nowMs, binding.participantId));
    return { ok: true };
  }

  public endAuctionEarly(socketId: string, roomId: string, mode: EarlyEndAuctionMode): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(roomId);
    if (!binding || !engine || binding.roomId !== roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const nowMs = Date.now();
    const res = engine.endAuctionEarly(binding.participantId, mode, nowMs);
    if (!res.ok) return res;

    if (res.data.closedOutcome) {
      this.io.to(roomId).emit('lot:resolved', { roomId, outcome: res.data.closedOutcome });
    }
    const snap = engine.getSnapshot(nowMs);
    this.persistRoom(engine, 'room:end_auction', { mode, phase: snap.phase }, nowMs);
    this.io.to(roomId).emit('room:phase_changed', { roomId, phase: snap.phase, status: snap.status });
    this.emitRoomSnapshot(roomId, engine, nowMs);
    return { ok: true };
  }

  public proceedToFinalization(socketId: string, roomId: string): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(roomId);
    if (!binding || !engine || binding.roomId !== roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const nowMs = Date.now();
    const res = engine.proceedToSquadFinalization(binding.participantId, nowMs);
    if (!res.ok) return res;

    const snap = engine.getSnapshot(nowMs);
    this.persistRoom(engine, 'room:proceed_to_finalization', { phase: snap.phase }, nowMs);
    this.io.to(roomId).emit('room:phase_changed', { roomId, phase: snap.phase, status: snap.status });
    this.emitRoomSnapshot(roomId, engine, nowMs);
    return { ok: true };
  }

  public updateLineup(
    socketId: string,
    roomId: string,
    slotIndex: number,
    lineup: LineupSelectionInput
  ): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(roomId);
    if (!binding || !engine || binding.roomId !== roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const res = engine.updateLineupDraft(binding.participantId, slotIndex, lineup);
    if (!res.ok) return res;

    const nowMs = Date.now();
    this.persistRoom(engine, undefined, undefined, nowMs);
    this.io.to(socketId).emit('room:snapshot', engine.getSnapshot(nowMs, binding.participantId));
    return { ok: true };
  }

  public lockLineup(
    socketId: string,
    roomId: string,
    slotIndex: number,
    lineup: LineupSelectionInput
  ): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(roomId);
    if (!binding || !engine || binding.roomId !== roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const nowMs = Date.now();
    const res = engine.lockFinalLineup(binding.participantId, slotIndex, lineup, nowMs);
    if (!res.ok) return res;

    const snap = engine.getSnapshot(nowMs);
    this.persistRoom(engine, 'lineup:lock', { slotIndex, resultsDeclared: Boolean(res.data.resultsDeclared) }, nowMs);
    if (res.data.resultsDeclared) {
      this.io.to(roomId).emit('room:phase_changed', { roomId, phase: snap.phase, status: snap.status });
      this.io.to(roomId).emit('auction:champion_declared', {
        roomId,
        results: res.data.resultsDeclared,
      });
    }
    this.emitRoomSnapshot(roomId, engine, nowMs);
    return { ok: true };
  }

  public finalizeAllLineups(socketId: string, roomId: string): SimpleAck {
    const binding = this.socketBindings.get(socketId);
    const engine = this.roomsById.get(roomId);
    if (!binding || !engine || binding.roomId !== roomId) {
      return { ok: false, code: 'UNAUTHORIZED', message: 'You are not in this room.' };
    }
    const nowMs = Date.now();
    const res = engine.forceFinalizeAllLineups(binding.participantId, nowMs);
    if (!res.ok) return res;

    const snap = engine.getSnapshot(nowMs);
    this.persistRoom(engine, 'lineup:finalize_all', { championTitle: res.data.championTitle }, nowMs);
    this.io.to(roomId).emit('room:phase_changed', { roomId, phase: snap.phase, status: snap.status });
    this.io.to(roomId).emit('auction:champion_declared', {
      roomId,
      results: res.data,
    });
    this.emitRoomSnapshot(roomId, engine, nowMs);
    return { ok: true };
  }

  public getRoomCount(): number {
    return this.roomsById.size;
  }

  public tick(nowMs: number): void {
    for (const [roomId, engine] of this.roomsById.entries()) {
      let changed = false;
      let shouldPersist = false;

      const ceremonyTick = engine.advanceCeremonyIfReady(nowMs);
      if (ceremonyTick.phaseChanged) {
        const snap = engine.getSnapshot(nowMs);
        this.io.to(roomId).emit('room:phase_changed', { roomId, phase: snap.phase, status: snap.status });
        changed = true;
        shouldPersist = true;
      } else if (ceremonyTick.changed) {
        changed = true;
      }

      const outcome = engine.resolveLotIfExpired(nowMs);
      if (outcome) {
        this.io.to(roomId).emit('lot:resolved', { roomId, outcome });
        changed = true;
        shouldPersist = true;
      }

      const aiBid = engine.evaluatePrototypeAiBid(nowMs);
      if (aiBid) {
        const activeLot = engine.getActiveLot();
        if (activeLot) {
          this.io.to(roomId).emit('bid:accepted', {
            roomId,
            lotId: activeLot.id,
            bid: aiBid.bid,
            endsAtMs: aiBid.endsAtMs,
          });
        }
        changed = true;
      }

      const autoAdvance = engine.advanceAutomaticallyIfReady(nowMs);
      if (autoAdvance.phaseChanged) {
        const snap = engine.getSnapshot(nowMs);
        this.io.to(roomId).emit('room:phase_changed', { roomId, phase: snap.phase, status: snap.status });
        if (autoAdvance.championDeclared) {
          this.io.to(roomId).emit('auction:champion_declared', {
            roomId,
            results: autoAdvance.championDeclared,
          });
        }
        changed = true;
        shouldPersist = true;
      } else if (autoAdvance.nextLot) {
        changed = true;
        shouldPersist = true;
      }

      if (shouldPersist) {
        this.persistRoom(engine, undefined, undefined, nowMs);
      }
      if (changed) {
        this.emitRoomSnapshot(roomId, engine, nowMs);
      }
    }
  }

  private generateUniqueInviteCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += INVITE_ALPHABET[crypto.randomInt(0, INVITE_ALPHABET.length)];
      }
      if (!this.roomIdByInvite.has(code)) {
        return code;
      }
    }
    return crypto.randomBytes(4).toString('hex').toUpperCase();
  }
}
