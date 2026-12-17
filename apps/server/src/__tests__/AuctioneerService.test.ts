import { afterEach, describe, expect, it } from 'vitest';
import { AuctioneerService, buildTemplateCommentary } from '../services/auctioneerService.js';
import { createAuctionServer } from '../index.js';
import type { ServerConfig } from '../config.js';

describe('AuctioneerService & HTTP Commentary Endpoints', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop();
      if (fn) await fn();
    }
  });

  it('produces factual English and Hindi template commentary without external API keys', () => {
    const enLot = buildTemplateCommentary({
      cueType: 'lot_intro',
      language: 'en',
      playerName: 'Virat Kohli',
      nationality: 'India',
      role: 'BAT',
      statsSummary: '252 matches, 8004 runs',
      basePriceLakhs: 200,
    });
    expect(enLot).toContain('Virat Kohli');
    expect(enLot).toContain('India');
    expect(enLot).toContain('2 crore rupees');

    const hiSold = buildTemplateCommentary({
      cueType: 'sold',
      language: 'hi',
      playerName: 'Jasprit Bumrah',
      franchiseName: 'Mumbai Indians',
      franchiseCode: 'MI',
      currentBidLakhs: 1450,
    });
    expect(hiSold).toContain('Jasprit Bumrah');
    expect(hiSold).toContain('Mumbai Indians');
    expect(hiSold).toContain('14.5 करोड़');
  });

  it('falls back cleanly to template + web_speech when Gemini or Gnani calls fail or time out', async () => {
    const failingFetch = (async () => {
      throw new Error('Network timeout simulated');
    }) as unknown as typeof fetch;

    const svc = new AuctioneerService({
      geminiApiKey: 'dummy-test-key-never-exposed',
      ttsProvider: 'gnani',
      gnaniTtsUrl: 'https://tts.example.invalid/speak',
      gnaniTtsApiKey: 'dummy-gnani-key',
      fetchFn: failingFetch,
    });

    const caps = svc.getCapabilities();
    expect(caps.geminiConfigured).toBe(true);
    expect(caps.ttsProvider).toBe('gnani');
    expect(JSON.stringify(caps)).not.toContain('dummy');

    const res = await svc.generateCommentary({
      cueType: 'sold',
      language: 'en',
      playerName: 'Ravindra Jadeja',
      franchiseName: 'Chennai Super Kings',
      franchiseCode: 'CSK',
      currentBidLakhs: 1600,
    });

    expect(res.source).toBe('template');
    expect(res.ttsProvider).toBe('web_speech');
    expect(res.text).toContain('Ravindra Jadeja');
    expect(res.text).toContain('Chennai Super Kings');
    expect(res.text).toContain('16 crore rupees');
  });

  it('uses mocked Gemini + Gnani responses when configured and caches repeated cues', async () => {
    let calls = 0;
    const okFetch = (async (input: string | URL | Request) => {
      calls += 1;
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('generativelanguage.googleapis.com')) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: 'Sold! Sunrisers Hyderabad land Pat Cummins for 12.25 crore rupees.' }],
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({ audioBase64: 'UklGRg==', mimeType: 'audio/wav' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as unknown as typeof fetch;

    const svc = new AuctioneerService({
      geminiApiKey: 'test-gemini',
      ttsProvider: 'gnani',
      gnaniTtsUrl: 'https://mock-gnani.local/tts',
      gnaniTtsApiKey: 'test-gnani',
      fetchFn: okFetch,
    });

    const first = await svc.generateCommentary({
      cueType: 'sold',
      language: 'en',
      playerName: 'Pat Cummins',
      franchiseName: 'Sunrisers Hyderabad',
      franchiseCode: 'SRH',
      currentBidLakhs: 1225,
    });
    expect(first.source).toBe('gemini');
    expect(first.ttsProvider).toBe('gnani');
    expect(first.audioBase64).toBe('UklGRg==');
    expect(calls).toBe(2);

    const second = await svc.generateCommentary({
      cueType: 'sold',
      language: 'en',
      playerName: 'Pat Cummins',
      franchiseName: 'Sunrisers Hyderabad',
      franchiseCode: 'SRH',
      currentBidLakhs: 1225,
    });
    expect(second.text).toBe(first.text);
    expect(calls).toBe(2);
  });

  it('exposes /api/auctioneer/capabilities and /api/auctioneer/commentary without leaking credentials', async () => {
    const testConfig: ServerConfig = {
      PORT: 0,
      HOST: '127.0.0.1',
      CLIENT_ORIGIN: '*',
      NODE_ENV: 'test',
      DATA_DIR: './tmp-test-data',
      MAX_ROOMS: 50,
      TRUST_PROXY: false,
      BETA_SESSION_TTL_HOURS: 72,
      OFFICIAL_LOGOS_ENABLED: true,
      GEMINI_API_KEY: undefined,
      GEMINI_MODEL: 'gemini-2.5-flash',
      TTS_PROVIDER: 'web_speech',
      GNANI_TTS_URL: undefined,
      GNANI_TTS_API_KEY: undefined,
      GNANI_ACCESS_KEY: undefined,
    };

    const { httpServer, io, roomManager } = createAuctionServer('*', testConfig);
    await new Promise<void>((resolve) => httpServer.listen(0, resolve));
    const addr = httpServer.address();
    if (!addr || typeof addr === 'string') throw new Error('Bad address');
    const baseUrl = `http://localhost:${addr.port}`;

    cleanups.push(async () => {
      roomManager.stopLoop();
      await new Promise<void>((resolve) => io.close(() => resolve()));
    });

    const capsRes = await fetch(`${baseUrl}/api/auctioneer/capabilities`);
    expect(capsRes.status).toBe(200);
    const capsJson = (await capsRes.json()) as Record<string, unknown>;
    expect(capsJson).toEqual({
      geminiConfigured: false,
      ttsProvider: 'web_speech',
      languages: ['en', 'hi'],
    });

    const badRes = await fetch(`${baseUrl}/api/auctioneer/commentary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cueType: 'invalid_cue', language: 'en' }),
    });
    expect(badRes.status).toBe(400);

    const goodRes = await fetch(`${baseUrl}/api/auctioneer/commentary`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        cueType: 'unsold',
        language: 'en',
        playerName: 'Test Unsold Batter',
      }),
    });
    expect(goodRes.status).toBe(200);
    const goodJson = (await goodRes.json()) as { source: string; text: string };
    expect(goodJson.source).toBe('template');
    expect(goodJson.text).toContain('Test Unsold Batter');
  });
});
