import { z } from 'zod';
import type {
  AuctioneerCapabilities,
  AuctioneerCommentaryResponse,
  AuctioneerCueType,
  AuctioneerLanguage,
} from '@auction-arena/shared';
import type { ServerConfig } from '../config.js';

export const CommentaryRequestSchema = z.object({
  cueType: z.enum([
    'opening_welcome',
    'franchise_intro',
    'lot_intro',
    'bid_call',
    'bidding_war',
    'final_call',
    'sold',
    'unsold',
    'champion_crowned',
  ]),
  language: z.enum(['en', 'hi']).default('en'),
  playerName: z.string().max(120).optional(),
  nationality: z.string().max(80).optional(),
  role: z.string().max(40).optional(),
  statsSummary: z.string().max(260).optional(),
  basePriceLakhs: z.number().int().nonnegative().optional(),
  currentBidLakhs: z.number().int().nonnegative().optional(),
  franchiseName: z.string().max(100).optional(),
  franchiseCode: z.string().max(16).optional(),
  managerName: z.string().max(60).optional(),
  bidCount: z.number().int().nonnegative().optional(),
  lotNumber: z.number().int().positive().optional(),
  totalLots: z.number().int().positive().optional(),
  nextPlayerName: z.string().max(120).optional(),
});

export type CommentaryRequest = z.infer<typeof CommentaryRequestSchema>;

interface AuctioneerServiceOptions {
  geminiApiKey?: string;
  geminiModel?: string;
  ttsProvider?: 'web_speech' | 'gnani';
  gnaniTtsUrl?: string;
  gnaniTtsApiKey?: string;
  gnaniAccessKey?: string;
  fetchFn?: typeof fetch;
  geminiTimeoutMs?: number;
  ttsTimeoutMs?: number;
}

function formatSpokenInr(lakhs: number | undefined, lang: AuctioneerLanguage): string {
  const safe = typeof lakhs === 'number' && Number.isFinite(lakhs) ? Math.max(0, Math.round(lakhs)) : 0;
  if (safe >= 100) {
    const crores = safe / 100;
    const formatted = Number.isInteger(crores) ? String(crores) : crores.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return lang === 'hi' ? `${formatted} करोड़ रुपये` : `${formatted} crore rupees`;
  }
  return lang === 'hi' ? `${safe} लाख रुपये` : `${safe} lakh rupees`;
}

function expandRole(role: string | undefined, lang: AuctioneerLanguage): string {
  switch (role) {
    case 'BAT':
      return lang === 'hi' ? 'बल्लेबाज' : 'batter';
    case 'BOWL':
      return lang === 'hi' ? 'गेंदबाज' : 'bowler';
    case 'AR':
      return lang === 'hi' ? 'ऑल-राउंडर' : 'all-rounder';
    case 'WK':
      return lang === 'hi' ? 'विकेटकीपर-बल्लेबाज' : 'wicketkeeper-batter';
    default:
      return lang === 'hi' ? 'क्रिकेटर' : 'cricketer';
  }
}

