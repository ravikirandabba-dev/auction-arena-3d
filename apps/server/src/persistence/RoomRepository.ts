import fs from 'node:fs';
import path from 'node:path';
import type { RoomPhase, RoomStatus } from '@auction-arena/shared';

export interface PersistedRoomRecord {
  roomId: string;
  inviteCode: string;
  roomName: string;
  phase: RoomPhase;
  status: RoomStatus;
  stateJson: string;
  updatedAtMs: number;
}

export interface RoomRepository {
  saveRoom(record: PersistedRoomRecord): void;
  appendAuditEvent(roomId: string, eventType: string, payload: unknown, nowMs?: number): void;
  loadAllRooms(): PersistedRoomRecord[];
  close(): void;
}

/**
 * SQLite-backed repository using Node's built-in `node:sqlite` (`DatabaseSync`),
 * mirroring the relational auction tables while persisting full authoritative
 * room checkpoints so rooms, squads, lineups, and final results survive server restarts.
 */
export class SqliteRoomRepository implements RoomRepository {
  private readonly dbPath: string;
  private db: {
    exec(sql: string): void;
    prepare(sql: string): {
      run(...params: unknown[]): void;
      all(...params: unknown[]): Array<Record<string, unknown>>;
    };
    close(): void;
  } | null = null;
  private readonly supabaseUrl: string;
  private readonly supabaseKey: string;

  private constructor(
    dbPath: string,
    db: NonNullable<SqliteRoomRepository['db']>,
    supabaseUrl = '',
    supabaseKey = ''
  ) {
    this.dbPath = dbPath;
    this.db = db;
    this.supabaseUrl = supabaseUrl.trim().replace(/\/+$/, '');
    this.supabaseKey = supabaseKey.trim();

    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS auction_room_checkpoints (
        room_id TEXT PRIMARY KEY,
        invite_code TEXT NOT NULL UNIQUE,
        room_name TEXT NOT NULL,
        phase TEXT NOT NULL,
        status TEXT NOT NULL,
        state_json TEXT NOT NULL,
        updated_at_ms INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS room_audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_id TEXT NOT NULL,
        event_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at_ms INTEGER NOT NULL
      );
    `);
  }

  public static async create(options: {
    dataDir: string;
    supabaseUrl?: string;
    supabaseKey?: string;
  }): Promise<RoomRepository> {
    fs.mkdirSync(options.dataDir, { recursive: true });
    const dbPath = path.join(options.dataDir, 'auction_arena.db');

    try {
      const sqliteMod = (await import('node:sqlite')) as unknown as {
        DatabaseSync: new (file: string) => NonNullable<SqliteRoomRepository['db']>;
      };
      const db = new sqliteMod.DatabaseSync(dbPath);
      return new SqliteRoomRepository(dbPath, db, options.supabaseUrl, options.supabaseKey);
    } catch {
      return new JsonFileRoomRepository(path.join(options.dataDir, 'rooms-checkpoints.json'));
    }
  }

  public saveRoom(record: PersistedRoomRecord): void {
    if (!this.db) return;
    const stmt = this.db.prepare(`
      INSERT INTO auction_room_checkpoints (room_id, invite_code, room_name, phase, status, state_json, updated_at_ms)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(room_id) DO UPDATE SET
        invite_code = excluded.invite_code,
        room_name = excluded.room_name,
        phase = excluded.phase,
        status = excluded.status,
        state_json = excluded.state_json,
        updated_at_ms = excluded.updated_at_ms
    `);
    stmt.run(
      record.roomId,
      record.inviteCode,
      record.roomName,
      record.phase,
      record.status,
      record.stateJson,
      record.updatedAtMs
    );

    // Optional best-effort Supabase mirror when explicitly configured on backend
    if (this.supabaseUrl && this.supabaseKey) {
      void fetch(`${this.supabaseUrl}/rest/v1/auction_room_checkpoints`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: this.supabaseKey,
          Authorization: `Bearer ${this.supabaseKey}`,
          Prefer: 'resolution=merge-duplicates',
        },
        body: JSON.stringify({
          room_id: record.roomId,
          invite_code: record.inviteCode,
          room_name: record.roomName,
          phase: record.phase,
          status: record.status,
          state_json: record.stateJson,
          updated_at_ms: record.updatedAtMs,
        }),
      }).catch(() => {});
    }
  }

  public appendAuditEvent(
    roomId: string,
    eventType: string,
    payload: unknown,
    nowMs = Date.now()
  ): void {
    if (!this.db) return;
    const stmt = this.db.prepare(`
      INSERT INTO room_audit_log (room_id, event_type, payload_json, created_at_ms)
      VALUES (?, ?, ?, ?)
    `);
    stmt.run(roomId, eventType, JSON.stringify(payload ?? {}), nowMs);
  }

  public loadAllRooms(): PersistedRoomRecord[] {
    if (!this.db) return [];
    const rows = this.db
      .prepare(
        'SELECT room_id, invite_code, room_name, phase, status, state_json, updated_at_ms FROM auction_room_checkpoints ORDER BY updated_at_ms DESC LIMIT 200'
      )
      .all();

    return rows.map((r) => ({
      roomId: String(r.room_id),
      inviteCode: String(r.invite_code),
      roomName: String(r.room_name),
      phase: String(r.phase) as RoomPhase,
      status: String(r.status) as RoomStatus,
      stateJson: String(r.state_json),
      updatedAtMs: Number(r.updated_at_ms),
    }));
  }

  public close(): void {
    if (this.db) {
      try {
        this.db.close();
      } catch {
        // Ignore close error
      }
      this.db = null;
    }
  }
}

export class JsonFileRoomRepository implements RoomRepository {
  private readonly records = new Map<string, PersistedRoomRecord>();

  constructor(private readonly filePath: string) {
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8')) as PersistedRoomRecord[];
        for (const r of parsed) {
          this.records.set(r.roomId, r);
        }
      } catch {
        // Ignore corrupted checkpoint file
      }
    }
  }

  public saveRoom(record: PersistedRoomRecord): void {
    this.records.set(record.roomId, record);
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(Array.from(this.records.values())));
    fs.renameSync(tmp, this.filePath);
  }

  public appendAuditEvent(): void {
    // Checkpoint file stores full authoritative history
  }

  public loadAllRooms(): PersistedRoomRecord[] {
    return Array.from(this.records.values());
  }

  public close(): void {
    // Nothing to close
  }
}

export class InMemoryRoomRepository implements RoomRepository {
  private readonly records = new Map<string, PersistedRoomRecord>();

  public saveRoom(record: PersistedRoomRecord): void {
    this.records.set(record.roomId, record);
  }

  public appendAuditEvent(): void {
    // Ephemeral test mode
  }

  public loadAllRooms(): PersistedRoomRecord[] {
    return Array.from(this.records.values());
  }

  public close(): void {
    // Nothing to close
  }
}
