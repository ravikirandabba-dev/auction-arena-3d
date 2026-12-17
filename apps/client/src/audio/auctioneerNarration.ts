import type {
  AuctioneerCapabilities,
  AuctioneerCommentaryResponse,
  AuctioneerCueType,
  AuctioneerLanguage,
} from '@auction-arena/shared';
import { soundController } from './soundEffects';
import { getBetaAuthHeaders, getServerBaseUrl } from '../config/serverUrl';

export interface NarrationPayload {
  cueType: AuctioneerCueType;
  dedupeKey?: string;
  playerName?: string;
  nationality?: string;
  role?: string;
  statsSummary?: string;
  basePriceLakhs?: number;
  currentBidLakhs?: number;
  franchiseName?: string;
  franchiseCode?: string;
  managerName?: string;
  bidCount?: number;
  lotNumber?: number;
  totalLots?: number;
  nextPlayerName?: string;
}

export interface NarrationStatusSnapshot {
  language: AuctioneerLanguage;
  capabilities: AuctioneerCapabilities;
  isSpeaking: boolean;
  currentCaption: string | null;
  captionSource: 'gemini' | 'template' | null;
  totalCuesSpoken: number;
}

interface QueueItem {
  id: number;
  priority: 'high' | 'normal' | 'low';
  payload: NarrationPayload;
  response?: AuctioneerCommentaryResponse;
}

type Subscriber = (status: NarrationStatusSnapshot) => void;

const API_BASE = getServerBaseUrl();

function formatClientSpokenInr(lakhs: number | undefined, lang: AuctioneerLanguage): string {
  const safe = typeof lakhs === 'number' && Number.isFinite(lakhs) ? Math.max(0, Math.round(lakhs)) : 0;
  if (safe >= 100) {
    const crores = safe / 100;
    const text = Number.isInteger(crores) ? String(crores) : crores.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return lang === 'hi' ? `${text} करोड़ रुपये` : `${text} crore rupees`;
  }
  return lang === 'hi' ? `${safe} लाख रुपये` : `${safe} lakh rupees`;
}

function clientFallbackLine(payload: NarrationPayload, lang: AuctioneerLanguage): string {
  const player = payload.playerName || (lang === 'hi' ? 'अगला खिलाड़ी' : 'the next player');
  const franchise = payload.franchiseName || payload.franchiseCode || (lang === 'hi' ? 'अग्रणी टीम' : 'the leading franchise');
  const bid = formatClientSpokenInr(payload.currentBidLakhs ?? payload.basePriceLakhs, lang);
  const base = formatClientSpokenInr(payload.basePriceLakhs, lang);

  switch (payload.cueType) {
    case 'opening_welcome':
      return lang === 'hi'
        ? 'ऑक्शन एरीना 3डी में सभी फ्रेंचाइजी और दर्शकों का स्वागत है।'
        : 'Welcome to Auction Arena 3D. All ten franchises are set with a 130 crore rupee purse.';
    case 'franchise_intro':
      return lang === 'hi'
        ? `${franchise} का ऑक्शन टेबल पर स्वागत है।`
        : `Introducing ${franchise}${payload.managerName ? ` led by ${payload.managerName}` : ''}.`;
    case 'lot_intro':
      return lang === 'hi'
        ? `अगला खिलाड़ी ${player}। आधार मूल्य ${base}।`
        : `Next player: ${player}${payload.nationality ? `, ${payload.nationality}` : ''}. Base price ${base}.`;
    case 'bid_call':
      return lang === 'hi' ? `${franchise}: ${bid}` : `${bid} from ${franchise}.`;
    case 'bidding_war':
      return lang === 'hi'
        ? `मुकाबला तेज! ${franchise} अब ${bid} पर आगे है।`
        : `Bidding war for ${player}! ${franchise} leads at ${bid}.`;
    case 'final_call':
      return lang === 'hi'
        ? `${franchise} पर ${bid} — अंतिम मौका।`
        : `Final call for ${player} to ${franchise} at ${bid}.`;
    case 'sold':
      return lang === 'hi'
        ? `बिका! ${player} अब ${franchise} के लिए ${bid} में।`
        : `Sold! ${player} to ${franchise} for ${bid}.`;
    case 'unsold':
      return lang === 'hi' ? `${player} अनसोल्ड रहा।` : `${player} goes unsold.`;
    case 'champion_crowned':
      return lang === 'hi'
        ? `नीलामी समाप्त! ${franchise} ऑक्शन एरीना 3डी का चैंपियन घोषित!`
        : `${franchise} is crowned Auction Champion!`;
  }
}

