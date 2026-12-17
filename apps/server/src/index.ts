import fs from 'node:fs';
import http, { type IncomingMessage } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { Server } from 'socket.io';
import { z } from 'zod';
import type { ClientToServerEvents, ServerToClientEvents } from '@auction-arena/shared';
import { loadConfig, parseAllowedOrigins, type ServerConfig } from './config.js';
import { RoomManager } from './rooms/RoomManager.js';
import { SqliteRoomRepository, type RoomRepository } from './persistence/RoomRepository.js';
import { SlidingWindowRateLimiter } from './security/rateLimiter.js';
import { BetaAccessManager } from './security/betaAccess.js';
import {
  AuctioneerService,
  CommentaryRequestSchema,
} from './services/auctioneerService.js';

const AuctionSetSchema = z.enum([
  'marquee',
  'batters',
  'wicketkeepers',
  'all_rounders',
  'fast_bowlers',
  'spin_bowlers',
  'bowlers',
  'uncapped',
  'unsold',
]);

const CreateRoomSchema = z.object({
  roomName: z.string().min(1).max(60),
  displayName: z.string().min(1).max(40),
  preferredSlot: z.number().int().min(0).max(9).optional(),
  enableBasicAiFill: z.boolean().optional(),
  allocationMode: z.enum(['random_draw', 'manual_select']).optional(),
  auctionMode: z.enum(['quick', 'full_historical', 'prime_legends']).optional(),
  selectedSets: z.array(AuctionSetSchema).optional(),
  finalizationTimerMs: z.number().int().min(15000).max(600000).optional(),
  basePriceOverrides: z.record(z.number().int().positive()).optional(),
});

const LineupInputSchema = z.object({
  startingXiIds: z.array(z.string().min(1)).max(25),
  substituteIds: z.array(z.string().min(1)).max(10),
  impactPlayerId: z.string().nullable(),
  captainId: z.string().nullable(),
  wicketkeeperId: z.string().nullable(),
});

const JoinRoomSchema = z.object({
  inviteCode: z.string().min(4).max(12),
  displayName: z.string().min(1).max(40),
  asSpectator: z.boolean().optional(),
  reconnectToken: z.string().optional(),
});

const PlaceBidSchema = z.object({
  roomId: z.string().min(1),
  lotId: z.string().min(1),
  expectedAmountLakhs: z.number().int().positive(),
});

const BetaVerifySchema = z.object({
  accessCode: z.string().min(1).max(128),
});

function resolveClientDistDir(overrideDir?: string): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    overrideDir ? path.resolve(overrideDir) : null,
    path.resolve(here, '../../client/dist'),
    path.resolve(process.cwd(), 'apps/client/dist'),
    path.resolve(process.cwd(), '../client/dist'),
  ].filter((p): p is string => Boolean(p));

  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) {
      return dir;
    }
  }
  return null;
}