export function buildTemplateCommentary(req: CommentaryRequest): string {
  const lang = req.language;
  const player = req.playerName || (lang === 'hi' ? 'अगला खिलाड़ी' : 'the next player');
  const nat = req.nationality || '';
  const roleLabel = expandRole(req.role, lang);
  const franchise = req.franchiseName || req.franchiseCode || (lang === 'hi' ? 'शीर्ष बोली लगाने वाली टीम' : 'the leading franchise');
  const baseText = formatSpokenInr(req.basePriceLakhs, lang);
  const bidText = formatSpokenInr(req.currentBidLakhs ?? req.basePriceLakhs, lang);

  switch (req.cueType) {
    case 'opening_welcome': {
      const lotInfoEn = req.totalLots ? ` featuring ${req.totalLots} eligible cricketers` : '';
      const lotInfoHi = req.totalLots ? ` जिसमें ${req.totalLots} योग्य खिलाड़ी शामिल हैं` : '';
      if (lang === 'hi') {
        return `ऑक्शन एरीना 3डी में सभी फ्रेंचाइजी और दर्शकों का स्वागत है। सभी दस फ्रेंचाइजी 130 करोड़ रुपये के पर्स के साथ तैयार हैं${lotInfoHi}। आइए पहले खिलाड़ी के साथ नीलामी शुरू करें।`;
      }
      return `Welcome everyone to Auction Arena 3D. All ten franchises are seated with a 130 crore rupee purse${lotInfoEn}. Let us open the floor for our first lot.`;
    }
    case 'franchise_intro': {
      const mgr = req.managerName ? (lang === 'hi' ? `, मैनेजर ${req.managerName}` : ` led by ${req.managerName}`) : '';
      if (lang === 'hi') {
        return `${franchise}${mgr}, ऑक्शन टेबल पर आपका स्वागत है।`;
      }
      return `Now introducing ${franchise}${mgr} to the auction floor.`;
    }
    case 'lot_intro': {
      const statsBit = req.statsSummary ? ` ${req.statsSummary}.` : '';
      const natBit = nat ? `${nat} ` : '';
      if (lang === 'hi') {
        return `अगला खिलाड़ी: ${player}, ${natBit}${roleLabel}।${statsBit} आधार मूल्य ${baseText}। क्या हमें शुरुआती बोली मिलेगी?`;
      }
      return `Next lot: ${player}, ${natBit}${roleLabel}.${statsBit} Opening at a base price of ${baseText}. Do I hear an opening bid?`;
    }
    case 'bid_call': {
      if (lang === 'hi') {
        return `${franchise} की ओर से ${bidText} की बोली!`;
      }
      return `${bidText} from ${franchise}.`;
    }
    case 'bidding_war': {
      if (lang === 'hi') {
        return `मुकाबला तेज हो रहा है! ${franchise} अब ${bidText} पर आगे है। क्या कोई और चुनौती देगा?`;
      }
      return `The battle intensifies for ${player}! ${franchise} leads at ${bidText}. Do we hear another raise?`;
    }
    case 'final_call': {
      if (lang === 'hi') {
        return `${player} के लिए ${franchise} पर ${bidText} — अंतिम मौका! तीन, दो, एक।`;
      }
      return `Going once, going twice for ${player} to ${franchise} at ${bidText} — final call!`;
    }
    case 'sold': {
      const nextBitEn = req.nextPlayerName ? ` Coming up next: ${req.nextPlayerName}.` : '';
      const nextBitHi = req.nextPlayerName ? ` अगला खिलाड़ी: ${req.nextPlayerName}।` : '';
      if (lang === 'hi') {
        return `बिका! ${player} अब ${franchise} का हिस्सा है, अंतिम मूल्य ${bidText}।${nextBitHi}`;
      }
      return `Sold! ${player} goes to ${franchise} for ${bidText}.${nextBitEn}`;
    }
    case 'unsold': {
      const nextBitEn = req.nextPlayerName ? ` Moving on to ${req.nextPlayerName}.` : '';
      const nextBitHi = req.nextPlayerName ? ` अब अगला खिलाड़ी: ${req.nextPlayerName}।` : '';
      if (lang === 'hi') {
        return `इस दौर में ${player} अनसोल्ड रहा।${nextBitHi}`;
      }
      return `No further interest — ${player} goes unsold in this round.${nextBitEn}`;
    }
    case 'champion_crowned': {
      const ratingNote = req.statsSummary ? ` (${req.statsSummary})` : '';
      if (lang === 'hi') {
        return `नीलामी समाप्त! ${franchise}${ratingNote} ऑक्शन एरीना 3डी का विजेता घोषित किया जाता है!`;
      }
      return `Ladies and gentlemen, after finalizing all Playing XIs, ${franchise}${ratingNote} is crowned Champion of Auction Arena 3D!`;
    }
  }
}

export class AuctioneerService {
  private readonly geminiApiKey: string;
  private readonly geminiModel: string;
  private readonly ttsProvider: 'web_speech' | 'gnani';
  private readonly gnaniTtsUrl: string;
  private readonly gnaniTtsApiKey: string;
  private readonly gnaniAccessKey: string;
  private readonly fetchFn: typeof fetch;
  private readonly geminiTimeoutMs: number;
  private readonly ttsTimeoutMs: number;
  private readonly cache = new Map<string, AuctioneerCommentaryResponse>();
  private sequenceCounter = 0;

  constructor(options: AuctioneerServiceOptions = {}) {
    this.geminiApiKey = (options.geminiApiKey ?? '').trim();
    this.geminiModel = (options.geminiModel ?? 'gemini-2.5-flash').trim() || 'gemini-2.5-flash';
    this.gnaniTtsUrl = (options.gnaniTtsUrl ?? '').trim();
    this.gnaniTtsApiKey = (options.gnaniTtsApiKey ?? '').trim();
    this.gnaniAccessKey = (options.gnaniAccessKey ?? '').trim();
    const wantsGnani = options.ttsProvider === 'gnani' && Boolean(this.gnaniTtsUrl && this.gnaniTtsApiKey);
    this.ttsProvider = wantsGnani ? 'gnani' : 'web_speech';
    this.fetchFn = options.fetchFn ?? fetch;
    this.geminiTimeoutMs = options.geminiTimeoutMs ?? 1900;
    this.ttsTimeoutMs = options.ttsTimeoutMs ?? 2100;
  }

  public static fromConfig(config: ServerConfig): AuctioneerService {
    return new AuctioneerService({
      geminiApiKey: config.GEMINI_API_KEY,
      geminiModel: config.GEMINI_MODEL,
      ttsProvider: config.TTS_PROVIDER,
      gnaniTtsUrl: config.GNANI_TTS_URL,
      gnaniTtsApiKey: config.GNANI_TTS_API_KEY,
      gnaniAccessKey: config.GNANI_ACCESS_KEY,
    });
  }

  public getCapabilities(): AuctioneerCapabilities {
    return {
      geminiConfigured: Boolean(this.geminiApiKey),
      ttsProvider: this.ttsProvider,
      languages: ['en', 'hi'],
    };
  }