class AuctioneerNarrationController {
  private language: AuctioneerLanguage = 'en';
  private capabilities: AuctioneerCapabilities = {
    geminiConfigured: false,
    ttsProvider: 'web_speech',
    languages: ['en', 'hi'],
  };
  private queue: QueueItem[] = [];
  private activeItem: QueueItem | null = null;
  private isSpeaking = false;
  private currentCaption: string | null = null;
  private captionSource: 'gemini' | 'template' | null = null;
  private totalCuesSpoken = 0;
  private nextId = 1;
  private seenKeys = new Set<string>();
  private subscribers = new Set<Subscriber>();
  private captionClearTimer: number | null = null;
  private speechWatchdogTimer: number | null = null;
  private capabilitiesLoaded = false;

  public subscribe(listener: Subscriber): () => void {
    this.subscribers.add(listener);
    listener(this.getSnapshot());
    if (!this.capabilitiesLoaded) {
      void this.loadCapabilities();
    }
    return () => {
      this.subscribers.delete(listener);
    };
  }

  public getSnapshot(): NarrationStatusSnapshot {
    return {
      language: this.language,
      capabilities: this.capabilities,
      isSpeaking: this.isSpeaking,
      currentCaption: this.currentCaption,
      captionSource: this.captionSource,
      totalCuesSpoken: this.totalCuesSpoken,
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    for (const sub of this.subscribers) {
      sub(snap);
    }
  }

  public async loadCapabilities(): Promise<void> {
    this.capabilitiesLoaded = true;
    try {
      const res = await fetch(`${API_BASE}/api/auctioneer/capabilities`, {
        credentials: 'include',
        headers: getBetaAuthHeaders(),
      });
      if (res.ok) {
        this.capabilities = (await res.json()) as AuctioneerCapabilities;
        this.emit();
      }
    } catch {
      // Offline/static fallback keeps default template + web_speech capabilities
    }
  }

  public setLanguage(next: AuctioneerLanguage): void {
    if (this.language === next) return;
    this.language = next;
    this.emit();
  }

  public markKeysSeen(keys: string[]): void {
    for (const key of keys) {
      this.seenKeys.add(key);
    }
  }

  public clearQueue(): void {
    this.queue = [];
    this.activeItem = null;
    this.isSpeaking = false;
    soundController.stopVoicePlayback();
    this.clearTimers();
    this.emit();
  }

  private clearTimers(): void {
    if (this.captionClearTimer !== null) {
      window.clearTimeout(this.captionClearTimer);
      this.captionClearTimer = null;
    }
    if (this.speechWatchdogTimer !== null) {
      window.clearTimeout(this.speechWatchdogTimer);
      this.speechWatchdogTimer = null;
    }
  }

  public async enqueue(payload: NarrationPayload): Promise<void> {
    if (payload.dedupeKey && this.seenKeys.has(payload.dedupeKey)) {
      return;
    }
    if (payload.dedupeKey) {
      this.seenKeys.add(payload.dedupeKey);
    }

    const priority: QueueItem['priority'] =
      payload.cueType === 'sold' ||
      payload.cueType === 'unsold' ||
      payload.cueType === 'opening_welcome' ||
      payload.cueType === 'lot_intro' ||
      payload.cueType === 'champion_crowned'
        ? 'high'
        : payload.cueType === 'bid_call'
          ? 'low'
          : 'normal';

    // Never allow outdated bids to queue behind fresh bids or outcomes
    if (
      payload.cueType === 'bid_call' ||
      payload.cueType === 'bidding_war' ||
      payload.cueType === 'final_call' ||
      payload.cueType === 'sold' ||
      payload.cueType === 'unsold'
    ) {
      this.queue = this.queue.filter(
        (item) => item.payload.cueType !== 'bid_call' && item.payload.cueType !== 'final_call'
      );
    }

    // If a resolution cue arrives, clear stale bidding chatter and interrupt active low-priority speech
    if (payload.cueType === 'sold' || payload.cueType === 'unsold') {
      this.queue = this.queue.filter((item) => item.payload.cueType !== 'bidding_war');
      if (this.activeItem && this.activeItem.priority !== 'high') {
        soundController.stopVoicePlayback();
        this.activeItem = null;
        this.isSpeaking = false;
      }
    }

    // Keep queue bounded cleanly during very rapid bursts
    if (this.queue.length >= 4 && priority === 'low') {
      return;
    }

    const item: QueueItem = {
      id: this.nextId++,
      priority,
      payload,
    };

    const lang = this.language;
    try {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 2200);
      const res = await fetch(`${API_BASE}/api/auctioneer/commentary`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...getBetaAuthHeaders(),
        },
        body: JSON.stringify({
          cueType: payload.cueType,
          language: lang,
          playerName: payload.playerName,
          nationality: payload.nationality,
          role: payload.role,
          statsSummary: payload.statsSummary,
          basePriceLakhs: payload.basePriceLakhs,
          currentBidLakhs: payload.currentBidLakhs,
          franchiseName: payload.franchiseName,
          franchiseCode: payload.franchiseCode,
          managerName: payload.managerName,
          bidCount: payload.bidCount,
          lotNumber: payload.lotNumber,
          totalLots: payload.totalLots,
          nextPlayerName: payload.nextPlayerName,
        }),
        signal: controller.signal,
      });
      window.clearTimeout(timeout);
      if (res.ok) {
        item.response = (await res.json()) as AuctioneerCommentaryResponse;
      }
    } catch {
      // Use deterministic client fallback seamlessly
    }

    if (!item.response) {
      item.response = {
        id: `local_${item.id}`,
        cueType: payload.cueType,
        language: lang,
        text: clientFallbackLine(payload, lang),
        source: 'template',
        ttsProvider: 'web_speech',
      };
    }

    // Re-check staleness if a high-priority cue already entered while fetch was in flight
    if (
      item.priority === 'low' &&
      this.queue.some((q) => q.priority === 'high' || q.payload.cueType === 'bid_call')
    ) {
      return;
    }

    this.queue.push(item);
    this.drainQueue();
  }

  private drainQueue(): void {
    if (this.activeItem || this.queue.length === 0) return;

    const next = this.queue.shift()!;
    const response = next.response!;
    this.activeItem = next;
    this.isSpeaking = true;
    this.currentCaption = response.text;
    this.captionSource = response.source;
    this.totalCuesSpoken += 1;
    this.clearTimers();
    this.emit();

    const finishItem = () => {
      if (this.activeItem?.id !== next.id) return;
      this.activeItem = null;
      this.isSpeaking = false;
      this.emit();

      if (this.queue.length === 0) {
        this.captionClearTimer = window.setTimeout(() => {
          if (!this.activeItem && this.queue.length === 0) {
            this.currentCaption = null;
            this.emit();
          }
        }, 4200);
      } else {
        this.drainQueue();
      }
    };

    const estimatedMs = Math.max(1400, Math.min(7200, response.text.length * 62));
    this.speechWatchdogTimer = window.setTimeout(finishItem, estimatedMs);

    const effectiveVol = soundController.getEffectiveVoiceVolume();
    if (effectiveVol <= 0) {
      // Still show live broadcast caption + brief animated speaking cadence when audio is muted/voice off
      window.clearTimeout(this.speechWatchdogTimer);
      this.speechWatchdogTimer = window.setTimeout(finishItem, Math.min(2400, estimatedMs));
      return;
    }

    if (response.audioBase64) {
      void soundController.playEncodedVoice(response.audioBase64, finishItem);
      return;
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(response.text);
        utterance.lang = response.language === 'hi' ? 'hi-IN' : 'en-IN';
        utterance.volume = effectiveVol;
        utterance.rate = response.cueType === 'bid_call' ? 1.12 : 1.01;
        utterance.pitch = 0.96;

        const voices = window.speechSynthesis.getVoices?.() ?? [];
        const preferred = voices.find((v) =>
          response.language === 'hi'
            ? v.lang.toLowerCase().startsWith('hi')
            : v.lang.toLowerCase().startsWith('en-in') || v.lang.toLowerCase().startsWith('en-gb') || v.lang.toLowerCase().startsWith('en')
        );
        if (preferred) {
          utterance.voice = preferred;
        }

        utterance.onend = () => {
          window.clearTimeout(this.speechWatchdogTimer!);
          finishItem();
        };
        utterance.onerror = () => {
          window.clearTimeout(this.speechWatchdogTimer!);
          finishItem();
        };
        window.speechSynthesis.speak(utterance);
      } catch {
        // Watchdog timer cleanly completes item
      }
    }
  }
}

export const auctioneerNarration = new AuctioneerNarrationController();
if (typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).__AA3D_NARRATION__ = auctioneerNarration;
}
