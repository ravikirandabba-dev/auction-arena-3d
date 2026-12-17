export type PlayerRole = 'BAT' | 'BOWL' | 'AR' | 'WK';

export type BowlingCategory = 'fast' | 'spin' | 'none' | 'unknown';

export type AuctionMode = 'quick' | 'full_historical' | 'prime_legends';

export type AuctionSetCategory =
  | 'marquee'
  | 'batters'
  | 'wicketkeepers'
  | 'all_rounders'
  | 'fast_bowlers'
  | 'spin_bowlers'
  | 'bowlers'
  | 'uncapped'
  | 'unsold';

export type RatingConfidence = 'high' | 'medium' | 'low';

export type RoomStatus = 'lobby' | 'ceremony' | 'bidding' | 'paused' | 'completed';

export type RoomPhase =
  | 'LOBBY'
  | 'FRANCHISE_DRAW'
  | 'TEAM_INTRODUCTION'
  | 'OPENING_CEREMONY'
  | 'AUCTION_ACTIVE'
  | 'AUCTION_COMPLETED'
  | 'SQUAD_FINALIZATION'
  | 'FINAL_RESULTS';

export type EarlyEndAuctionMode = 'end_now' | 'squad_completion_round';
export type RuleModeLabel = 'official_2026' | 'relaxed_exhibition';

export type AllocationMode = 'random_draw' | 'manual_select';

export type LotStatus = 'queued' | 'active' | 'sold' | 'unsold';

export type ParticipantRole = 'host' | 'player' | 'spectator';

export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra' | 'ultra_4k';

export type AuctioneerLanguage = 'en' | 'hi';

export type AuctioneerCueType =
  | 'opening_welcome'
  | 'franchise_intro'
  | 'lot_intro'
  | 'bid_call'
  | 'bidding_war'
  | 'final_call'
  | 'sold'
  | 'unsold'
  | 'champion_crowned';

export interface AuctioneerCommentaryResponse {
  id: string;
  cueType: AuctioneerCueType;
  language: AuctioneerLanguage;
  text: string;
  source: 'gemini' | 'template';
  ttsProvider: 'gnani' | 'web_speech';
  audioBase64?: string | null;
  audioMimeType?: string | null;
}

export interface AuctioneerCapabilities {
  geminiConfigured: boolean;
  ttsProvider: 'gnani' | 'web_speech';
  languages: AuctioneerLanguage[];
}

export type CameraPreset =
  | 'opening_aerial'
  | 'wide_auditorium'
  | 'first_person'
  | 'auctioneer'
  | 'active_bidder'
  | 'winning_celebration'
  | 'spectator'
  | 'mystery_box';

export interface FranchiseConfig {
  slotIndex: number;
  stableId: string;
  code: string;
  name: string;
  city: string;
  primaryColor: string;
  secondaryColor: string;
  emblemKey: string;
  legacyCodes?: readonly string[];
}

export interface PlayerSeasonSummary {
  seasonYear: number;
  teamCode?: string | null;
  matches: number | null;
  runs: number | null;
  battingAvg?: number | null;
  strikeRate: number | null;
  wickets: number | null;
  economyRate: number | null;
  bestBowling?: string | null;
  dataStatus: 'verified' | 'missing' | 'placeholder';
}

export interface PlayerCareerStats {
  matches: number;
  innings: number;
  runs: number;
  notOuts: number;
  battingAvg: number | null;
  strikeRate: number | null;
  highestScore: number | null;
  highestScoreNotOut: boolean;
  hundreds: number;
  fifties: number;
  fours: number;
  sixes: number;
  wickets: number;
  ballsBowled: number;
  runsConceded: number;
  bowlingAvg: number | null;
  economyRate: number | null;
  bowlingStrikeRate: number | null;
  bestBowlingDisplay: string | null;
  catches: number;
  stumpings: number;
}

export interface HistoricalAuctionRecord {
  year: number;
  status: 'sold' | 'retained' | 'unsold' | 'unknown';
  team: string | null;
  priceLakhs: number | null;
  basePriceLakhs: number | null;
  source: string;
}