function isOriginAllowedForRequest(
  origin: string | undefined,
  req: IncomingMessage,
  allowedOrigins: string[] | '*',
  allowSameHost: boolean
): boolean {
  if (allowedOrigins === '*') return true;
  if (!origin) return true;
  const clean = origin.replace(/\/+$/, '');
  if (allowedOrigins.includes(clean)) return true;

  if (allowSameHost) {
    try {
      const originHost = new URL(clean).host.toLowerCase();
      const rawForwardedHost = req.headers['x-forwarded-host'];
      const forwardedHost = Array.isArray(rawForwardedHost)
        ? rawForwardedHost[0]
        : rawForwardedHost;
      const reqHost = (forwardedHost ?? req.headers.host ?? '')
        .split(',')[0]
        ?.trim()
        .toLowerCase();
      if (reqHost && originHost === reqHost) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

export function createAuctionServer(
  clientOrigin: string,
  serverConfig?: Partial<ServerConfig>,
  repository?: RoomRepository
) {
  const app = express();
  const resolvedConfig = { ...loadConfig(), ...serverConfig };
  const allowedOrigins = parseAllowedOrigins(clientOrigin);
  const resolvedDistDir = resolveClientDistDir(resolvedConfig.CLIENT_DIST_DIR);
  const serveStaticClient =
    resolvedDistDir !== null &&
    (resolvedConfig.SERVE_STATIC_CLIENT ?? resolvedConfig.NODE_ENV === 'production');

  if (resolvedConfig.TRUST_PROXY) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          mediaSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", 'ws:', 'wss:', 'blob:'],
          workerSrc: ["'self'", 'blob:'],
          fontSrc: ["'self'", 'data:'],
        },
      },
    })
  );

  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      if (isOriginAllowedForRequest(origin, req, allowedOrigins, serveStaticClient)) {
        callback(null, { origin: true, credentials: true });
      } else {
        callback(new Error(`Origin ${origin ?? ''} not allowed by CORS`));
      }
    })
  );
  app.use(express.json({ limit: '64kb' }));

  const rateLimiter = new SlidingWindowRateLimiter();
  const betaAccess = new BetaAccessManager({
    rawAccessCodes: resolvedConfig.BETA_ACCESS_CODE,
    sessionSecret: resolvedConfig.BETA_SESSION_SECRET,
    ttlHours: resolvedConfig.BETA_SESSION_TTL_HOURS,
  });
  const auctioneerService = AuctioneerService.fromConfig(resolvedConfig);
  const photoBufferCache = new Map<string, { contentType: string; data: Buffer }>();

  const httpServer = http.createServer(app);
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    maxHttpBufferSize: 128 * 1024,
    pingInterval: 15000,
    pingTimeout: 20000,
    allowRequest: (req, callback) => {
      const ok = isOriginAllowedForRequest(
        req.headers.origin,
        req,
        allowedOrigins,
        serveStaticClient
      );
      callback(ok ? null : 'Origin not allowed by CORS', ok);
    },
    cors: {
      origin: true,
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });

  io.use((socket, next) => {
    if (!betaAccess.isRequestAuthorized(socket.request, socket.handshake.auth?.betaToken)) {
      next(new Error('BETA_ACCESS_REQUIRED'));
      return;
    }
    next();
  });

  const requireBetaHttp: express.RequestHandler = (req, res, next) => {
    if (!betaAccess.isRequestAuthorized(req)) {
      res.status(401).json({
        error: 'Private beta access required',
        code: 'BETA_ACCESS_REQUIRED',
      });
      return;
    }
    next();
  };

  const roomManager = new RoomManager(io, {
    repository,
    maxRooms: resolvedConfig.MAX_ROOMS,
  });
  roomManager.startLoop();

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'auction-arena-3d-server',
      activeRooms: roomManager.getRoomCount(),
      persistenceMode: repository ? 'sqlite_persistent' : 'in_memory',
      singleInstanceAuthoritative: true,
      betaGateRequired: betaAccess.isEnabled(),
      officialLogosEnabled: resolvedConfig.OFFICIAL_LOGOS_ENABLED,
      servingClient: serveStaticClient,
      timestamp: Date.now(),
    });
  });

  app.get('/api/client-config', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      betaGateRequired: betaAccess.isEnabled(),
      betaAuthenticated: betaAccess.isRequestAuthorized(req),
      officialLogosEnabled: resolvedConfig.OFFICIAL_LOGOS_ENABLED,
    });
  });

  app.get('/api/beta/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      betaGateRequired: betaAccess.isEnabled(),
      authenticated: betaAccess.isRequestAuthorized(req),
    });
  });

  app.post('/api/beta/verify', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!rateLimiter.allow(`http:beta:${ip}`, 12, 10 * 60_000)) {
      res.status(429).json({
        ok: false,
        error: 'Too many beta access attempts. Wait a few minutes and try again.',
      });
      return;
    }
    const parsed = BetaVerifySchema.safeParse(req.body);
    if (!parsed.success || !betaAccess.verifyAccessCode(parsed.data.accessCode)) {
      res.status(401).json({
        ok: false,
        error: 'Invalid private beta access code.',
      });
      return;
    }
    const { token, expiresAtMs } = betaAccess.issueSessionToken();
    const isHttps =
      req.secure || req.headers['x-forwarded-proto'] === 'https' || resolvedConfig.NODE_ENV === 'production';
    res.setHeader('Set-Cookie', betaAccess.buildSetCookieHeader(token, Boolean(isHttps)));
    res.json({ ok: true, token, expiresAtMs });
  });

  app.post('/api/beta/logout', (req, res) => {
    const isHttps =
      req.secure || req.headers['x-forwarded-proto'] === 'https' || resolvedConfig.NODE_ENV === 'production';
    res.setHeader('Set-Cookie', betaAccess.buildClearCookieHeader(Boolean(isHttps)));
    res.json({ ok: true });
  });

  app.get('/api/auctioneer/capabilities', requireBetaHttp, (_req, res) => {
    res.json(auctioneerService.getCapabilities());
  });

  app.post('/api/auctioneer/commentary', requireBetaHttp, async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!rateLimiter.allow(`http:comm:${ip}`, 90, 60_000)) {
      res.status(429).json({ error: 'Rate limit exceeded for commentary requests.' });
      return;
    }
    const parsed = CommentaryRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid commentary request payload.' });
      return;
    }
    const response = await auctioneerService.generateCommentary(parsed.data);
    res.json(response);
  });

  // Cached CORS-safe image proxy strictly allowlisted to Wikimedia Commons player photos
  app.get('/api/player-photo', requireBetaHttp, async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!rateLimiter.allow(`http:photo:${ip}`, 240, 60_000)) {
      res.status(429).send('Rate limit exceeded');
      return;
    }
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
    } catch {
      res.status(400).send('Invalid url');
      return;
    }
    if (
      parsedUrl.protocol !== 'https:' ||
      (parsedUrl.hostname !== 'commons.wikimedia.org' && parsedUrl.hostname !== 'upload.wikimedia.org')
    ) {
      res.status(403).send('Disallowed image host');
      return;
    }

    const cached = photoBufferCache.get(rawUrl);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(cached.data);
      return;
    }

    try {
      const upstream = await fetch(rawUrl, {
        headers: { 'User-Agent': 'AuctionArena3D/1.0' },
      });
      if (!upstream.ok) {
        res.status(upstream.status).send('Upstream error');
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/')) {
        res.status(415).send('Unsupported content type');
        return;
      }
      const data = Buffer.from(await upstream.arrayBuffer());
      if (photoBufferCache.size >= 400) {
        const firstKey = photoBufferCache.keys().next().value;
        if (firstKey) photoBufferCache.delete(firstKey);
      }
      photoBufferCache.set(rawUrl, { contentType, data });
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(data);
    } catch {
      res.status(502).send('Failed to fetch photo');
    }
  });

  io.on('connection', (socket) => {
    const safeAck = <T>(ack: ((res: T) => void) | undefined, val: T) => {
      if (typeof ack === 'function') ack(val);
    };

    socket.on('room:create', (rawPayload, ack) => {
      if (!rateLimiter.allow(`sock:create:${socket.id}`, 8, 60_000)) {
        safeAck(ack, { ok: false, code: 'RATE_LIMITED', message: 'Too many room creation attempts. Wait a moment.' });
        return;
      }
      const parsed = CreateRoomSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, { ok: false, code: 'VALIDATION_ERROR', message: 'Invalid room creation payload.' });
        return;
      }
      const result = roomManager.createRoom(socket.id, parsed.data);
      if (result.ok) {
        void socket.join(result.snapshot.roomId);
      }
      safeAck(ack, result);
    });

    socket.on('room:join', (rawPayload, ack) => {
      const clientIp = socket.handshake.address || socket.id;
      if (!rateLimiter.allow(`sock:join:${clientIp}`, 20, 60_000)) {
        safeAck(ack, { ok: false, code: 'RATE_LIMITED', message: 'Too many join attempts. Please wait a minute.' });
        return;
      }
      const parsed = JoinRoomSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, { ok: false, code: 'VALIDATION_ERROR', message: 'Invalid join room payload.' });
        return;
      }
      const result = roomManager.joinRoom(socket.id, parsed.data);
      if (result.ok) {
        void socket.join(result.snapshot.roomId);
      }
      safeAck(ack, result);
    });

    socket.on('room:set_ready', ({ roomId, ready }, ack) => {
      safeAck(ack, roomManager.setReady(socket.id, roomId, Boolean(ready)));
    });

    socket.on('room:begin_draw', ({ roomId }, ack) => {
      safeAck(ack, roomManager.beginDraw(socket.id, roomId));
    });

    socket.on('mystery:select_box', ({ roomId, boxIndex }, ack) => {
      safeAck(ack, roomManager.selectMysteryBox(socket.id, roomId, Number(boxIndex)));
    });

    socket.on('room:advance_phase', ({ roomId }, ack) => {
      safeAck(ack, roomManager.advancePhase(socket.id, roomId));
    });

    socket.on('room:skip_ceremony', ({ roomId }, ack) => {
      safeAck(ack, roomManager.skipCeremony(socket.id, roomId));
    });

    socket.on('room:start', ({ roomId }, ack) => {
      safeAck(ack, roomManager.startAuction(socket.id, roomId));
    });

    socket.on('room:next_lot', ({ roomId }, ack) => {
      safeAck(ack, roomManager.nextLot(socket.id, roomId));
    });

    socket.on('room:toggle_pause', ({ roomId }, ack) => {
      safeAck(ack, roomManager.togglePause(socket.id, roomId));
    });

    socket.on('bid:place', (rawPayload, ack) => {
      if (!rateLimiter.allow(`sock:bid:${socket.id}`, 30, 10_000)) {
        safeAck(ack, { ok: false, code: 'RATE_LIMITED', message: 'Bidding too rapidly.' });
        return;
      }
      const parsed = PlaceBidSchema.safeParse(rawPayload);
      if (!parsed.success) {
        safeAck(ack, { ok: false, code: 'VALIDATION_ERROR', message: 'Invalid bid payload.' });
        return;
      }
      safeAck(ack, roomManager.placeBid(socket.id, parsed.data));
    });

    socket.on('watchlist:toggle', (rawPayload, ack) => {
      if (!rawPayload?.roomId || !rawPayload?.playerId) {
        safeAck(ack, { ok: false, code: 'VALIDATION_ERROR', message: 'Invalid watchlist payload.' });
        return;
      }
      safeAck(ack, roomManager.toggleWatchlist(socket.id, rawPayload.roomId, rawPayload.playerId));
    });

    socket.on('room:end_auction', (rawPayload, ack) => {
      const mode = rawPayload?.mode === 'squad_completion_round' ? 'squad_completion_round' : 'end_now';
      if (!rawPayload?.roomId) {
        safeAck(ack, { ok: false, code: 'VALIDATION_ERROR', message: 'Invalid roomId.' });
        return;
      }
      safeAck(ack, roomManager.endAuctionEarly(socket.id, rawPayload.roomId, mode));
    });

    socket.on('room:proceed_to_finalization', (rawPayload, ack) => {
      if (!rawPayload?.roomId) {
        safeAck(ack, { ok: false, code: 'VALIDATION_ERROR', message: 'Invalid roomId.' });
        return;
      }
      safeAck(ack, roomManager.proceedToFinalization(socket.id, rawPayload.roomId));
    });

    socket.on('lineup:update', (rawPayload, ack) => {
      if (!rateLimiter.allow(`sock:lineup:${socket.id}`, 40, 10_000)) {
        safeAck(ack, { ok: false, code: 'RATE_LIMITED', message: 'Too many lineup updates.' });
        return;
      }
      const parsed = LineupInputSchema.safeParse(rawPayload?.lineup);
      if (!rawPayload?.roomId || typeof rawPayload.slotIndex !== 'number' || !parsed.success) {
        safeAck(ack, { ok: false, code: 'VALIDATION_ERROR', message: 'Invalid lineup update payload.' });
        return;
      }
      safeAck(ack, roomManager.updateLineup(socket.id, rawPayload.roomId, rawPayload.slotIndex, parsed.data));
    });

    socket.on('lineup:lock', (rawPayload, ack) => {
      const parsed = LineupInputSchema.safeParse(rawPayload?.lineup);
      if (!rawPayload?.roomId || typeof rawPayload.slotIndex !== 'number' || !parsed.success) {
        safeAck(ack, { ok: false, code: 'VALIDATION_ERROR', message: 'Invalid lineup lock payload.' });
        return;
      }
      safeAck(ack, roomManager.lockLineup(socket.id, rawPayload.roomId, rawPayload.slotIndex, parsed.data));
    });

    socket.on('lineup:finalize_all', (rawPayload, ack) => {
      if (!rawPayload?.roomId) {
        safeAck(ack, { ok: false, code: 'VALIDATION_ERROR', message: 'Invalid roomId.' });
        return;
      }
      safeAck(ack, roomManager.finalizeAllLineups(socket.id, rawPayload.roomId));
    });

    socket.on('disconnect', () => {
      rateLimiter.clearKeyPrefix(`sock:${socket.id}`);
      roomManager.handleDisconnect(socket.id);
    });
  });

  if (serveStaticClient && resolvedDistDir) {
    app.use('/assets/logos', (_req, res, next) => {
      if (!resolvedConfig.OFFICIAL_LOGOS_ENABLED) {
        res.status(404).send('Official team logos disabled');
        return;
      }
      next();
    });

    app.use(['/assets/models', '/assets/logos', '/assets/audio'], requireBetaHttp);

    app.use(
      express.static(resolvedDistDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const lower = filePath.toLowerCase();
          if (lower.endsWith('.glb')) {
            res.setHeader('Content-Type', 'model/gltf-binary');
          }
          if (lower.includes(`${path.sep}assets${path.sep}`) && /-[a-zA-Z0-9_-]{6,}\.(js|css)$/.test(lower)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (
            lower.endsWith('.glb') ||
            lower.endsWith('.png') ||
            lower.endsWith('.webp') ||
            lower.endsWith('.svg') ||
            lower.endsWith('.mp3') ||
            lower.endsWith('.wav')
          ) {
            res.setHeader(
              'Cache-Control',
              betaAccess.isEnabled() ? 'private, max-age=3600' : 'public, max-age=86400'
            );
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );

    const distIndexHtml = path.join(resolvedDistDir, 'index.html');
    app.get('*', (req, res) => {
      if (
        req.path.startsWith('/api/') ||
        req.path.startsWith('/socket.io') ||
        req.path === '/health' ||
        /\.[a-z0-9]{2,8}$/i.test(req.path)
      ) {
        res.status(404).send('Not found');
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(distIndexHtml);
    });
  }

  return { app, httpServer, io, roomManager };
}

const isEntrypoint = import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` ||
  process.argv[1]?.endsWith('index.ts') ||
  process.argv[1]?.endsWith('index.js');

if (isEntrypoint) {
  const startServer = async () => {
    const config = loadConfig();
    const repository = await SqliteRoomRepository.create({
      dataDir: config.DATA_DIR,
      supabaseUrl: config.SUPABASE_URL,
      supabaseKey: config.SUPABASE_SERVICE_ROLE_KEY,
    });
    const { httpServer, roomManager } = createAuctionServer(
      config.CLIENT_ORIGIN,
      config,
      repository
    );
    httpServer.listen(config.PORT, config.HOST, () => {
      console.log(
        `[AuctionArena3D Server] Listening on http://${config.HOST}:${config.PORT} (env=${config.NODE_ENV}, dataDir=${config.DATA_DIR}, persistence=sqlite)`
      );
    });

    const shutdown = () => {
      roomManager.stopLoop();
      httpServer.close(() => process.exit(0));
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  };
  void startServer();
}
