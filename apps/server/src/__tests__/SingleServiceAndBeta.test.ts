import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { io as ioc, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, RoomSnapshot, ServerToClientEvents } from '@auction-arena/shared';
import { createAuctionServer } from '../index.js';
import { loadConfig } from '../config.js';
import { SqliteRoomRepository } from '../persistence/RoomRepository.js';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function resolveTestClientDistDir(): string {
  const candidates = [
    path.resolve(process.cwd(), 'apps/client/dist'),
    path.resolve(process.cwd(), '../client/dist'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return candidates[0]!;
}

describe('Single-Service Production Hosting, Private Beta Gate & Original Branding Fallback', () => {
  const closers: Array<() => Promise<void> | void> = [];
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (closers.length > 0) {
      await closers.pop()!();
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves compiled frontend, SPA fallback, GLB model, and multiplayer Socket.IO on a single port behind BETA_ACCESS_CODE', async () => {
    const clientDistDir = resolveTestClientDistDir();
    expect(fs.existsSync(path.join(clientDistDir, 'index.html'))).toBe(true);

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aa3d-single-svc-'));
    tempDirs.push(tmpDir);

    const repo = await SqliteRoomRepository.create({ dataDir: tmpDir });
    closers.push(() => repo.close());

    const cfg = {
      ...loadConfig(),
      NODE_ENV: 'production' as const,
      DATA_DIR: tmpDir,
      SERVE_STATIC_CLIENT: true,
      CLIENT_DIST_DIR: clientDistDir,
      BETA_ACCESS_CODE: 'BETA-INVITE-9911',
      BETA_SESSION_SECRET: 'test-beta-signing-secret-0123456789',
      OFFICIAL_LOGOS_ENABLED: false,
    };

    const { httpServer, roomManager } = createAuctionServer('http://127.0.0.1:4199', cfg, repo);
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    const port = (httpServer.address() as AddressInfo).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    closers.push(async () => {
      roomManager.stopLoop();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    });

    // 1. Public SPA shell, health, and client-config work on the single port
    const indexRes = await fetch(`${baseUrl}/`);
    expect(indexRes.status).toBe(200);
    expect(indexRes.headers.get('content-type')).toContain('text/html');

    const spaRouteRes = await fetch(`${baseUrl}/room/JOIN123`);
    expect(spaRouteRes.status).toBe(200);
    expect(await spaRouteRes.text()).toContain('<div id="root">');

    const missingApiRes = await fetch(`${baseUrl}/api/nonexistent`);
    expect(missingApiRes.status).toBe(404);

    const healthRes = await fetch(`${baseUrl}/health`);
    const healthJson = (await healthRes.json()) as {
      servingClient: boolean;
      betaGateRequired: boolean;
      officialLogosEnabled: boolean;
      persistenceMode: string;
    };
    expect(healthRes.status).toBe(200);
    expect(healthJson.servingClient).toBe(true);
    expect(healthJson.betaGateRequired).toBe(true);
    expect(healthJson.officialLogosEnabled).toBe(false);
    expect(healthJson.persistenceMode).toBe('sqlite_persistent');

    const cfgRes = await fetch(`${baseUrl}/api/client-config`);
    const cfgJson = (await cfgRes.json()) as {
      betaGateRequired: boolean;
      betaAuthenticated: boolean;
      officialLogosEnabled: boolean;
    };
    expect(cfgJson).toEqual({
      betaGateRequired: true,
      betaAuthenticated: false,
      officialLogosEnabled: false,
    });

    // 2. Unauthenticated requests to protected assets, APIs, and Socket.IO are blocked
    expect((await fetch(`${baseUrl}/assets/models/rep_1.glb`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/api/auctioneer/capabilities`)).status).toBe(401);
    expect((await fetch(`${baseUrl}/api/player-photo?url=${encodeURIComponent('https://upload.wikimedia.org/test.jpg')}`)).status).toBe(401);

    const unauthSocketErr = await new Promise<string>((resolve) => {
      const sock = ioc(baseUrl, { transports: ['websocket'] });
      sock.on('connect_error', (err) => {
        sock.disconnect();
        resolve(err.message);
      });
    });
    expect(unauthSocketErr).toBe('BETA_ACCESS_REQUIRED');

    // 3. Invalid beta passphrase fails, valid passphrase returns signed HttpOnly cookie + token
    const badVerify = await fetch(`${baseUrl}/api/beta/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessCode: 'WRONG-PASS' }),
    });
    expect(badVerify.status).toBe(401);

    const goodVerify = await fetch(`${baseUrl}/api/beta/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ accessCode: 'BETA-INVITE-9911' }),
    });
    expect(goodVerify.status).toBe(200);
    const setCookie = goodVerify.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('aa3d_beta_session=');
    expect(setCookie).toContain('HttpOnly');
    const verifyJson = (await goodVerify.json()) as { ok: boolean; token: string };
    expect(verifyJson.ok).toBe(true);
    expect(verifyJson.token.length).toBeGreaterThan(20);

    // 4. Authenticated access unlocks GLB + capabilities, while OFFICIAL_LOGOS_ENABLED=false keeps /assets/logos 404
    const glbRes = await fetch(`${baseUrl}/assets/models/rep_1.glb`, {
      headers: { 'x-beta-session': verifyJson.token },
    });
    expect(glbRes.status).toBe(200);
    expect(glbRes.headers.get('content-type')).toBe('model/gltf-binary');
    const glbBuf = await glbRes.arrayBuffer();
    expect(glbBuf.byteLength).toBeGreaterThan(1_000_000);

    const logoRes = await fetch(`${baseUrl}/assets/logos/mi.png`, {
      headers: { 'x-beta-session': verifyJson.token },
    });
    expect(logoRes.status).toBe(404);

    // 5. Same-origin Socket.IO multiplayer room creation & invite join succeed with beta session token
    const host: ClientSocket = ioc(baseUrl, {
      transports: ['websocket'],
      auth: { betaToken: verifyJson.token },
    });
    const guest: ClientSocket = ioc(baseUrl, {
      transports: ['websocket'],
      auth: { betaToken: verifyJson.token },
    });
    closers.push(() => {
      host.disconnect();
      guest.disconnect();
    });

    await Promise.all([
      new Promise<void>((res, rej) => {
        host.on('connect', () => res());
        host.on('connect_error', rej);
      }),
      new Promise<void>((res, rej) => {
        guest.on('connect', () => res());
        guest.on('connect_error', rej);
      }),
    ]);

    const created = await new Promise<{ ok: boolean; snapshot?: RoomSnapshot }>((resolve) => {
      host.emit(
        'room:create',
        { roomName: 'Single-Service Beta Room', displayName: 'Host', allocationMode: 'manual_select', preferredSlot: 0 },
        resolve
      );
    });
    expect(created.ok).toBe(true);
    const inviteCode = created.snapshot?.inviteCode;
    expect(inviteCode).toBeTruthy();

    const joined = await new Promise<{ ok: boolean; snapshot?: RoomSnapshot }>((resolve) => {
      guest.emit('room:join', { inviteCode: inviteCode!, displayName: 'Guest' }, resolve);
    });
    expect(joined.ok).toBe(true);
    expect(joined.snapshot?.participants.length).toBe(2);
  });
});