export interface PlayerRatingSummary {
  careerRating: number;
  primeRating: number;
  overallRating: number;
  battingRating: number;
  bowlingRating: number;
  fieldingRating: number;
  confidence: RatingConfidence;
  isManualRatingOverride?: boolean;
  statisticalRatings?: {
    careerRating: number;
    primeRating: number;
    overallRating: number;
  };
  disclaimer: string;
}

export interface PlayerProfile {
  id: string;
  slug: string;
  fullName: string;
  shortName?: string;
  dateOfBirth: string | null;
  age: number | null;
  nationality: string;
  isOverseas: boolean;
  cappedStatus: 'capped' | 'uncapped' | 'unknown';
  role: PlayerRole;
  bowlingCategory: BowlingCategory;
  battingStyle: string;
  bowlingStyle: string;
  seasonsPlayed: number[];
  previousFranchises: string[];
  basePriceLakhs: number;
  photoUrl: string | null;
  photoAttribution: string | null;
  isPlaceholderStats: boolean;
  statsProvenance: string;
  dataStatus: 'verified_match_and_bio' | 'verified_match_partial_bio' | 'auction_record_only' | 'placeholder';
  auctionSet: AuctionSetCategory;
  rating: PlayerRatingSummary;
  careerStats: PlayerCareerStats;
  seasonStats: PlayerSeasonSummary[];
  historicalAuctions: HistoricalAuctionRecord[];
  recentStats: PlayerSeasonSummary | null;
}

export interface FranchiseState {
  slotIndex: number;
  config: FranchiseConfig;
  participantId: string | null;
  managerName: string;
  isAi: boolean;
  isConnected: boolean;
  purseRemainingLakhs: number;
  totalSpentLakhs: number;
  squadCount: number;
  overseasCount: number;
  rosterPlayerIds: string[];
  purchasePricesByPlayerId: Record<string, number>;
}

export interface SquadRoleCounts {
  BAT: number;
  BOWL: number;
  AR: number;
  WK: number;
}

export interface FranchiseSquadBreakdown {
  squadCount: number;
  remainingSlots: number;
  overseasCount: number;
  remainingOverseasSlots: number;
  indianCount: number;
  unknownNationalityCount: number;
  minSquadCompleted: boolean;
  roleCounts: SquadRoleCounts;
}

export interface LineupSelectionInput {
  startingXiIds: string[];
  substituteIds: string[];
  impactPlayerId: string | null;
  captainId: string | null;
  wicketkeeperId: string | null;
}

export interface TacticalAdviceItem {
  id: string;
  message: string;
  satisfied: boolean;
}

export interface LineupValidationResult {
  isValid: boolean;
  errors: string[];
  startingXiCount: number;
  overseasXiCount: number;
  indianXiCount: number;
  overseasImpactAllowed: boolean;
  tacticalAdvice: TacticalAdviceItem[];
}

export interface FinalizedLineupState extends LineupSelectionInput {
  slotIndex: number;
  isLocked: boolean;
  lockedAtMs: number | null;
  autoSelected: boolean;
  autoSelectedReason: 'ai_optimal' | 'timeout_autofill' | 'manual' | null;
  validation: LineupValidationResult;
}

export interface FranchisePurchaseSummary {
  playerId: string;
  playerName: string;
  priceLakhs: number;
  rating: number;
  valueRatio: number;
}

export interface FranchiseEvaluation {
  slotIndex: number;
  franchiseCode: string;
  franchiseName: string;
  managerName: string;
  isAi: boolean;
  rank: number | null;
  isEligible: boolean;
  isChampion: boolean;
  isJointWinner: boolean;
  ineligibilityReasons: string[];
  ratingModeUsed: 'career' | 'prime';
  teamRatingRaw: number;
  teamRatingRounded: number;
  squadCount: number;
  overseasCount: number;
  indianCount: number;
  startingXiIds: string[];
  substituteIds: string[];
  impactPlayerId: string | null;
  captainId: string | null;
  wicketkeeperId: string | null;
  overallSquadRating: number;
  battingStrength: number;
  bowlingStrength: number;
  allRounderStrength: number;
  wicketkeepingStrength: number;
  benchStrength: number;
  totalSpentLakhs: number;
  purseRemainingLakhs: number;
  mostExpensivePurchase: FranchisePurchaseSummary | null;
  bestValuePurchase: FranchisePurchaseSummary | null;
}

