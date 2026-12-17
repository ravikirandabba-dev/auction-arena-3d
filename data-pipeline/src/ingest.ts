import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizePlayerName, parseCsv } from './csv.js';
import {
  MANUAL_PLAYER_RATING_OVERRIDES,
  MANUAL_PLAYER_ROLE_OVERRIDES,
} from './manualRatingOverrides.js';
import {
  computeFullPlayerRatings,
  type BowlingCat,
  type RoleCode,
  type StatLine,
} from './ratings.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const RAW_DIR = path.join(ROOT, 'data-pipeline/raw');
const OUT_DIR = path.join(ROOT, 'data-pipeline/output');
const SHARED_DATA_FILE = path.join(ROOT, 'packages/shared/src/data/iplPlayers2016_2026.json');

const TEAM_NAME_MAP: Record<string, string> = {
  'mumbai indians': 'MI',
  mi: 'MI',
  'chennai super kings': 'CSK',
  csk: 'CSK',
  'royal challengers bangalore': 'RCB',
  'royal challengers bengaluru': 'RCB',
  rcb: 'RCB',
  'kolkata knight riders': 'KKR',
  kkr: 'KKR',
  'delhi capitals': 'DC',
  'delhi daredevils': 'DC',
  dc: 'DC',
  dd: 'DC',
  'sunrisers hyderabad': 'SRH',
  srh: 'SRH',
  'rajasthan royals': 'RR',
  rr: 'RR',
  'punjab kings': 'PBKS',
  'kings xi punjab': 'PBKS',
  pbks: 'PBKS',
  kxip: 'PBKS',
  'lucknow super giants': 'LSG',
  lsg: 'LSG',
  'gujarat titans': 'GT',
  gt: 'GT',
  'gujarat lions': 'GL',
  gl: 'GL',
  'rising pune supergiant': 'RPS',
  'rising pune supergiants': 'RPS',
  rps: 'RPS',
};

function normalizeTeam(raw: string | undefined): string | null {
  if (!raw) return null;
  const k = raw.trim().toLowerCase();
  if (!k || k === '-' || k === 'unsold' || k === 'na' || k === 'n/a') return null;
  return TEAM_NAME_MAP[k] ?? raw.trim().toUpperCase().slice(0, 6);
}

function emptyStatLine(): StatLine {
  return {
    matches: 0,
    innings: 0,
    runs: 0,
    ballsFaced: 0,
    notOuts: 0,
    highestScore: 0,
    highestScoreNotOut: false,
    hundreds: 0,
    fifties: 0,
    fours: 0,
    sixes: 0,
    wickets: 0,
    ballsBowled: 0,
    runsConceded: 0,
    catches: 0,
    stumpings: 0,
  };
}

interface AuctionRecord {
  year: number;
  status: 'sold' | 'retained' | 'unsold' | 'unknown';
  team: string | null;
  priceLakhs: number | null;
  basePriceLakhs: number | null;
  source: string;
}

interface WorkingPlayer {
  id: string;
  cricsheetId: string | null;
  cricinfoId: string | null;
  fullName: string;
  shortName: string;
  aliases: Set<string>;
  dateOfBirth: string | null;
  nationality: string | null;
  cappedStatus: 'capped' | 'uncapped' | 'unknown';
  explicitRole: RoleCode | null;
  battingStyle: string | null;
  bowlingStyle: string | null;
  photoUrl: string | null;
  seasonsPlayed: Set<number>;
  franchises: Set<string>;
  career: StatLine;
  bestBowlWkts: number;
  bestBowlRuns: number;
  seasonMap: Map<number, StatLine>;
  seasonTeamMap: Map<number, string>;
  seasonBestBowl: Map<number, { w: number; r: number }>;
  historicalAuctions: AuctionRecord[];
  sources: Set<string>;
}

function parsePriceLakhs(raw: string | undefined, unitHint: 'lakh' | 'crore' | 'auto'): number | null {
  if (!raw) return null;
  const s = raw.replace(/[₹,\s]/g, '').trim().toLowerCase();
  if (!s || s === '-' || s === 'unsold' || s === 'na' || s === 'n/a') return null;
  const num = Number.parseFloat(s.replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num) || num <= 0) return null;

  if (unitHint === 'lakh' || s.includes('lakh') || s.endsWith('l')) {
    return Math.round(num);
  }
  if (unitHint === 'crore' || s.includes('cr')) {
    return Math.round(num * 100);
  }
  // Auto heuristic: values <= 40 with decimals or in Cr columns are Crores; >= 200 are rupees or lakhs
  if (num > 100000) return Math.round(num / 100000); // raw INR rupees -> Lakhs
  if (num <= 35) return Math.round(num * 100); // Crores -> Lakhs
  return Math.round(num); // Already Lakhs
}

function mapExplicitRole(raw: string | undefined): RoleCode | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s.includes('wicket') || s === 'wk' || s.includes('keeper')) return 'WK';
  if (s.includes('all') || s === 'ar') return 'AR';
  if (s.includes('bowl')) return 'BOWL';
  if (s.includes('bat')) return 'BAT';
  return null;
}

function inferBowlingCategory(bowlingStyle: string | null, role: RoleCode): BowlingCat {
  if (!bowlingStyle) return role === 'BOWL' || role === 'AR' ? 'unknown' : 'none';
  const s = bowlingStyle.toLowerCase();
  if (s === 'not recorded') return role === 'BOWL' || role === 'AR' ? 'unknown' : 'none';
  if (s.includes('wicket')) return 'none';
  if (s.includes('spin') || s.includes('orthodox') || s.includes('break') || s.includes('googly') || s.includes('chinaman') || s.includes('slow')) {
    return 'spin';
  }
  if (s.includes('fast') || s.includes('medium') || s.includes('seam') || s.includes('pace')) {
    return 'fast';
  }
  return role === 'BOWL' || role === 'AR' ? 'unknown' : 'none';
}

