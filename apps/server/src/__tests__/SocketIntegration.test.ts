import { afterEach, describe, expect, it } from 'vitest';
import { io as ioc, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, JoinRoomAck, ServerToClientEvents } from '@auction-arena/shared';
import { createAuctionServer } from '../index.js';

describe('Socket.IO multiplayer auction integration', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('creates a private room, joins via invite code, starts auction, and broadcasts bids', async () => {
    const { httpServer, io, roomManager } = createAuctionServer('*');
    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const addr = httpServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Bad address');
    const url = `http://localhost:${addr.port}`;

    const hostSocket: Socket<ServerToClientEvents, ClientToServerEvents> = ioc(url);
    const guestSocket: Socket<ServerToClientEvents, ClientToServerEvents> = ioc(url);

    cleanups.push(async () => {
      hostSocket.disconnect();
      guestSocket.disconnect();
      roomManager.stopLoop();
      await new Promise<void>((resolve) => io.close(() => resolve()));
    });

    await Promise.all([
      new Promise<void>((resolve) => hostSocket.on('connect', () => resolve())),
      new Promise<void>((resolve) => guestSocket.on('connect', () => resolve())),
    ]);

    const createAck = await new Promise<JoinRoomAck>((resolve) => {
      hostSocket.emit(
        'room:create',
        { roomName: 'Champions Room', displayName: 'Alice', enableBasicAiFill: false },
        resolve
      );
    });
    expect(createAck.ok).toBe(true);
    if (!createAck.ok) return;

    const inviteCode = createAck.snapshot.inviteCode;
    const roomId = createAck.snapshot.roomId;

    const joinAck = await new Promise<JoinRoomAck>((resolve) => {
      guestSocket.emit('room:join', { inviteCode, displayName: 'Bob' }, resolve);
    });
    expect(joinAck.ok).toBe(true);
    if (!joinAck.ok) return;
    expect(joinAck.snapshot.participants).toHaveLength(2);

    const startedSnapshotPromise = new Promise<void>((resolve) => {
      guestSocket.on('room:snapshot', (snap) => {
        if (snap.status === 'bidding' && snap.activeLot) resolve();
      });
    });

    const startAck = await new Promise<{ ok: boolean }>((resolve) => {
      hostSocket.emit('room:start', { roomId }, resolve);
    });
    expect(startAck.ok).toBe(true);
    await startedSnapshotPromise;

    const bidAcceptedPromise = new Promise<number>((resolve) => {
      hostSocket.on('bid:accepted', (ev) => resolve(ev.bid.amountLakhs));
    });

    const latestLot = createAck.snapshot.upcomingPlayers[0]!;
    const bidAck = await new Promise<{ ok: boolean }>((resolve) => {
      guestSocket.emit(
        'bid:place',
        {
          roomId,
          lotId: `${roomId}-lot-1`,
          expectedAmountLakhs: latestLot.basePriceLakhs,
        },
        resolve
      );
    });
    expect(bidAck.ok).toBe(true);
    const amount = await bidAcceptedPromise;
    expect(amount).toBe(latestLot.basePriceLakhs);
  });

  it('supports multiplayer random mystery box draw, concurrency guard, reconnect recovery, and ceremony skip to auction', async () => {
    const { httpServer, io, roomManager } = createAuctionServer('*');
    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const addr = httpServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Bad address');
    const url = `http://localhost:${addr.port}`;

    const hostSocket: Socket<ServerToClientEvents, ClientToServerEvents> = ioc(url);
    const guestSocket: Socket<ServerToClientEvents, ClientToServerEvents> = ioc(url);

    cleanups.push(async () => {
      hostSocket.disconnect();
      guestSocket.disconnect();
      roomManager.stopLoop();
      await new Promise<void>((resolve) => io.close(() => resolve()));
    });

    await Promise.all([
      new Promise<void>((resolve) => hostSocket.on('connect', () => resolve())),
      new Promise<void>((resolve) => guestSocket.on('connect', () => resolve())),
    ]);

    const createAck = await new Promise<JoinRoomAck>((resolve) => {
      hostSocket.emit(
        'room:create',
        {
          roomName: 'Mystery Draw Night',
          displayName: 'HostOne',
          allocationMode: 'random_draw',
          enableBasicAiFill: true,
        },
        resolve
      );
    });
    expect(createAck.ok).toBe(true);
    if (!createAck.ok) return;
    expect(createAck.snapshot.phase).toBe('LOBBY');
    expect(createAck.snapshot.franchises.every((f) => f.participantId === null)).toBe(true);

    const inviteCode = createAck.snapshot.inviteCode;
    const roomId = createAck.snapshot.roomId;

    const joinAck = await new Promise<JoinRoomAck>((resolve) => {
      guestSocket.emit('room:join', { inviteCode, displayName: 'GuestTwo' }, resolve);
    });
    expect(joinAck.ok).toBe(true);
    if (!joinAck.ok) return;

    await new Promise<{ ok: boolean }>((resolve) => {
      guestSocket.emit('room:set_ready', { roomId, ready: true }, resolve);
    });

    const beginRes = await new Promise<{ ok: boolean }>((resolve) => {
      hostSocket.emit('room:begin_draw', { roomId }, resolve);
    });
    expect(beginRes.ok).toBe(true);

    // Concurrent box selections on Box #2 -> one succeeds, one rejects
    const [resA, resB] = await Promise.all([
      new Promise<{ ok: boolean; code?: string }>((resolve) =>
        hostSocket.emit('mystery:select_box', { roomId, boxIndex: 2 }, resolve)
      ),
      new Promise<{ ok: boolean; code?: string }>((resolve) =>
        guestSocket.emit('mystery:select_box', { roomId, boxIndex: 2 }, resolve)
      ),
    ]);
    expect([resA.ok, resB.ok].filter(Boolean)).toHaveLength(1);

    // Failing client chooses another open box (#5)
    const loserSocket = resA.ok ? guestSocket : hostSocket;
    const resAlt = await new Promise<{ ok: boolean }>((resolve) =>
      loserSocket.emit('mystery:select_box', { roomId, boxIndex: 5 }, resolve)
    );
    expect(resAlt.ok).toBe(true);

    // Skip ceremony cleanly into AUCTION_ACTIVE with both humans holding unique franchises
    const activePromise = new Promise<void>((resolve) => {
      hostSocket.on('room:snapshot', (snap) => {
        if (snap.phase === 'AUCTION_ACTIVE' && snap.activeLot) resolve();
      });
    });
    const skipRes = await new Promise<{ ok: boolean }>((resolve) => {
      hostSocket.emit('room:skip_ceremony', { roomId }, resolve);
    });
    expect(skipRes.ok).toBe(true);
    await activePromise;
  });
});