export interface FinalResultsSummary {
  declaredAtMs: number;
  ratingModeUsed: 'career' | 'prime';
  endedEarlyByHost: boolean;
  isOfficialRuleEligible: boolean;
  championSlotIndices: number[];
  isJointChampion: boolean;
  championTitle: string;
  evaluations: FranchiseEvaluation[];
}

export interface BidEventRecord {
  id: string;
  lotId: string;
  slotIndex: number;
  franchiseCode: string;
  amountLakhs: number;
  sequenceNum: number;
  isAiBid: boolean;
  serverTimestampMs: number;
}

export interface AuctionLotState {
  id: string;
  lotOrder: number;
  player: PlayerProfile;
  status: LotStatus;
  basePriceLakhs: number;
  currentBidLakhs: number | null;
  highestBidderSlot: number | null;
  winningSlotIndex: number | null;
  finalPriceLakhs: number | null;
  bidSequence: number;
  endsAtMs: number | null;
  recentBids: BidEventRecord[];
}

export interface ParticipantInfo {
  id: string;
  displayName: string;
  role: ParticipantRole;
  assignedSlot: number | null;
  isConnected: boolean;
  isReady: boolean;
}

export interface MysteryBoxPublicState {
  boxIndex: number;
  isOpened: boolean;
  openedByParticipantId: string | null;
  openedByName: string | null;
  openedAtMs: number | null;
  revealedSlotIndex: number | null;
  revealedFranchiseCode: string | null;
  revealedFranchiseName: string | null;
}

export interface CeremonyState {
  phaseStartedAtMs: number;
  phaseEndsAtMs: number | null;
  spotlightSlotIndex: number | null;
  lastRevealedBoxIndex: number | null;
  lastRevealAtMs: number | null;
  drawCompletedAtMs: number | null;
}

export interface RoomSettings {
  initialPurseLakhs: number;
  minSquadSize: number;
  maxSquadSize: number;
  maxOverseas: number;
  minBasePriceLakhs: number;
  bidTimerMs: number;
  bidExtensionMs: number;
  finalizationTimerMs: number;
  enableBasicAiFill: boolean;
  allocationMode: AllocationMode;
  auctionMode: AuctionMode;
  selectedSets: AuctionSetCategory[];
  isOfficialRulePool: boolean;
  ruleModeLabel: RuleModeLabel;
  retentionEnabled: boolean;
  rtmEnabled: boolean;
}

export interface LastHammerOutcome {
  lotId: string;
  playerName: string;
  status: 'sold' | 'unsold';
  winningSlotIndex: number | null;
  winningFranchiseCode: string | null;
  winningFranchiseName: string | null;
  finalPriceLakhs: number | null;
  resolvedAtMs: number;
}

export interface RoomSnapshot {
  roomId: string;
  inviteCode: string;
  roomName: string;
  status: RoomStatus;
  phase: RoomPhase;
  serverNowMs: number;
  hostParticipantId: string;
  settings: RoomSettings;
  franchises: FranchiseState[];
  participants: ParticipantInfo[];
  mysteryBoxes: MysteryBoxPublicState[];
  ceremony: CeremonyState | null;
  activeLot: AuctionLotState | null;
  completedLotsCount: number;
  totalLotsCount: number;
  upcomingPlayers: Array<{
    lotOrder: number;
    playerId: string;
    fullName: string;
    role: PlayerRole;
    nationality: string;
    isOverseas: boolean;
    basePriceLakhs: number;
    auctionSet: AuctionSetCategory;
    overallRating: number;
    primeRating: number;
  }>;
  history: LastHammerOutcome[];
  lastOutcome: LastHammerOutcome | null;
  watchlists: Record<string, string[]>;
  playerCatalog: Record<string, PlayerProfile>;
  terminationRequested: boolean;
  endedEarlyByHost: boolean;
  squadCompletionRoundActive: boolean;
  finalizationEndsAtMs: number | null;
  lineups: Record<number, FinalizedLineupState>;
  finalResults: FinalResultsSummary | null;
}

