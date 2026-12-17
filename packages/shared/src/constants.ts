import type { AuctionSetCategory, FranchiseConfig, RoomSettings } from './types.js';

export const INITIAL_PURSE_LAKHS = 13000; // 130 Crore INR = 13,000 Lakhs
export const MIN_BASE_PRICE_LAKHS = 30;
export const BASE_PRICE_SLABS_LAKHS = [30, 50, 75, 100, 125, 150, 200] as const;

export const DEFAULT_MIN_SQUAD_SIZE = 18;
export const DEFAULT_MAX_SQUAD_SIZE = 25;
export const DEFAULT_MAX_OVERSEAS = 8;
export const PLAYING_XI_SIZE = 11;
export const MAX_XI_OVERSEAS = 4;
export const MIN_XI_INDIAN = 7;
export const MAX_SUBSTITUTES = 5;
export const MAX_IMPACT_PLAYERS = 1;
export const DEFAULT_BID_TIMER_MS = 15000;
export const DEFAULT_BID_EXTENSION_MS = 12000;
export const DEFAULT_FINALIZATION_TIMER_MS = 120000;

export const CUSTOM_FANTASY_RULES_DISCLAIMER =
  'Custom Auction Arena 3D fantasy auction settings (₹130 Cr purse, 2016–2026 player pool, custom ratings) paired with 2026 IPL 18–25 squad & Playing XI limits; retention/RTM modes are disabled in fresh empty-squad auctions.';

export const ALL_AUCTION_SETS: readonly AuctionSetCategory[] = [
  'marquee',
  'batters',
  'wicketkeepers',
  'all_rounders',
  'fast_bowlers',
  'spin_bowlers',
  'bowlers',
  'uncapped',
  'unsold',
] as const;

export const AUCTION_SET_LABELS: Record<AuctionSetCategory, string> = {
  marquee: 'Marquee Players',
  batters: 'Batters',
  wicketkeepers: 'Wicketkeepers',
  all_rounders: 'All-Rounders',
  fast_bowlers: 'Fast Bowlers',
  spin_bowlers: 'Spin Bowlers',
  bowlers: 'Bowlers (Style Unrecorded)',
  uncapped: 'Uncapped Players',
  unsold: 'Unsold / Reserve Pool',
};

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  initialPurseLakhs: INITIAL_PURSE_LAKHS,
  minSquadSize: DEFAULT_MIN_SQUAD_SIZE,
  maxSquadSize: DEFAULT_MAX_SQUAD_SIZE,
  maxOverseas: DEFAULT_MAX_OVERSEAS,
  minBasePriceLakhs: MIN_BASE_PRICE_LAKHS,
  bidTimerMs: DEFAULT_BID_TIMER_MS,
  bidExtensionMs: DEFAULT_BID_EXTENSION_MS,
  finalizationTimerMs: DEFAULT_FINALIZATION_TIMER_MS,
  enableBasicAiFill: true,
  allocationMode: 'manual_select',
  auctionMode: 'quick',
  selectedSets: [...ALL_AUCTION_SETS],
  isOfficialRulePool: true,
  ruleModeLabel: 'official_2026',
  retentionEnabled: false,
  rtmEnabled: false,
};

export const FRANCHISES: readonly FranchiseConfig[] = [
  {
    slotIndex: 0,
    stableId: 'franchise-0',
    code: 'MI',
    name: 'Mumbai Indians',
    city: 'Mumbai',
    primaryColor: '#004BA0',
    secondaryColor: '#D1AB3E',
    emblemKey: 'trident',
    legacyCodes: ['MM'],
  },
  {
    slotIndex: 1,
    stableId: 'franchise-1',
    code: 'CSK',
    name: 'Chennai Super Kings',
    city: 'Chennai',
    primaryColor: '#EAB308',
    secondaryColor: '#00519B',
    emblemKey: 'crown',
    legacyCodes: ['CS'],
  },
  {
    slotIndex: 2,
    stableId: 'franchise-2',
    code: 'RCB',
    name: 'Royal Challengers Bengaluru',
    city: 'Bengaluru',
    primaryColor: '#C8102E',
    secondaryColor: '#D4AF37',
    emblemKey: 'lion',
    legacyCodes: ['BS'],
  },
  {
    slotIndex: 3,
    stableId: 'franchise-3',
    code: 'KKR',
    name: 'Kolkata Knight Riders',
    city: 'Kolkata',
    primaryColor: '#3A225D',
    secondaryColor: '#D4AF37',
    emblemKey: 'shield',
    legacyCodes: ['KV'],
  },
  {
    slotIndex: 4,
    stableId: 'franchise-4',
    code: 'DC',
    name: 'Delhi Capitals',
    city: 'New Delhi',
    primaryColor: '#004C93',
    secondaryColor: '#EF1B23',
    emblemKey: 'fort',
    legacyCodes: ['DS'],
  },
  {
    slotIndex: 5,
    stableId: 'franchise-5',
    code: 'SRH',
    name: 'Sunrisers Hyderabad',
    city: 'Hyderabad',
    primaryColor: '#F26522',
    secondaryColor: '#111827',
    emblemKey: 'wing',
    legacyCodes: ['HP'],
  },
  {
    slotIndex: 6,
    stableId: 'franchise-6',
    code: 'RR',
    name: 'Rajasthan Royals',
    city: 'Jaipur',
    primaryColor: '#EA1A85',
    secondaryColor: '#004BA0',
    emblemKey: 'crest',
    legacyCodes: ['JM'],
  },
  {
    slotIndex: 7,
    stableId: 'franchise-7',
    code: 'PBKS',
    name: 'Punjab Kings',
    city: 'Mullanpur',
    primaryColor: '#DD1F2D',
    secondaryColor: '#E2E8F0',
    emblemKey: 'lion',
    legacyCodes: ['PL'],
  },
  {
    slotIndex: 8,
    stableId: 'franchise-8',
    code: 'LSG',
    name: 'Lucknow Super Giants',
    city: 'Lucknow',
    primaryColor: '#0057E2',
    secondaryColor: '#F27D16',
    emblemKey: 'wing',
    legacyCodes: ['LT'],
  },
  {
    slotIndex: 9,
    stableId: 'franchise-9',
    code: 'GT',
    name: 'Gujarat Titans',
    city: 'Ahmedabad',
    primaryColor: '#1B2133',
    secondaryColor: '#B0935A',
    emblemKey: 'spark',
    legacyCodes: ['AC'],
  },
] as const;

export function resolveFranchiseConfig(slotOrIdentifier: number | string): FranchiseConfig | undefined {
  if (typeof slotOrIdentifier === 'number') {
    return FRANCHISES[slotOrIdentifier];
  }
  const normalized = slotOrIdentifier.trim().toUpperCase();
  return FRANCHISES.find(
    (f) =>
      f.code === normalized ||
      f.stableId.toUpperCase() === normalized ||
      f.name.toUpperCase() === normalized ||
      (f.legacyCodes?.includes(normalized) ?? false)
  );
}