function normalizeDob(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2]!.padStart(2, '0')}-${dmyMatch[1]!.padStart(2, '0')}`;
  }
  return null;
}

function computeAge(dob: string | null): number | null {
  if (!dob) return null;
  const birth = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(birth.getTime())) return null;
  const ref = new Date('2026-12-16T00:00:00Z');
  let age = ref.getUTCFullYear() - birth.getUTCFullYear();
  const m = ref.getUTCMonth() - birth.getUTCMonth();
  if (m < 0 || (m === 0 && ref.getUTCDate() < birth.getUTCDate())) {
    age--;
  }
  return age > 10 && age < 65 ? age : null;
}

function inferCapped(raw: string | undefined): 'capped' | 'uncapped' | 'unknown' {
  if (!raw) return 'unknown';
  const s = raw.trim().toLowerCase();
  if (s === 'c' || s === 'capped') return 'capped';
  if (s === 'u' || s === 'uncapped') return 'uncapped';
  return 'unknown';
}

async function fetchWikidataByCricinfoIds(
  cricinfoIds: string[]
): Promise<Map<string, { label?: string; dob?: string; country?: string; bat?: string; bowl?: string; image?: string }>> {
  const cachePath = path.join(RAW_DIR, 'wikidata_cache.json');
  const result = new Map<
    string,
    { label?: string; dob?: string; country?: string; bat?: string; bowl?: string; image?: string }
  >();

  if (fs.existsSync(cachePath)) {
    const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as Record<string, any>;
    for (const [k, v] of Object.entries(cached)) {
      result.set(k, v);
    }
  }

  const missing = cricinfoIds.filter((id) => id && !result.has(id));
  console.log(`Wikidata cache has ${result.size} entries; fetching ${missing.length} remaining IDs...`);

  const batchSize = 90;
  for (let i = 0; i < missing.length; i += batchSize) {
    const batch = missing.slice(i, i + batchSize);
    const values = batch.map((id) => `"${id}"`).join(' ');
    const query = `
      SELECT ?cricinfo ?itemLabel ?dob ?countryLabel ?batLabel ?bowlLabel ?image WHERE {
        VALUES ?cricinfo { ${values} }
        ?item wdt:P2697 ?cricinfo .
        OPTIONAL { ?item wdt:P569 ?dob . }
        OPTIONAL { ?item wdt:P27 ?country . }
        OPTIONAL { ?item wdt:P423 ?bat . }
        OPTIONAL { ?item wdt:P741 ?bowl . }
        OPTIONAL { ?item wdt:P18 ?image . }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
      }
    `;
    try {
      const resp = await fetch('https://query.wikidata.org/sparql?format=json', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': 'AuctionArena3D/1.0',
        },
        body: `query=${encodeURIComponent(query)}`,
      });
      if (!resp.ok) {
        console.warn(`Wikidata batch ${i} HTTP ${resp.status}`);
        continue;
      }
      const data = (await resp.json()) as { results?: { bindings?: Array<Record<string, { value: string }>> } };
      for (const b of data.results?.bindings ?? []) {
        const cid = b.cricinfo?.value;
        if (!cid) continue;
        const existing = result.get(cid) ?? {};
        const label = b.itemLabel?.value;
        const cleanLabel = label && !/^Q\d+$/.test(label) ? label : existing.label;
        const rawImage = b.image?.value;
        const httpsThumb = rawImage
          ? rawImage.replace(/^http:\/\//, 'https://') + (rawImage.includes('?') ? '' : '?width=420')
          : existing.image;

        result.set(cid, {
          label: cleanLabel,
          dob: b.dob?.value?.slice(0, 10) ?? existing.dob,
          country: b.countryLabel?.value ?? existing.country,
          bat: b.batLabel?.value ?? existing.bat,
          bowl: b.bowlLabel?.value ?? existing.bowl,
          image: httpsThumb,
        });
      }
      // Mark queried-but-empty IDs so re-runs don't re-query
      for (const id of batch) {
        if (!result.has(id)) result.set(id, {});
      }
    } catch (err) {
      console.warn(`Wikidata batch ${i} failed:`, (err as Error).message);
    }
  }

  fs.writeFileSync(cachePath, JSON.stringify(Object.fromEntries(result.entries()), null, 2));
  return result;
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(SHARED_DATA_FILE), { recursive: true });

  // 1. Load Cricsheet people.csv
  const peopleCsv = parseCsv(fs.readFileSync(path.join(RAW_DIR, 'people.csv'), 'utf8'));
  const cricsheetPeople = new Map<string, { name: string; uniqueName: string; cricinfo: string | null }>();
  const cricsheetByNormName = new Map<string, string>();
  for (const row of peopleCsv) {
    const id = row.identifier;
    if (!id) continue;
    const name = row.name || row.unique_name || id;
    const uniqueName = row.unique_name || name;
    const cricinfo = row.key_cricinfo || row.key_cricinfo_2 || null;
    cricsheetPeople.set(id, { name, uniqueName, cricinfo: cricinfo || null });
    cricsheetByNormName.set(normalizePlayerName(name), id);
    cricsheetByNormName.set(normalizePlayerName(uniqueName), id);
  }

  const playersById = new Map<string, WorkingPlayer>();
  const idByNormName = new Map<string, string>();
  const aliasMap = new Map<string, string>();

  // Load name aliases from outside-edge if present
  const aliasesFile = path.join(RAW_DIR, 'outside_edge/name_aliases.csv');
  if (fs.existsSync(aliasesFile)) {
    for (const row of parseCsv(fs.readFileSync(aliasesFile, 'utf8'))) {
      if (row.auction_name && row.performance_name) {
        aliasMap.set(normalizePlayerName(row.auction_name), normalizePlayerName(row.performance_name));
      }
    }
  }

  function registerAlias(alias: string, playerId: string) {
    const norm = normalizePlayerName(alias);
    if (norm && !idByNormName.has(norm)) {
      idByNormName.set(norm, playerId);
    }
  }

  function ensurePlayer(params: {
    preferredId: string;
    cricsheetId: string | null;
    cricinfoId: string | null;
    name: string;
    shortName?: string;
  }): WorkingPlayer {
    let p = playersById.get(params.preferredId);
    if (!p) {
      p = {
        id: params.preferredId,
        cricsheetId: params.cricsheetId,
        cricinfoId: params.cricinfoId,
        fullName: params.name,
        shortName: params.shortName ?? params.name,
        aliases: new Set([params.name]),
        dateOfBirth: null,
        nationality: null,
        cappedStatus: 'unknown',
        explicitRole: null,
        battingStyle: null,
        bowlingStyle: null,
        photoUrl: null,
        seasonsPlayed: new Set(),
        franchises: new Set(),
        career: emptyStatLine(),
        bestBowlWkts: 0,
        bestBowlRuns: 999,
        seasonMap: new Map(),
        seasonTeamMap: new Map(),
        seasonBestBowl: new Map(),
        historicalAuctions: [],
        sources: new Set(),
      };
      playersById.set(params.preferredId, p);
      registerAlias(params.name, params.preferredId);
      if (params.shortName) registerAlias(params.shortName, params.preferredId);
    }
    return p;
  }

  // 2. Process all Cricsheet IPL JSON matches (2016 - 2026 inclusive)
  const jsonDir = path.join(RAW_DIR, 'ipl_json');
  const matchFiles = fs.readdirSync(jsonDir).filter((f) => f.endsWith('.json'));
  const seasonMatchCounts: Record<number, number> = {};

  for (const file of matchFiles) {
    const match = JSON.parse(fs.readFileSync(path.join(jsonDir, file), 'utf8'));
    const year = Number(String(match.info?.dates?.[0] || '').slice(0, 4));
    if (year < 2016 || year > 2026) continue;

    seasonMatchCounts[year] = (seasonMatchCounts[year] || 0) + 1;

    const regPeople: Record<string, string> = match.info?.registry?.people || {};
    const teamsObj: Record<string, string[]> = match.info?.players || {};
    const matchPlayerIds = new Map<string, WorkingPlayer>();

    for (const [teamName, roster] of Object.entries(teamsObj)) {
      const teamCode = normalizeTeam(teamName) ?? teamName;
      for (const shortName of roster) {
        const cid = regPeople[shortName];
        if (!cid) continue;
        const person = cricsheetPeople.get(cid);
        const wp = ensurePlayer({
          preferredId: cid,
          cricsheetId: cid,
          cricinfoId: person?.cricinfo ?? null,
          name: person?.name ?? shortName,
          shortName,
        });
        wp.aliases.add(shortName);
        registerAlias(shortName, wp.id);
        wp.seasonsPlayed.add(year);
        wp.franchises.add(teamCode);
        wp.sources.add('Cricsheet IPL JSON');
        wp.career.matches += 1;

        let sLine = wp.seasonMap.get(year);
        if (!sLine) {
          sLine = emptyStatLine();
          wp.seasonMap.set(year, sLine);
        }
        sLine.matches += 1;
        wp.seasonTeamMap.set(year, teamCode);
        matchPlayerIds.set(shortName, wp);
      }
    }

    // Track per-match batting & bowling innings to compute HS, 50s/100s, BBI, notOuts
    const matchBat = new Map<string, { runs: number; balls: number; fours: number; sixes: number; out: boolean }>();
    const matchBowl = new Map<string, { balls: number; runs: number; wkts: number }>();

    const inningsList = Array.isArray(match.innings) ? match.innings : [];
    for (const inn of inningsList) {
      if (inn.super_over) continue;
      for (const over of inn.overs || []) {
        for (const del of over.deliveries || []) {
          const batterName = del.batter as string | undefined;
          const bowlerName = del.bowler as string | undefined;
          const nonStriker = del.non_striker as string | undefined;
          const runsBatter = Number(del.runs?.batter || 0);
          const runsTotal = Number(del.runs?.total || 0);
          const extras = del.extras || {};
          const isWide = extras.wides !== undefined;
          const isNoball = extras.noballs !== undefined;
          const isByeOrLegbye = extras.byes !== undefined || extras.legbyes !== undefined;

          if (batterName) {
            if (!matchBat.has(batterName)) {
              matchBat.set(batterName, { runs: 0, balls: 0, fours: 0, sixes: 0, out: false });
            }
            const mb = matchBat.get(batterName)!;
            mb.runs += runsBatter;
            if (!isWide) mb.balls += 1;
            if (runsBatter === 4) mb.fours += 1;
            if (runsBatter === 6) mb.sixes += 1;
          }
          if (nonStriker && !matchBat.has(nonStriker)) {
            matchBat.set(nonStriker, { runs: 0, balls: 0, fours: 0, sixes: 0, out: false });
          }

          if (bowlerName) {
            if (!matchBowl.has(bowlerName)) {
              matchBowl.set(bowlerName, { balls: 0, runs: 0, wkts: 0 });
            }
            const mw = matchBowl.get(bowlerName)!;
            if (!isWide && !isNoball) mw.balls += 1;
            if (!isByeOrLegbye) mw.runs += runsTotal;
          }

          for (const w of del.wickets || []) {
            const outPlayer = w.player_out as string | undefined;
            if (outPlayer) {
              if (!matchBat.has(outPlayer)) {
                matchBat.set(outPlayer, { runs: 0, balls: 0, fours: 0, sixes: 0, out: false });
              }
              matchBat.get(outPlayer)!.out = true;
            }
            const kind = String(w.kind || '').toLowerCase();
            if (bowlerName && ['bowled', 'caught', 'caught and bowled', 'lbw', 'stumped', 'hit wicket'].includes(kind)) {
              matchBowl.get(bowlerName)!.wkts += 1;
            }
            for (const f of w.fielders || []) {
              const fName = f.name as string | undefined;
              const wp = fName ? matchPlayerIds.get(fName) : undefined;
              if (!wp) continue;
              const sLine = wp.seasonMap.get(year)!;
              if (kind === 'caught' || kind === 'caught and bowled') {
                wp.career.catches += 1;
                sLine.catches += 1;
              } else if (kind === 'stumped') {
                wp.career.stumpings += 1;
                sLine.stumpings += 1;
              }
            }
            if (kind === 'caught and bowled' && bowlerName) {
              const wp = matchPlayerIds.get(bowlerName);
              if (wp) {
                wp.career.catches += 1;
                wp.seasonMap.get(year)!.catches += 1;
              }
            }
          }
        }
      }
    }

    for (const [bName, mb] of matchBat.entries()) {
      const wp = matchPlayerIds.get(bName);
      if (!wp) continue;
      const sLine = wp.seasonMap.get(year)!;
      for (const target of [wp.career, sLine]) {
        target.innings += 1;
        target.runs += mb.runs;
        target.ballsFaced += mb.balls;
        if (!mb.out) target.notOuts += 1;
        target.fours += mb.fours;
        target.sixes += mb.sixes;
        if (mb.runs >= 100) target.hundreds += 1;
        else if (mb.runs >= 50) target.fifties += 1;
        if (
          mb.runs > target.highestScore ||
          (mb.runs === target.highestScore && !mb.out && target.highestScoreNotOut === false)
        ) {
          target.highestScore = mb.runs;
          target.highestScoreNotOut = !mb.out;
        }
      }
    }

    for (const [wName, mw] of matchBowl.entries()) {
      const wp = matchPlayerIds.get(wName);
      if (!wp) continue;
      const sLine = wp.seasonMap.get(year)!;
      for (const target of [wp.career, sLine]) {
        target.wickets += mw.wkts;
        target.ballsBowled += mw.balls;
        target.runsConceded += mw.runs;
      }
      if (mw.wkts > wp.bestBowlWkts || (mw.wkts === wp.bestBowlWkts && mw.runs < wp.bestBowlRuns)) {
        wp.bestBowlWkts = mw.wkts;
        wp.bestBowlRuns = mw.runs;
      }
      const prevSBest = wp.seasonBestBowl.get(year) ?? { w: 0, r: 999 };
      if (mw.wkts > prevSBest.w || (mw.wkts === prevSBest.w && mw.runs < prevSBest.r)) {
        wp.seasonBestBowl.set(year, { w: mw.wkts, r: mw.runs });
      }
    }
  }

  // Build smart surname/initial resolver to match auction CSV names (e.g. "Virat Kohli") to Cricsheet names ("V Kohli")
  function resolveOrCreateAuctionPlayer(rawName: string, year: number): WorkingPlayer {
    const clean = rawName.replace(/\*+$/, '').replace(/\s+/g, ' ').trim();
    const norm = normalizePlayerName(clean);
    const aliasedNorm = aliasMap.get(norm) ?? norm;

    let id = idByNormName.get(norm) ?? idByNormName.get(aliasedNorm);
    if (!id) {
      const crId = cricsheetByNormName.get(norm) ?? cricsheetByNormName.get(aliasedNorm);
      if (crId && playersById.has(crId)) id = crId;
    }

    // Try matching "First Last" against existing "F Last" when unambiguous
    if (!id) {
      const parts = aliasedNorm.split(' ');
      if (parts.length >= 2) {
        const initialLast = `${parts[0]![0]} ${parts[parts.length - 1]}`;
        const matches: string[] = [];
        for (const p of playersById.values()) {
          for (const a of p.aliases) {
            if (normalizePlayerName(a) === initialLast) {
              matches.push(p.id);
              break;
            }
          }
        }
        if (matches.length === 1) {
          id = matches[0];
        }
      }
    }

    if (id && playersById.has(id)) {
      const existing = playersById.get(id)!;
      // Prefer longer full name over abbreviated initial name like "V Kohli"
      if (clean.length > existing.fullName.length && !clean.includes('.')) {
        existing.fullName = clean;
      }
      existing.aliases.add(clean);
      registerAlias(clean, existing.id);
      return existing;
    }

    const crFallbackId = cricsheetByNormName.get(aliasedNorm) ?? null;
    const person = crFallbackId ? cricsheetPeople.get(crFallbackId) : null;
    const stableId = crFallbackId ?? `auc-${aliasedNorm.replace(/\s+/g, '-')}`;
    const created = ensurePlayer({
      preferredId: stableId,
      cricsheetId: crFallbackId,
      cricinfoId: person?.cricinfo ?? null,
      name: clean,
    });
    created.seasonsPlayed.add(year);
    return created;
  }

  // 3. Merge Historical Auction, Retention & Unsold CSVs (2016 - 2026)
  // 3a. rixabhh_cleaned.csv (2016-2022)
  const rixabhhFile = path.join(RAW_DIR, 'auctions/rixabhh_cleaned.csv');
  if (fs.existsSync(rixabhhFile)) {
    for (const row of parseCsv(fs.readFileSync(rixabhhFile, 'utf8'))) {
      const yr = Number(row.Year);
      if (yr < 2016 || yr > 2026 || !row.Player) continue;
      const wp = resolveOrCreateAuctionPlayer(row.Player, yr);
      const team = normalizeTeam(row.Team);
      const priceLakhs = parsePriceLakhs(row.Amount_Cr || row.Amount, row.Amount_Cr ? 'crore' : 'auto');
      if (team) wp.franchises.add(team);
      if (row.Player_Origin) {
        wp.nationality = wp.nationality ?? (row.Player_Origin.toLowerCase() === 'indian' ? 'India' : 'Overseas');
      }
      wp.explicitRole = wp.explicitRole ?? mapExplicitRole(row.Role);
      wp.historicalAuctions.push({
        year: yr,
        status: team ? 'sold' : 'unsold',
        team,
        priceLakhs,
        basePriceLakhs: null,
        source: 'rixabhh/IPL-Auction-Analysis',
      });
      wp.sources.add('IPL Auction Records (2016-2022)');
    }
  }

  // 3b. auction_2021.csv
  const auc2021File = path.join(RAW_DIR, 'outside_edge/auction_2021.csv');
  if (fs.existsSync(auc2021File)) {
    for (const row of parseCsv(fs.readFileSync(auc2021File, 'utf8'))) {
      if (!row.Name) continue;
      const wp = resolveOrCreateAuctionPlayer(row.Name, 2021);
      const team = normalizeTeam(row.Team);
      const isUnsold = String(row.Status || '').toLowerCase().includes('unsold') || !team;
      wp.explicitRole = wp.explicitRole ?? mapExplicitRole(row.Role);
      if (row.Country && (!wp.nationality || wp.nationality === 'Overseas')) wp.nationality = row.Country;
      wp.historicalAuctions.push({
        year: 2021,
        status: isUnsold ? 'unsold' : 'sold',
        team,
        priceLakhs: isUnsold ? null : parsePriceLakhs(row['Final_Price(Lakh)'], 'lakh'),
        basePriceLakhs: parsePriceLakhs(row['Base_Price(Lakh)'], 'lakh'),
        source: 'outside-edge/auction_2021.csv',
      });
      wp.sources.add('IPL 2021 Auction List');
    }
  }

  // 3c. IPL_Auction_2022_FullList.csv (includes sold & unsold!)
  const auc2022File = path.join(RAW_DIR, 'outside_edge/IPL_Auction_2022_FullList.csv');
  if (fs.existsSync(auc2022File)) {
    for (const row of parseCsv(fs.readFileSync(auc2022File, 'utf8'))) {
      if (!row.Players) continue;
      const wp = resolveOrCreateAuctionPlayer(row.Players, 2022);
      const team = normalizeTeam(row.Team);
      const isUnsold = !team || String(row.Bid || '').toLowerCase().includes('unsold');
      if (row.Country && (!wp.nationality || wp.nationality === 'Overseas')) wp.nationality = row.Country;
      if (team) wp.franchises.add(team);
      wp.explicitRole = wp.explicitRole ?? mapExplicitRole(row.Specialism);
      if (row['Batting Style']) wp.battingStyle = wp.battingStyle ?? row['Batting Style'];
      if (row['Bowling Style']) wp.bowlingStyle = wp.bowlingStyle ?? row['Bowling Style'];
      const cap = inferCapped(row['C/U/A']);
      if (cap !== 'unknown') wp.cappedStatus = cap;
      wp.historicalAuctions.push({
        year: 2022,
        status: isUnsold ? 'unsold' : 'sold',
        team,
        priceLakhs: isUnsold ? null : parsePriceLakhs(row['Price Paid'], 'lakh'),
        basePriceLakhs: parsePriceLakhs(row['Reserve Price Rs Lakh'], 'lakh'),
        source: 'outside-edge/IPL_Auction_2022_FullList.csv',
      });
      wp.sources.add('IPL 2022 Mega Auction List');
    }
  }

  // 3d. IPL_2023_Auction_Sold.csv (407-player full 2023 auction pool)
  const auc2023File = path.join(RAW_DIR, 'outside_edge/IPL_2023_Auction_Sold.csv');
  if (fs.existsSync(auc2023File)) {
    for (const row of parseCsv(fs.readFileSync(auc2023File, 'utf8'))) {
      const fullName = [row['First Name'], row.Surname].filter(Boolean).join(' ').trim();
      if (!fullName) continue;
      const wp = resolveOrCreateAuctionPlayer(fullName, 2023);
      const team = normalizeTeam(row.TEAM);
      const isUnsold = !team || String(row.Auction_Price || '').toLowerCase().includes('unsold');
      if (row.Country && (!wp.nationality || wp.nationality === 'Overseas')) wp.nationality = row.Country;
      const dob = normalizeDob(row.DOB);
      if (dob) wp.dateOfBirth = wp.dateOfBirth ?? dob;
      if (team) wp.franchises.add(team);
      wp.explicitRole = wp.explicitRole ?? mapExplicitRole(row.Specialism);
      if (row.Batting_Style) wp.battingStyle = wp.battingStyle ?? row.Batting_Style;
      if (row.Bowling_Style) wp.bowlingStyle = wp.bowlingStyle ?? row.Bowling_Style;
      const cap = inferCapped(row['C/U/A']);
      if (cap !== 'unknown') wp.cappedStatus = cap;
      wp.historicalAuctions.push({
        year: 2023,
        status: isUnsold ? 'unsold' : 'sold',
        team,
        priceLakhs: isUnsold ? null : parsePriceLakhs(row.Auction_Price, 'lakh'),
        basePriceLakhs: parsePriceLakhs(row.Reserve_Price, 'lakh'),
        source: 'outside-edge/IPL_2023_Auction_Sold.csv',
      });
      wp.sources.add('IPL 2023 Auction Pool');
    }
  }

  // 3e. abhi_2024.csv (2024 sold players)
  const auc2024File = path.join(RAW_DIR, 'auctions/abhi_2024.csv');
  if (fs.existsSync(auc2024File)) {
    for (const row of parseCsv(fs.readFileSync(auc2024File, 'utf8'))) {
      if (!row.PLAYERS) continue;
      const wp = resolveOrCreateAuctionPlayer(row.PLAYERS, 2024);
      const team = normalizeTeam(row.TEAM);
      if (team) wp.franchises.add(team);
      if (row.NATIONALITY && (!wp.nationality || wp.nationality === 'Overseas')) wp.nationality = row.NATIONALITY;
      wp.explicitRole = wp.explicitRole ?? mapExplicitRole(row.TYPE);
      wp.historicalAuctions.push({
        year: 2024,
        status: team ? 'sold' : 'unsold',
        team,
        priceLakhs: parsePriceLakhs(row.PRICE, 'auto'),
        basePriceLakhs: null,
        source: 'abhi227070/IPL-2024',
      });
      wp.sources.add('IPL 2024 Auction Records');
    }
  }

  // 3f. ipl_2025_auction_players.csv (2025 mega auction + retentions + unsold)
  const auc2025File = path.join(RAW_DIR, 'auctions/ipl_2025_auction_players.csv');
  if (fs.existsSync(auc2025File)) {
    for (const row of parseCsv(fs.readFileSync(auc2025File, 'utf8'))) {
      if (!row.Players) continue;
      const wp = resolveOrCreateAuctionPlayer(row.Players, 2025);
      const team = normalizeTeam(row.Team);
      const soldRaw = String(row.Sold || '').trim();
      const baseRaw = String(row.Base || '').trim();
      const isRetained = baseRaw === '-' && Boolean(team) && soldRaw !== 'Unsold';
      const isUnsold = !team || soldRaw.toLowerCase() === 'unsold' || soldRaw === '-';
      if (team) wp.franchises.add(team);
      wp.explicitRole = wp.explicitRole ?? mapExplicitRole(row.Type);
      wp.historicalAuctions.push({
        year: 2025,
        status: isRetained ? 'retained' : isUnsold ? 'unsold' : 'sold',
        team,
        priceLakhs: isUnsold ? null : parsePriceLakhs(soldRaw, 'crore'),
        basePriceLakhs: parsePriceLakhs(baseRaw, 'crore'),
        source: 'Shrutiijoshi/IPL-Auction-2025',
      });
      wp.sources.add('IPL 2025 Mega Auction List');
    }
  }

  // 3g. auction_2026.csv & retained_players.csv
  const auc2026File = path.join(RAW_DIR, 'outside_edge/auction_2026.csv');
  if (fs.existsSync(auc2026File)) {
    for (const row of parseCsv(fs.readFileSync(auc2026File, 'utf8'))) {
      if (!row.player_name) continue;
      const wp = resolveOrCreateAuctionPlayer(row.player_name, 2026);
      const team = normalizeTeam(row.team);
      if (team) wp.franchises.add(team);
      if (row.nationality) wp.nationality = wp.nationality ?? row.nationality;
      wp.explicitRole = wp.explicitRole ?? mapExplicitRole(row.role);
      const statusStr = String(row.status || '').toLowerCase();
      wp.historicalAuctions.push({
        year: 2026,
        status: statusStr.includes('unsold') ? 'unsold' : statusStr.includes('retain') ? 'retained' : 'sold',
        team,
        priceLakhs: parsePriceLakhs(row.final_price_lakh, 'lakh'),
        basePriceLakhs: null,
        source: 'outside-edge/auction_2026.csv',
      });
      wp.sources.add('IPL 2026 Auction Records');
    }
  }

  const retFile = path.join(RAW_DIR, 'outside_edge/retained_players.csv');
  if (fs.existsSync(retFile)) {
    for (const row of parseCsv(fs.readFileSync(retFile, 'utf8'))) {
      const yr = Number(row.year);
      if (yr < 2016 || yr > 2026 || !row.player_name) continue;
      const wp = resolveOrCreateAuctionPlayer(row.player_name, yr);
      const team = normalizeTeam(row.team);
      if (team) wp.franchises.add(team);
      wp.historicalAuctions.push({
        year: yr,
        status: 'retained',
        team,
        priceLakhs: parsePriceLakhs(row.retention_price_lakh, 'lakh'),
        basePriceLakhs: null,
        source: 'outside-edge/retained_players.csv',
      });
      wp.sources.add('IPL Retained Players Records');
    }
  }

  // 4. Enrich Bio, Nationality, Batting/Bowling Style & Licensed Photos from Wikidata SPARQL (P2697)
  const cricinfoIds = Array.from(playersById.values())
    .map((p) => p.cricinfoId)
    .filter((id): id is string => Boolean(id));
  const wikiMap = await fetchWikidataByCricinfoIds(cricinfoIds);

  for (const wp of playersById.values()) {
    const wiki = wp.cricinfoId ? wikiMap.get(wp.cricinfoId) : undefined;
    if (wiki) {
      if (wiki.label && (wp.fullName.length <= 4 || /^[A-Z]{1,2}\s/.test(wp.fullName))) {
        wp.fullName = wiki.label;
      }
      if (wiki.dob && !wp.dateOfBirth) wp.dateOfBirth = wiki.dob;
      if (wiki.country && (!wp.nationality || wp.nationality === 'Overseas')) {
        wp.nationality = wiki.country;
      }
      if (wiki.bat && !wp.battingStyle) wp.battingStyle = wiki.bat;
      if (wiki.bowl && !wp.bowlingStyle) wp.bowlingStyle = wiki.bowl;
      if (wiki.image && !wp.photoUrl) wp.photoUrl = wiki.image;
      if (wiki.country || wiki.dob || wiki.image) wp.sources.add('Wikidata / Wikimedia Commons');
    }
  }

  // 5. Finalize Roles, Career Stats, Season Stats, Ratings, Fantasy Base Prices & Auction Sets
  const outputPlayers = Array.from(playersById.values()).map((wp) => {
    // Infer role cleanly; verified match stumpings (>= 2) or dual batting/bowling thresholds
    // override noisy CSV role tags, and persistent manual role overrides win unconditionally.
    const manualRole = MANUAL_PLAYER_ROLE_OVERRIDES[wp.id];
    let role: RoleCode = wp.explicitRole ?? 'BAT';
    if (manualRole) {
      role = manualRole.role;
    } else if (!wp.explicitRole) {
      if (wp.career.stumpings > 0) {
        role = 'WK';
      } else if (wp.career.ballsBowled >= 120 && wp.career.runs >= 180) {
        role = 'AR';
      } else if (wp.career.ballsBowled >= 60 && wp.career.runs < wp.career.ballsBowled * 1.1) {
        role = 'BOWL';
      } else if (wp.career.ballsBowled >= 36 && wp.career.runs < 40) {
        role = 'BOWL';
      } else {
        role = 'BAT';
      }
    } else if (role === 'BAT' && wp.career.stumpings >= 2) {
      role = 'WK';
    } else if (role === 'BOWL' && wp.career.runs >= 1000 && wp.career.wickets >= 40) {
      role = 'AR';
    }

    const bowlingCategory = inferBowlingCategory(wp.bowlingStyle, role);
    const nationality = wp.nationality || 'Unknown';
    // Keep Unknown nationality explicitly marked AND treat Unknown as overseas-restricted so it cannot bypass overseas caps
    const isOverseas = nationality !== 'India';

    const ratings = computeFullPlayerRatings({
      role,
      career: wp.career,
      seasonMap: wp.seasonMap,
      cappedStatus: wp.cappedStatus,
    });
    const manualOverride = MANUAL_PLAYER_RATING_OVERRIDES[wp.id];
    const statisticalRatingsSnapshot = manualOverride
      ? {
          careerRating: ratings.careerRating,
          primeRating: ratings.primeRating,
          overallRating: ratings.overallRating,
        }
      : undefined;
    const effectiveCareerRating = manualOverride ? manualOverride.careerRating : ratings.careerRating;
    const effectivePrimeRating = manualOverride ? manualOverride.primeRating : ratings.primeRating;
    const effectiveOverallRating = manualOverride ? manualOverride.overallRating : ratings.overallRating;

    const dismissals = Math.max(1, wp.career.innings - wp.career.notOuts);
    const battingAvg =
      wp.career.innings > 0 ? Number((wp.career.runs / dismissals).toFixed(2)) : null;
    const strikeRate =
      wp.career.ballsFaced > 0
        ? Number(((wp.career.runs / wp.career.ballsFaced) * 100).toFixed(2))
        : null;
    const economyRate =
      wp.career.ballsBowled > 0
        ? Number((wp.career.runsConceded / (wp.career.ballsBowled / 6)).toFixed(2))
        : null;
    const bowlingAvg =
      wp.career.wickets > 0 ? Number((wp.career.runsConceded / wp.career.wickets).toFixed(2)) : null;
    const bowlingStrikeRate =
      wp.career.wickets > 0 ? Number((wp.career.ballsBowled / wp.career.wickets).toFixed(2)) : null;
    const bestBowlingDisplay =
      wp.career.ballsBowled > 0 && wp.bestBowlRuns < 999
        ? `${wp.bestBowlWkts}/${wp.bestBowlRuns}`
        : null;

    const seasonsSorted = Array.from(wp.seasonsPlayed).sort((a, b) => a - b);
    const seasonStats = Array.from(wp.seasonMap.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([yr, s]) => {
        const sDiss = Math.max(1, s.innings - s.notOuts);
        const sBest = wp.seasonBestBowl.get(yr);
        return {
          seasonYear: yr,
          teamCode: wp.seasonTeamMap.get(yr) ?? null,
          matches: s.matches,
          runs: s.runs,
          battingAvg: s.innings > 0 ? Number((s.runs / sDiss).toFixed(2)) : null,
          strikeRate: s.ballsFaced > 0 ? Number(((s.runs / s.ballsFaced) * 100).toFixed(2)) : null,
          wickets: s.wickets,
          economyRate: s.ballsBowled > 0 ? Number((s.runsConceded / (s.ballsBowled / 6)).toFixed(2)) : null,
          bestBowling: sBest && s.ballsBowled > 0 ? `${sBest.w}/${sBest.r}` : null,
          dataStatus: 'verified' as const,
        };
      });

    // Deduplicate historical auctions by year + status + source
    const aucDedup = new Map<string, AuctionRecord>();
    for (const a of wp.historicalAuctions) {
      const k = `${a.year}-${a.status}-${a.team ?? ''}-${a.priceLakhs ?? ''}`;
      if (!aucDedup.has(k)) aucDedup.set(k, a);
    }
    const historicalAuctions = Array.from(aucDedup.values()).sort((a, b) => b.year - a.year);
    const latestAuc = historicalAuctions[0];

    let auctionSet:
      | 'marquee'
      | 'batters'
      | 'wicketkeepers'
      | 'all_rounders'
      | 'fast_bowlers'
      | 'spin_bowlers'
      | 'bowlers'
      | 'uncapped'
      | 'unsold' = 'batters';

    if (effectiveOverallRating >= 83 && wp.career.matches >= 35) {
      auctionSet = 'marquee';
    } else if (wp.career.matches === 0 && latestAuc?.status === 'unsold') {
      auctionSet = 'unsold';
    } else if (wp.cappedStatus === 'uncapped' && wp.career.matches < 25) {
      auctionSet = 'uncapped';
    } else if (role === 'WK') {
      auctionSet = 'wicketkeepers';
    } else if (role === 'AR') {
      auctionSet = 'all_rounders';
    } else if (role === 'BOWL') {
      auctionSet =
        bowlingCategory === 'spin'
          ? 'spin_bowlers'
          : bowlingCategory === 'fast'
            ? 'fast_bowlers'
            : 'bowlers';
    } else {
      auctionSet = 'batters';
    }

    const latestSeasonSummary = seasonStats[seasonStats.length - 1] ?? null;
    const dataStatus =
      wp.career.matches > 0 && wp.nationality && wp.dateOfBirth
        ? 'verified_match_and_bio'
        : wp.career.matches > 0
          ? 'verified_match_partial_bio'
          : 'auction_record_only';

    const slug = `${normalizePlayerName(wp.fullName).replace(/\s+/g, '-')}-${wp.id.slice(0, 6)}`;

    return {
      id: wp.id,
      slug,
      fullName: wp.fullName,
      shortName: wp.shortName,
      dateOfBirth: wp.dateOfBirth,
      age: computeAge(wp.dateOfBirth),
      nationality,
      isOverseas,
      cappedStatus: wp.cappedStatus,
      role,
      bowlingCategory,
      battingStyle: wp.battingStyle ?? 'Not Recorded',
      bowlingStyle: wp.bowlingStyle ?? 'Not Recorded',
      seasonsPlayed: seasonsSorted,
      previousFranchises: Array.from(wp.franchises).sort(),
      basePriceLakhs: manualOverride?.preserveBasePriceLakhs ?? ratings.fantasyBasePriceLakhs,
      photoUrl: wp.photoUrl,
      photoAttribution: wp.photoUrl ? 'Wikimedia Commons (CC/Public Domain)' : null,
      isPlaceholderStats: false,
      statsProvenance: Array.from(wp.sources).join(' • '),
      dataStatus,
      auctionSet,
      rating: {
        careerRating: effectiveCareerRating,
        primeRating: effectivePrimeRating,
        overallRating: effectiveOverallRating,
        battingRating: ratings.battingRating,
        bowlingRating: ratings.bowlingRating,
        fieldingRating: ratings.fieldingRating,
        confidence: ratings.confidence,
        isManualRatingOverride: Boolean(manualOverride),
        statisticalRatings: statisticalRatingsSnapshot,
        disclaimer: manualOverride
          ? manualOverride.disclaimer
          : 'Custom Auction Arena 3D Game Rating (Not an Official IPL Rating)',
      },
      careerStats: {
        matches: wp.career.matches,
        innings: wp.career.innings,
        runs: wp.career.runs,
        notOuts: wp.career.notOuts,
        battingAvg,
        strikeRate,
        highestScore: wp.career.matches > 0 ? wp.career.highestScore : null,
        highestScoreNotOut: wp.career.highestScoreNotOut,
        hundreds: wp.career.hundreds,
        fifties: wp.career.fifties,
        fours: wp.career.fours,
        sixes: wp.career.sixes,
        wickets: wp.career.wickets,
        ballsBowled: wp.career.ballsBowled,
        runsConceded: wp.career.runsConceded,
        bowlingAvg,
        economyRate,
        bowlingStrikeRate,
        bestBowlingDisplay,
        catches: wp.career.catches,
        stumpings: wp.career.stumpings,
      },
      seasonStats,
      historicalAuctions,
      recentStats: latestSeasonSummary
        ? {
            seasonYear: latestSeasonSummary.seasonYear,
            matches: latestSeasonSummary.matches,
            runs: latestSeasonSummary.runs,
            strikeRate: latestSeasonSummary.strikeRate,
            wickets: latestSeasonSummary.wickets,
            economyRate: latestSeasonSummary.economyRate,
            dataStatus: 'verified' as const,
          }
        : null,
    };
  });

  // Sort deterministically: higher overallRating & matches first
  outputPlayers.sort(
    (a, b) =>
      b.rating.overallRating - a.rating.overallRating ||
      b.careerStats.matches - a.careerStats.matches ||
      a.fullName.localeCompare(b.fullName)
  );

  fs.writeFileSync(SHARED_DATA_FILE, JSON.stringify(outputPlayers));

  // Generate Coverage Report
  const setCounts: Record<string, number> = {};
  const seasonPlayerCounts: Record<number, number> = {};
  for (let y = 2016; y <= 2026; y++) seasonPlayerCounts[y] = 0;

  let withPhoto = 0;
  let withDob = 0;
  let withNationality = 0;
  let withMatchStats = 0;
  let withAuctionHistory = 0;
  let auctionOnly = 0;

  for (const p of outputPlayers) {
    setCounts[p.auctionSet] = (setCounts[p.auctionSet] || 0) + 1;
    if (p.photoUrl) withPhoto++;
    if (p.dateOfBirth) withDob++;
    if (p.nationality !== 'Unknown') withNationality++;
    if (p.careerStats.matches > 0) withMatchStats++;
    else auctionOnly++;
    if (p.historicalAuctions.length > 0) withAuctionHistory++;
    for (const s of p.seasonsPlayed) {
      if (s >= 2016 && s <= 2026) seasonPlayerCounts[s] = (seasonPlayerCounts[s] || 0) + 1;
    }
  }

  const coverageReport = {
    generatedAt: new Date().toISOString(),
    totalUniquePlayers: outputPlayers.length,
    playersWithVerifiedMatchStats: withMatchStats,
    auctionOrSquadOnlyPlayers: auctionOnly,
    playersWithHistoricalAuctionRecords: withAuctionHistory,
    playersWithLicensedPhoto: withPhoto,
    playersWithDob: withDob,
    playersWithKnownNationality: withNationality,
    seasonMatchCounts,
    seasonUniquePlayerCounts: seasonPlayerCounts,
    auctionSetCounts: setCounts,
    top15Preview: outputPlayers.slice(0, 15).map((p) => ({
      name: p.fullName,
      role: p.role,
      set: p.auctionSet,
      matches: p.careerStats.matches,
      runs: p.careerStats.runs,
      wkts: p.careerStats.wickets,
      overall: p.rating.overallRating,
      prime: p.rating.primeRating,
      baseLakhs: p.basePriceLakhs,
      hasPhoto: Boolean(p.photoUrl),
    })),
  };

  fs.writeFileSync(
    path.join(OUT_DIR, 'coverage_report.json'),
    JSON.stringify(coverageReport, null, 2)
  );
  console.log('Ingestion complete:', JSON.stringify(coverageReport, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