export interface CreateRoomPayload {
  roomName: string;
  displayName: string;
  preferredSlot?: number;
  enableBasicAiFill?: boolean;
  allocationMode?: AllocationMode;
  auctionMode?: AuctionMode;
  selectedSets?: AuctionSetCategory[];
  finalizationTimerMs?: number;
  basePriceOverrides?: Record<string, number>;
}

export interface JoinRoomPayload {
  inviteCode: string;
  displayName: string;
  asSpectator?: boolean;
  reconnectToken?: string;
}

export interface JoinRoomSuccess {
  ok: true;
  participantId: string;
  reconnectToken: string;
  snapshot: RoomSnapshot;
}

export interface ActionError {
  ok: false;
  code: string;
  message: string;
}

export interface PlaceBidPayload {
  roomId: string;
  lotId: string;
  expectedAmountLakhs: number;
}

export interface SimpleSuccess {
  ok: true;
}

export type JoinRoomAck = JoinRoomSuccess | ActionError;
export type SimpleAck = SimpleSuccess | ActionError;

export interface ClientToServerEvents {
  'room:create': (payload: CreateRoomPayload, ack: (res: JoinRoomAck) => void) => void;
  'room:join': (payload: JoinRoomPayload, ack: (res: JoinRoomAck) => void) => void;
  'room:set_ready': (payload: { roomId: string; ready: boolean }, ack: (res: SimpleAck) => void) => void;
  'room:begin_draw': (payload: { roomId: string }, ack: (res: SimpleAck) => void) => void;
  'mystery:select_box': (
    payload: { roomId: string; boxIndex: number },
    ack: (res: SimpleAck) => void
  ) => void;
  'room:advance_phase': (payload: { roomId: string }, ack: (res: SimpleAck) => void) => void;
  'room:skip_ceremony': (payload: { roomId: string }, ack: (res: SimpleAck) => void) => void;
  'room:start': (payload: { roomId: string }, ack: (res: SimpleAck) => void) => void;
  'room:next_lot': (payload: { roomId: string }, ack: (res: SimpleAck) => void) => void;
  'room:toggle_pause': (payload: { roomId: string }, ack: (res: SimpleAck) => void) => void;
  'bid:place': (payload: PlaceBidPayload, ack: (res: SimpleAck) => void) => void;
  'watchlist:toggle': (
    payload: { roomId: string; playerId: string },
    ack: (res: SimpleAck) => void
  ) => void;
  'room:end_auction': (
    payload: { roomId: string; mode: EarlyEndAuctionMode },
    ack: (res: SimpleAck) => void
  ) => void;
  'room:proceed_to_finalization': (
    payload: { roomId: string },
    ack: (res: SimpleAck) => void
  ) => void;
  'lineup:update': (
    payload: { roomId: string; slotIndex: number; lineup: LineupSelectionInput },
    ack: (res: SimpleAck) => void
  ) => void;
  'lineup:lock': (
    payload: { roomId: string; slotIndex: number; lineup: LineupSelectionInput },
    ack: (res: SimpleAck) => void
  ) => void;
  'lineup:finalize_all': (payload: { roomId: string }, ack: (res: SimpleAck) => void) => void;
}

export interface ServerToClientEvents {
  'room:snapshot': (snapshot: RoomSnapshot) => void;
  'room:phase_changed': (event: { roomId: string; phase: RoomPhase; status: RoomStatus }) => void;
  'mystery:box_revealed': (event: {
    roomId: string;
    box: MysteryBoxPublicState;
    participantName: string;
  }) => void;
  'bid:accepted': (event: {
    roomId: string;
    lotId: string;
    bid: BidEventRecord;
    endsAtMs: number;
  }) => void;
  'lot:resolved': (event: {
    roomId: string;
    outcome: LastHammerOutcome;
  }) => void;
  'auction:champion_declared': (event: {
    roomId: string;
    results: FinalResultsSummary;
  }) => void;
  'room:error': (error: { code: string; message: string }) => void;
}
