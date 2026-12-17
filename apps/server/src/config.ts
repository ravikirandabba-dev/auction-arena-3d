import fs from 'node:fs';
import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ path: '../../.env' });
dotenv.config();

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default('0.0.0.0'),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATA_DIR: z.string().default(fs.existsSync('/data') ? '/data' : './data'),
  MAX_ROOMS: z.coerce.number().int().min(1).max(2000).default(200),
  TRUST_PROXY: z.coerce.boolean().default(true),
  SERVE_STATIC_CLIENT: z.coerce.boolean().optional(),
  CLIENT_DIST_DIR: z.string().optional(),
  BETA_ACCESS_CODE: z.string().optional(),
  BETA_SESSION_SECRET: z.string().optional(),
  BETA_SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(72),
  OFFICIAL_LOGOS_ENABLED: z.coerce.boolean().default(true),
  SUPABASE_URL: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  TTS_PROVIDER: z.enum(['web_speech', 'gnani']).default('web_speech'),
  GNANI_TTS_URL: z.string().optional(),
  GNANI_TTS_API_KEY: z.string().optional(),
  GNANI_ACCESS_KEY: z.string().optional(),
});

export type ServerConfig = z.infer<typeof EnvSchema>;

export function parseAllowedOrigins(rawOrigin: string): string[] | '*' {
  const trimmed = rawOrigin.trim();
  if (trimmed === '*') return '*';
  const parts = trimmed
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return parts.length > 0 ? parts : ['http://localhost:5173'];
}

export function loadConfig(): ServerConfig {
  return EnvSchema.parse({
    PORT: process.env.PORT,
    HOST: process.env.HOST,
    CLIENT_ORIGIN: process.env.CLIENT_ORIGIN,
    NODE_ENV: process.env.NODE_ENV,
    DATA_DIR: process.env.DATA_DIR,
    MAX_ROOMS: process.env.MAX_ROOMS,
    TRUST_PROXY: process.env.TRUST_PROXY,
    SERVE_STATIC_CLIENT: process.env.SERVE_STATIC_CLIENT,
    CLIENT_DIST_DIR: process.env.CLIENT_DIST_DIR,
    BETA_ACCESS_CODE: process.env.BETA_ACCESS_CODE,
    BETA_SESSION_SECRET: process.env.BETA_SESSION_SECRET,
    BETA_SESSION_TTL_HOURS: process.env.BETA_SESSION_TTL_HOURS,
    OFFICIAL_LOGOS_ENABLED: process.env.OFFICIAL_LOGOS_ENABLED,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GEMINI_MODEL: process.env.GEMINI_MODEL,
    TTS_PROVIDER: process.env.TTS_PROVIDER,
    GNANI_TTS_URL: process.env.GNANI_TTS_URL,
    GNANI_TTS_API_KEY: process.env.GNANI_TTS_API_KEY,
    GNANI_ACCESS_KEY: process.env.GNANI_ACCESS_KEY,
  });
}