  public async generateCommentary(raw: CommentaryRequest): Promise<AuctioneerCommentaryResponse> {
    this.sequenceCounter += 1;
    const responseId = `cue_${Date.now()}_${this.sequenceCounter}`;
    const cacheKey = JSON.stringify([
      raw.cueType,
      raw.language,
      raw.playerName ?? '',
      raw.franchiseCode ?? '',
      raw.currentBidLakhs ?? 0,
      raw.basePriceLakhs ?? 0,
      raw.nextPlayerName ?? '',
    ]);

    const cached = this.cache.get(cacheKey);
    if (cached) {
      return { ...cached, id: responseId };
    }

    const fallbackText = buildTemplateCommentary(raw);
    let finalText = fallbackText;
    let source: 'gemini' | 'template' = 'template';

    // Use Gemini strictly on expressive cues when configured; never slow rapid bid calls
    const shouldQueryGemini =
      Boolean(this.geminiApiKey) &&
      raw.cueType !== 'bid_call' &&
      raw.cueType !== 'final_call';

    if (shouldQueryGemini) {
      const geminiLine = await this.tryGenerateGeminiLine(raw);
      if (geminiLine) {
        finalText = geminiLine;
        source = 'gemini';
      }
    }

    let audioBase64: string | null = null;
    let audioMimeType: string | null = null;
    let activeTtsProvider: 'gnani' | 'web_speech' = 'web_speech';

    if (this.ttsProvider === 'gnani') {
      const ttsResult = await this.trySynthesizeGnaniTts(finalText, raw.language);
      if (ttsResult) {
        audioBase64 = ttsResult.audioBase64;
        audioMimeType = ttsResult.audioMimeType;
        activeTtsProvider = 'gnani';
      }
    }

    const result: AuctioneerCommentaryResponse = {
      id: responseId,
      cueType: raw.cueType,
      language: raw.language,
      text: finalText,
      source,
      ttsProvider: activeTtsProvider,
      audioBase64,
      audioMimeType,
    };

    if (this.cache.size >= 300) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey) this.cache.delete(firstKey);
    }
    this.cache.set(cacheKey, result);
    return result;
  }

  private async tryGenerateGeminiLine(req: CommentaryRequest): Promise<string | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.geminiTimeoutMs);

    const langDirective =
      req.language === 'hi'
        ? 'Respond in crisp, broadcast-quality Hindi (Devanagari script) suitable for natural speech synthesis.'
        : 'Respond in crisp, broadcast-quality English suitable for live cricket auction commentary.';

    const facts = {
      cueType: req.cueType,
      playerName: req.playerName ?? null,
      nationality: req.nationality ?? null,
      role: req.role ?? null,
      statsSummary: req.statsSummary ?? null,
      basePrice: req.basePriceLakhs !== undefined ? formatSpokenInr(req.basePriceLakhs, req.language) : null,
      currentBid: req.currentBidLakhs !== undefined ? formatSpokenInr(req.currentBidLakhs, req.language) : null,
      franchiseName: req.franchiseName ?? null,
      managerName: req.managerName ?? null,
      bidCount: req.bidCount ?? null,
      nextPlayerName: req.nextPlayerName ?? null,
    };

    const prompt = [
      'You are an original, composed, authoritative professional cricket auctioneer hosting a televised franchise auction.',
      'Do not imitate any real-world auctioneer by name or catchphrase.',
      langDirective,
      'Use ONLY the verified facts below without inventing statistics, prices, or winners. Keep output to 1 or 2 concise sentences with no markdown or emojis.',
      `Facts: ${JSON.stringify(facts)}`,
    ].join('\n');

    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        this.geminiModel
      )}:generateContent`;

      const res = await this.fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.geminiApiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.45,
            maxOutputTokens: 110,
          },
        }),
        signal: controller.signal,
      });

      if (!res.ok) return null;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (!rawText) return null;
      return rawText.replace(/\s+/g, ' ').slice(0, 320);
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  private async trySynthesizeGnaniTts(
    text: string,
    language: AuctioneerLanguage
  ): Promise<{ audioBase64: string; audioMimeType: string } | null> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.ttsTimeoutMs);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-API-Key': this.gnaniTtsApiKey,
      };
      if (this.gnaniAccessKey) {
        headers['access-key'] = this.gnaniAccessKey;
      }

      const res = await this.fetchFn(this.gnaniTtsUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text,
          language: language === 'hi' ? 'hi-IN' : 'en-IN',
          audioFormat: 'wav',
        }),
        signal: controller.signal,
      });

      if (!res.ok) return null;
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const json = (await res.json()) as {
          audio?: string;
          audioBase64?: string;
          audioContent?: string;
          mimeType?: string;
        };
        const b64 = json.audioBase64 ?? json.audio ?? json.audioContent;
        if (!b64) return null;
        return { audioBase64: b64, audioMimeType: json.mimeType ?? 'audio/wav' };
      }

      if (contentType.startsWith('audio/')) {
        const buf = Buffer.from(await res.arrayBuffer());
        return {
          audioBase64: buf.toString('base64'),
          audioMimeType: contentType,
        };
      }
      return null;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }
}
