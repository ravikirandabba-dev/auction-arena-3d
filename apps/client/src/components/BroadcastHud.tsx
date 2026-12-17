import { useEffect, useState } from 'react';
import {
  REAL_IPL_PLAYERS_BY_ID,
  calculateMaxAllowedBidLakhs,
  computeFranchiseSquadBreakdown,
  formatInrLakhs,
  getNextBidAmountLakhs,
  isPlayerConsideredOverseas,
  type AuctioneerLanguage,
  type CameraPreset,
  type EarlyEndAuctionMode,
  type FranchiseState,
  type GraphicsQuality,
  type LineupSelectionInput,
  type MysteryBoxPublicState,
  type ParticipantInfo,
  type RoomSnapshot,
} from '@auction-arena/shared';
import {
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Crosshair,
  Gavel,
  Gift,
  Maximize2,
  Mic,
  Minimize2,
  Pause,
  Play,
  Power,
  SkipForward,
  Sliders,
  Sparkles,
  Star,
  TriangleAlert,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { soundController, type AudioVolumes } from '../audio/soundEffects';
import type { NarrationStatusSnapshot } from '../audio/auctioneerNarration';
import type { RenderPerformanceMetrics } from '../scene/ArenaScene';
import { SquadDrawer } from './SquadDrawer';
import { PlayerDirectoryDrawer } from './PlayerDirectoryDrawer';
import { FranchiseBadge } from './FranchiseBadge';
import { getReadableTextColor } from '../branding/franchiseLogos';
import { PlayingXiSelectionModal } from './PlayingXiSelectionModal';
import { FinalResultsCeremonyModal } from './FinalResultsCeremonyModal';

interface BroadcastHudProps {
  snapshot: RoomSnapshot;
  myParticipant: ParticipantInfo | null;
  myFranchise: FranchiseState | null;
  myWatchlist: Set<string>;
  remainingSeconds: number;
  serverOffsetMs: number;
  quality: GraphicsQuality;
  onQualityChange: (q: GraphicsQuality) => void;
  resolutionScale: number;
  onResolutionScaleChange: (scale: number) => void;
  adaptiveQuality: boolean;
  onToggleAdaptiveQuality: () => void;
  renderMetrics: RenderPerformanceMetrics | null;
  narrationStatus: NarrationStatusSnapshot;
  onLanguageChange: (lang: AuctioneerLanguage) => void;
  cameraPreset: CameraPreset;
  onCameraPresetChange: (preset: CameraPreset) => void;
  autoFocusBidder: boolean;
  onToggleAutoFocus: () => void;
  cinemaMode: boolean;
  onToggleCinemaMode: () => void;
  missingGlbCount: number;
  hammerFlashAt: number;
  lastRevealedBox: MysteryBoxPublicState | null;
  errorToast: string | null;
  onSetReady: (ready: boolean) => void;
  onBeginDraw: () => void;
  onSelectMysteryBox: (boxIndex: number) => void;
  onAdvancePhase: () => void;
  onSkipCeremony: () => void;
  onStartAuction: () => void;
  onNextLot: () => void;
  onTogglePause: () => void;
  onPlaceBid: (lotId: string, expectedAmountLakhs: number) => void;
  onToggleWatchlist: (playerId: string) => void;
  onEndAuctionEarly: (mode: EarlyEndAuctionMode) => void;
  onProceedToFinalization: () => void;
  onUpdateLineup: (slotIndex: number, lineup: LineupSelectionInput) => void;
  onLockLineup: (slotIndex: number, lineup: LineupSelectionInput) => Promise<boolean>;
  onFinalizeAllLineups: () => void;
}

const CAMERA_OPTIONS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'wide_auditorium', label: 'Wide Hall' },
  { id: 'opening_aerial', label: 'Aerial' },
  { id: 'mystery_box', label: 'Mystery Stage' },
  { id: 'first_person', label: '1st Person' },
  { id: 'auctioneer', label: 'Auctioneer' },
  { id: 'active_bidder', label: 'Active Bid' },
  { id: 'winning_celebration', label: 'Winner' },
  { id: 'spectator', label: 'Spectator' },
];

export function BroadcastHud({
  snapshot,
  myParticipant,
  myFranchise,
  myWatchlist,
  remainingSeconds,
  serverOffsetMs,
  quality,
  onQualityChange,
  resolutionScale,
  onResolutionScaleChange,
  adaptiveQuality,
  onToggleAdaptiveQuality,
  renderMetrics,
  narrationStatus,
  onLanguageChange,
  cameraPreset,
  onCameraPresetChange,
  autoFocusBidder,
  onToggleAutoFocus,
  cinemaMode,
  onToggleCinemaMode,
  missingGlbCount,
  hammerFlashAt,
  lastRevealedBox,
  errorToast,
  onSetReady,
  onBeginDraw,
  onSelectMysteryBox,
  onAdvancePhase,
  onSkipCeremony,
  onStartAuction,
  onNextLot,
  onTogglePause,
  onPlaceBid,
  onToggleWatchlist,
  onEndAuctionEarly,
  onProceedToFinalization,
  onUpdateLineup,
  onLockLineup,
  onFinalizeAllLineups,
}: BroadcastHudProps) {
  const [copied, setCopied] = useState(false);
  const [muted, setMuted] = useState(soundController.muted);
  const [voiceOn, setVoiceOn] = useState(soundController.voiceEnabled);
  const [volumes, setVolumes] = useState<AudioVolumes>({ ...soundController.volumes });
  const [showAudioPanel, setShowAudioPanel] = useState(false);
  const [showDisplayPanel, setShowDisplayPanel] = useState(false);
  const [showSquads, setShowSquads] = useState(false);
  const [showDirectory, setShowDirectory] = useState(false);
  const [showEndAuctionModal, setShowEndAuctionModal] = useState(false);
  const [pursesExpanded, setPursesExpanded] = useState(false);
  const [soldOverlayVisible, setSoldOverlayVisible] = useState(false);

  useEffect(() => {
    if (hammerFlashAt <= 0 || snapshot.lastOutcome?.status !== 'sold') return;
    setSoldOverlayVisible(true);
    const t = setTimeout(() => setSoldOverlayVisible(false), 3800);
    return () => clearTimeout(t);
  }, [hammerFlashAt, snapshot.lastOutcome?.status, snapshot.lastOutcome?.lotId]);

  const isHost = myParticipant?.id === snapshot.hostParticipantId;
  const activeLot = snapshot.activeLot;
  const nextBidLakhs = activeLot
    ? getNextBidAmountLakhs(activeLot.currentBidLakhs, activeLot.basePriceLakhs)
    : null;

  const isHighestBidder =
    activeLot !== null &&
    myFranchise !== null &&
    activeLot.highestBidderSlot === myFranchise.slotIndex;

  const maxAllowedBid = myFranchise
    ? calculateMaxAllowedBidLakhs(
        myFranchise.purseRemainingLakhs,
        myFranchise.squadCount,
        snapshot.settings.minSquadSize,
        snapshot.settings.minBasePriceLakhs
      )
    : 0;

  const overseasBlocked =
    Boolean(activeLot?.player && isPlayerConsideredOverseas(activeLot.player)) &&
    myFranchise !== null &&
    myFranchise.overseasCount >= snapshot.settings.maxOverseas;

  const squadFull =
    myFranchise !== null && myFranchise.squadCount >= snapshot.settings.maxSquadSize;

  const reserveBlocked =
    myFranchise !== null &&
    nextBidLakhs !== null &&
    nextBidLakhs > maxAllowedBid;

  const canBid =
    snapshot.status === 'bidding' &&
    activeLot !== null &&
    activeLot.status === 'active' &&
    myFranchise !== null &&
    myParticipant?.role !== 'spectator' &&
    !isHighestBidder &&
    !overseasBlocked &&
    !squadFull &&
    !reserveBlocked &&
    nextBidLakhs !== null;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement?.tagName === 'INPUT') return;
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        if (canBid && activeLot && nextBidLakhs !== null) {
          onPlaceBid(activeLot.id, nextBidLakhs);
        }
      } else if (e.key.toLowerCase() === 'c' && !e.repeat) {
        onToggleCinemaMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canBid, activeLot, nextBidLakhs, onPlaceBid, onToggleCinemaMode]);

  const copyInvite = () => {
    void navigator.clipboard?.writeText(snapshot.inviteCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundController.setMuted(next);
  };

  const toggleVoice = () => {
    const next = !voiceOn;
    setVoiceOn(next);
    soundController.voiceEnabled = next;
    soundController.unlockAudio();
  };

  const handleVolumeChange = (channel: keyof AudioVolumes, val: number) => {
    soundController.unlockAudio();
    soundController.setVolume(channel, val);
    setVolumes({ ...soundController.volumes });
  };

  const leadingFranchise =
    activeLot && activeLot.highestBidderSlot !== null
      ? snapshot.franchises[activeLot.highestBidderSlot]
      : null;

  // Full-Screen Cinematic Mode: keep view completely unobstructed with minimal corner pill
  if (cinemaMode) {
    return (
      <div
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          padding: '14px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
        }}
      >
        <div
          className="glass-panel"
          style={{
            pointerEvents: 'auto',
            borderRadius: '12px',
            padding: '6px 10px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          {CAMERA_OPTIONS.map((cam) => (
            <button
              key={cam.id}
              type="button"
              onClick={() => onCameraPresetChange(cam.id)}
              style={{
                border: 'none',
                borderRadius: '7px',
                padding: '4px 8px',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
                background: cameraPreset === cam.id ? 'var(--gold)' : 'rgba(255,255,255,0.08)',
                color: cameraPreset === cam.id ? '#090d16' : '#e2e8f0',
              }}
            >
              {cam.label}
            </button>
          ))}
          <button
            type="button"
            className="btn-secondary"
            onClick={onToggleCinemaMode}
            style={{ padding: '5px 10px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '5px' }}
          >
            <Minimize2 size={13} />
            <span>Exit Cinema (C)</span>
          </button>
        </div>

        {myFranchise && myParticipant?.role !== 'spectator' && (
          <button
            type="button"
            className="btn-primary"
            disabled={!canBid}
            onClick={() => {
              if (activeLot && nextBidLakhs !== null) {
                onPlaceBid(activeLot.id, nextBidLakhs);
              }
            }}
            style={{ pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: '8px' }}
          >
            <Gavel size={16} />
            <span>
              {nextBidLakhs !== null ? `Bid ${formatInrLakhs(nextBidLakhs)}` : 'Waiting'}
            </span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '12px',
      }}
    >
      {/* Top Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          flexWrap: 'wrap',
          pointerEvents: 'auto',
        }}
      >
        <div
          className="glass-panel"
          style={{
            borderRadius: '11px',
            padding: '5px 10px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <div>
            <div style={{ fontSize: '12px', fontWeight: 800, color: '#fbbf24', lineHeight: 1.2 }}>
              {snapshot.roomName}
            </div>
            <div style={{ fontSize: '10px', color: 'var(--text-muted)' }}>
              Lot {Math.min(snapshot.completedLotsCount + (activeLot?.status === 'active' ? 1 : 0), snapshot.totalLotsCount)}/{snapshot.totalLotsCount} •{' '}
              {snapshot.participants.filter((p) => p.isConnected).length} Online
              {missingGlbCount > 0 ? ` • ${missingGlbCount} GLB Models Pending` : ''}
            </div>
          </div>

          <button
            type="button"
            onClick={copyInvite}
            className="btn-secondary"
            style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 8px', fontSize: '10px' }}
          >
            <span>{snapshot.inviteCode}</span>
            {copied ? <Check size={12} color="#34d399" /> : <Copy size={12} />}
          </button>

          <button
            type="button"
            className="btn-secondary"
            onClick={() => setShowSquads((s) => !s)}
            style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 8px', fontSize: '10px' }}
          >
            <Users size={12} />
            <span>Squads</span>
          </button>

          <button
            type="button"
            className="btn-secondary"
            onClick={() => setShowDirectory((d) => !d)}
            style={{ display: 'flex', alignItems: 'center', gap: '4px', padding: '4px 8px', fontSize: '10px' }}
          >
            <BookOpen size={12} />
            <span>Players</span>
          </button>
        </div>

        {/* Camera Modes, Auto-Focus, Quality & Cinema Mode */}
        <div
          className="glass-panel"
          style={{
            borderRadius: '11px',
            padding: '5px 8px',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
            flexWrap: 'wrap',
          }}
        >
          <Camera size={13} color="#94a3b8" />
          {CAMERA_OPTIONS.map((cam) => (
            <button
              key={cam.id}
              type="button"
              onClick={() => onCameraPresetChange(cam.id)}
              style={{
                border: 'none',
                borderRadius: '6px',
                padding: '4px 7px',
                fontSize: '10px',
                fontWeight: 700,
                cursor: 'pointer',
                background: cameraPreset === cam.id ? 'var(--gold)' : 'rgba(255,255,255,0.07)',
                color: cameraPreset === cam.id ? '#090d16' : '#e2e8f0',
              }}
            >
              {cam.label}
            </button>
          ))}

          <button
            type="button"
            onClick={onToggleAutoFocus}
            className="btn-secondary"
            title="Auto-focus active bidding table"
            style={{
              padding: '4px 7px',
              fontSize: '10px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
              borderColor: autoFocusBidder ? '#38bdf8' : undefined,
              color: autoFocusBidder ? '#38bdf8' : undefined,
            }}
          >
            <Crosshair size={12} />
            <span>Auto-Bid</span>
          </button>

          <span style={{ width: '1px', height: '14px', background: 'rgba(255,255,255,0.14)', margin: '0 2px' }} />

          <Sliders size={12} color="#94a3b8" />
          <select
            aria-label="Graphics quality"
            value={quality}
            onChange={(e) => onQualityChange(e.target.value as GraphicsQuality)}
            style={{
              background: 'rgba(15, 23, 42, 0.92)',
              color: quality === 'ultra_4k' ? '#fbbf24' : '#e2e8f0',
              border: '1px solid rgba(255,255,255,0.14)',
              borderRadius: '6px',
              padding: '3px 6px',
              fontSize: '10px',
              fontWeight: 700,
            }}
          >
            <option value="low">Low</option>
            <option value="medium">Med</option>
            <option value="high">High</option>
            <option value="ultra">Ultra</option>
            <option value="ultra_4k">Ultra 4K (Opt-in)</option>
          </select>

          <button
            type="button"
            onClick={() => {
              setShowDisplayPanel((v) => !v);
              setShowAudioPanel(false);
            }}
            className="btn-secondary"
            style={{
              padding: '4px 7px',
              fontSize: '10px',
              fontVariantNumeric: 'tabular-nums',
              borderColor: showDisplayPanel ? '#38bdf8' : undefined,
              color: showDisplayPanel ? '#38bdf8' : renderMetrics && renderMetrics.fps < 30 ? '#f87171' : '#e2e8f0',
            }}
            title="Display Resolution, Scale & Adaptive GPU Settings"
          >
            {renderMetrics
              ? `${renderMetrics.fps} FPS${adaptiveQuality ? ' • Auto' : ''}`
              : adaptiveQuality
                ? 'Auto'
                : 'Display'}
          </button>

          <button type="button" onClick={toggleMute} className="btn-secondary" style={{ padding: '4px 6px' }} title="Mute / Unmute All">
            {muted ? <VolumeX size={12} color="#f87171" /> : <Volume2 size={12} />}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAudioPanel((v) => !v);
              setShowDisplayPanel(false);
            }}
            className="btn-secondary"
            style={{
              padding: '4px 7px',
              fontSize: '10px',
              borderColor: showAudioPanel ? '#38bdf8' : undefined,
              color: showAudioPanel ? '#38bdf8' : undefined,
            }}
            title="Audio Mixer Controls"
          >
            Audio
          </button>
          <button
            type="button"
            onClick={toggleVoice}
            className="btn-secondary"
            style={{ padding: '4px 6px', borderColor: voiceOn ? '#fbbf24' : undefined }}
            title="AI Auctioneer Voice"
          >
            <Mic size={12} color={voiceOn ? '#fbbf24' : '#94a3b8'} />
          </button>
          <button
            type="button"
            onClick={() => onLanguageChange(narrationStatus.language === 'en' ? 'hi' : 'en')}
            className="btn-secondary"
            style={{ padding: '4px 6px', fontSize: '10px', fontWeight: 800, color: '#38bdf8' }}
            title="Toggle AI Auctioneer Language (English / Hindi)"
          >
            {narrationStatus.language.toUpperCase()}
          </button>
          <button
            type="button"
            onClick={onToggleCinemaMode}
            className="btn-secondary"
            style={{ padding: '4px 7px', fontSize: '10px', display: 'flex', alignItems: 'center', gap: '4px' }}
            title="Full-Screen Cinematic Mode (C)"
          >
            <Maximize2 size={12} />
            <span>Cinema</span>
          </button>
        </div>
      </div>

      {showDisplayPanel && (
        <div
          className="glass-panel"
          style={{
            position: 'absolute',
            top: '64px',
            right: '14px',
            width: '264px',
            borderRadius: '12px',
            padding: '10px 12px',
            zIndex: 48,
            pointerEvents: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            fontSize: '11px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 800, color: '#38bdf8' }}>
            <span>DISPLAY & RESOLUTION</span>
            <button type="button" onClick={() => setShowDisplayPanel(false)} className="btn-secondary" style={{ padding: '2px 7px', fontSize: '10px' }}>
              Close
            </button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#cbd5e1', fontSize: '10px', fontVariantNumeric: 'tabular-nums' }}>
            <span>Buffer: {renderMetrics ? `${renderMetrics.bufferWidth}×${renderMetrics.bufferHeight}` : 'Measuring…'}</span>
            <span>DPR {renderMetrics?.dpr ?? '—'} • {renderMetrics?.fps ?? '—'} FPS</span>
          </div>
          <label style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#cbd5e1' }}>
              <span>Resolution Scale</span>
              <span>{Math.round(resolutionScale * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.65}
              max={1}
              step={0.05}
              value={resolutionScale}
              onChange={(e) => onResolutionScaleChange(Number(e.target.value))}
            />
          </label>
          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', color: '#cbd5e1', cursor: 'pointer' }}>
            <span>Adaptive GPU Quality (&lt;28 FPS)</span>
            <input
              type="checkbox"
              checked={adaptiveQuality}
              onChange={onToggleAdaptiveQuality}
            />
          </label>
          <div style={{ fontSize: '10px', color: '#94a3b8', lineHeight: 1.35 }}>
            Ultra 4K targets up to 3840×2160 internal WebGL rendering. Player &amp; logo assets display at source native resolution.
          </div>
        </div>
      )}

      {showAudioPanel && (
        <div
          className="glass-panel"
          style={{
            position: 'absolute',
            top: '64px',
            right: '14px',
            width: '252px',
            borderRadius: '12px',
            padding: '10px 12px',
            zIndex: 48,
            pointerEvents: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '7px',
            fontSize: '11px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 800, color: '#fbbf24' }}>
            <span>AUDIO &amp; AI MIXER</span>
            <button type="button" onClick={() => setShowAudioPanel(false)} className="btn-secondary" style={{ padding: '2px 7px', fontSize: '10px' }}>
              Close
            </button>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '10px', color: '#94a3b8' }}>
            <span>
              Voice: {narrationStatus.capabilities.geminiConfigured ? 'Gemini AI' : 'Template'} +{' '}
              {narrationStatus.capabilities.ttsProvider === 'gnani' ? 'Gnani TTS' : 'Web Speech'}
            </span>
            <div style={{ display: 'flex', gap: '4px' }}>
              {(['en', 'hi'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => onLanguageChange(lang)}
                  style={{
                    border: 'none',
                    borderRadius: '5px',
                    padding: '2px 6px',
                    fontSize: '10px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: narrationStatus.language === lang ? '#38bdf8' : 'rgba(255,255,255,0.08)',
                    color: narrationStatus.language === lang ? '#090d16' : '#e2e8f0',
                  }}
                >
                  {lang === 'en' ? 'EN' : 'HI'}
                </button>
              ))}
            </div>
          </div>
          {(
            [
              ['master', 'Master Volume'],
              ['voice', 'Auctioneer Voice'],
              ['environment', 'Environment'],
              ['sfx', 'SFX (3s Tick & Gavel)'],
              ['music', 'Music (Ceremony & SOLD)'],
            ] as Array<[keyof AudioVolumes, string]>
          ).map(([key, label]) => (
            <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#cbd5e1' }}>
                <span>{label}</span>
                <span>{Math.round(volumes[key] * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={volumes[key]}
                onChange={(e) => handleVolumeChange(key, Number(e.target.value))}
              />
            </label>
          ))}
        </div>
      )}

      {/* Middle Band: Collapsible Right-Side Franchise Purses Panel (never overlaps top/bottom bars) */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          justifyContent: 'flex-end',
          alignItems: 'flex-start',
          paddingTop: '8px',
          paddingBottom: '8px',
          pointerEvents: 'none',
        }}
      >
        <div
          className="glass-panel"
          style={{
            width: pursesExpanded ? '276px' : '168px',
            borderRadius: '11px',
            padding: '7px 10px',
            pointerEvents: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: '5px',
            maxHeight: '100%',
            overflowY: 'auto',
          }}
        >
          <button
            type="button"
            onClick={() => setPursesExpanded((v) => !v)}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#e2e8f0',
              padding: 0,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: '11px',
              fontWeight: 800,
              letterSpacing: '0.05em',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              {myFranchise && <FranchiseBadge config={myFranchise.config} size={18} rounded={5} />}
              <span>
                {myFranchise
                  ? `${myFranchise.config.code}: ${formatInrLakhs(myFranchise.purseRemainingLakhs)}`
                  : 'FRANCHISE PURSES'}
              </span>
            </span>
            {pursesExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>

          {pursesExpanded &&
            snapshot.franchises.map((f) => {
              const isMine = f.slotIndex === myFranchise?.slotIndex;
              const isLead = activeLot?.highestBidderSlot === f.slotIndex;
              const leadInk = isLead ? getReadableTextColor(f.config.primaryColor) : '#e2e8f0';
              const sb = computeFranchiseSquadBreakdown(
                f,
                (pid) => snapshot.playerCatalog[pid] ?? REAL_IPL_PLAYERS_BY_ID.get(pid),
                snapshot.settings
              );
              return (
                <div
                  key={f.slotIndex}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '3px',
                    padding: '6px 7px',
                    borderRadius: '7px',
                    background: isLead
                      ? f.config.primaryColor
                      : isMine
                        ? 'rgba(245, 158, 11, 0.14)'
                        : 'rgba(255,255,255,0.03)',
                    color: leadInk,
                    border: isMine ? '1px solid rgba(251, 191, 36, 0.6)' : '1px solid transparent',
                    fontSize: '10.5px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                      <FranchiseBadge config={f.config} size={18} rounded={5} />
                      <span style={{ fontWeight: 800 }}>{f.config.code}</span>
                      <span style={{ opacity: 0.78, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {f.isAi ? 'AI' : f.managerName}
                      </span>
                    </div>
                    <span style={{ fontWeight: 800, flexShrink: 0 }}>{formatInrLakhs(f.purseRemainingLakhs)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9.5px', opacity: 0.88 }}>
                    <span>
                      {sb.squadCount}/{snapshot.settings.maxSquadSize} ({sb.remainingSlots} left) • OS {sb.overseasCount}/{snapshot.settings.maxOverseas} • IND {sb.indianCount}
                    </span>
                    <span style={{ color: sb.minSquadCompleted ? '#34d399' : '#fbbf24', fontWeight: 800 }}>
                      {sb.minSquadCompleted ? '18+ ✓' : `${sb.squadCount}/18`}
                    </span>
                  </div>
                  <div style={{ fontSize: '9px', opacity: 0.75 }}>
                    BAT {sb.roleCounts.BAT} • BOWL {sb.roleCounts.BOWL} • AR {sb.roleCounts.AR} • WK {sb.roleCounts.WK}
                  </div>
                </div>
              );
            })}
        </div>
      </div>

      {soldOverlayVisible && snapshot.lastOutcome?.status === 'sold' && snapshot.lastOutcome.winningSlotIndex !== null && (() => {
        const winFranchise = snapshot.franchises[snapshot.lastOutcome.winningSlotIndex];
        if (!winFranchise) return null;
        return (
          <div
            className="glass-panel"
            style={{
              position: 'absolute',
              top: '108px',
              left: '50%',
              transform: 'translateX(-50%)',
              borderRadius: '14px',
              padding: '9px 16px',
              border: `2px solid ${winFranchise.config.secondaryColor}`,
              background: 'rgba(9, 13, 22, 0.92)',
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              zIndex: 45,
              boxShadow: '0 10px 30px rgba(0,0,0,0.45)',
            }}
          >
            <FranchiseBadge config={winFranchise.config} size={34} rounded={8} />
            <div>
              <div style={{ fontSize: '10px', fontWeight: 800, color: '#34d399', letterSpacing: '0.08em' }}>
                HAMMER DOWN • SOLD
              </div>
              <div style={{ fontSize: '14px', fontWeight: 800, color: '#ffffff' }}>
                {snapshot.lastOutcome.playerName} → {winFranchise.config.name}
              </div>
            </div>
            {snapshot.lastOutcome.finalPriceLakhs !== null && (
              <div style={{ fontSize: '16px', fontWeight: 900, color: '#fbbf24', paddingLeft: '8px' }}>
                {formatInrLakhs(snapshot.lastOutcome.finalPriceLakhs)}
              </div>
            )}
          </div>
        );
      })()}

      {errorToast && (
        <div
          style={{
            position: 'absolute',
            top: '68px',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(220, 38, 38, 0.92)',
            color: '#fff',
            padding: '8px 15px',
            borderRadius: '10px',
            fontWeight: 700,
            fontSize: '13px',
            zIndex: 50,
          }}
        >
          {errorToast}
        </div>
      )}

      {/* Compact AI Auctioneer Broadcast Caption Pill (non-blocking above bottom bar) */}
      {narrationStatus.currentCaption && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            pointerEvents: 'none',
            marginBottom: '6px',
          }}
        >
          <div
            className="glass-panel"
            style={{
              maxWidth: '720px',
              borderRadius: '999px',
              padding: '5px 14px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '11.5px',
              color: '#f8fafc',
              borderColor: narrationStatus.isSpeaking ? 'rgba(251, 191, 36, 0.55)' : undefined,
            }}
          >
            <span
              style={{
                fontSize: '9px',
                fontWeight: 900,
                padding: '2px 6px',
                borderRadius: '999px',
                background: narrationStatus.isSpeaking ? '#fbbf24' : '#334155',
                color: narrationStatus.isSpeaking ? '#090d16' : '#e2e8f0',
                letterSpacing: '0.04em',
              }}
            >
              {narrationStatus.isSpeaking ? 'AUCTIONEER LIVE' : 'COMMENTARY'} • {narrationStatus.language.toUpperCase()}
            </span>
            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {narrationStatus.currentCaption}
            </span>
          </div>
        </div>
      )}

      {/* Compact Bottom Broadcast Strip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          gap: '12px',
          flexWrap: 'wrap',
          pointerEvents: 'auto',
        }}
      >
        <div
          className="glass-panel"
          style={{
            borderRadius: '14px',
            padding: '10px 15px',
            minWidth: '300px',
            maxWidth: '500px',
            flex: '1 1 320px',
          }}
        >
          {snapshot.phase === 'LOBBY' && (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#fbbf24' }}>
                  PRE-AUCTION WAITING LOBBY • {snapshot.settings.allocationMode === 'random_draw' ? 'RANDOM MYSTERY DRAW' : 'MANUAL SEATING'}
                </span>
                <span style={{ fontSize: '11px', color: '#38bdf8', fontWeight: 700 }}>
                  {snapshot.participants.filter((p) => p.isConnected).length} Connected •{' '}
                  {snapshot.participants.filter((p) => p.isReady).length}/{snapshot.participants.length} Ready
                </span>
              </div>
              <div style={{ fontSize: '14px', fontWeight: 800, marginTop: '3px' }}>
                Invite Code: <span style={{ color: '#38bdf8' }}>{snapshot.inviteCode}</span>
                {myFranchise
                  ? ` • ${myFranchise.config.name} (${formatInrLakhs(myFranchise.purseRemainingLakhs)})`
                  : myParticipant?.role === 'spectator'
                    ? ' • Spectator Mode'
                    : ' • Franchise Drawn on Stage'}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '7px' }}>
                {snapshot.participants.map((p) => (
                  <span
                    key={p.id}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '3px 8px',
                      borderRadius: '999px',
                      fontSize: '11px',
                      background: p.isReady ? 'rgba(16, 185, 129, 0.16)' : 'rgba(255,255,255,0.06)',
                      border: `1px solid ${p.isConnected ? (p.isReady ? '#34d399' : 'rgba(255,255,255,0.18)') : '#ef4444'}`,
                      color: '#e2e8f0',
                    }}
                  >
                    <span
                      style={{
                        width: '6px',
                        height: '6px',
                        borderRadius: '999px',
                        background: p.isConnected ? '#34d399' : '#f87171',
                      }}
                    />
                    <strong>{p.displayName}</strong>
                    <span style={{ fontSize: '10px', opacity: 0.8 }}>
                      {p.role === 'host' ? 'Host' : p.role === 'spectator' ? 'Spec' : p.isReady ? 'Ready' : 'Waiting'}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {snapshot.phase === 'FRANCHISE_DRAW' && (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', fontWeight: 800, color: '#fbbf24' }}>
                <Gift size={13} />
                <span>
                  MYSTERY BOX CEREMONY •{' '}
                  {myFranchise
                    ? `YOU DREW ${myFranchise.config.name.toUpperCase()} (${myFranchise.config.code})`
                    : myParticipant?.role === 'spectator'
                      ? 'SPECTATING DRAW'
                      : 'SELECT AN OBSIDIAN MYSTERY BOX ON STAGE OR BELOW'}
                </span>
              </div>

              {lastRevealedBox && lastRevealedBox.isOpened && lastRevealedBox.revealedSlotIndex !== null && (() => {
                const revF = snapshot.franchises[lastRevealedBox.revealedSlotIndex];
                if (!revF) return null;
                return (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '10px',
                      marginTop: '6px',
                      padding: '6px 10px',
                      borderRadius: '10px',
                      background: 'rgba(15, 23, 42, 0.86)',
                      border: `1px solid ${revF.config.secondaryColor}`,
                    }}
                  >
                    <FranchiseBadge config={revF.config} size={30} rounded={7} />
                    <div style={{ fontSize: '12px' }}>
                      <div style={{ fontWeight: 800, color: '#ffffff' }}>
                        Box #{lastRevealedBox.boxIndex + 1} → {revF.config.name}
                      </div>
                      <div style={{ fontSize: '11px', color: '#fbbf24' }}>
                        Manager: {lastRevealedBox.openedByName} • Purse: {formatInrLakhs(revF.purseRemainingLakhs)}
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '7px' }}>
                {snapshot.mysteryBoxes.map((box) => {
                  const boxFranchise =
                    box.isOpened && box.revealedSlotIndex !== null
                      ? snapshot.franchises[box.revealedSlotIndex]
                      : null;
                  const canPick =
                    !box.isOpened &&
                    myParticipant?.role !== 'spectator' &&
                    myParticipant?.assignedSlot === null;
                  return (
                    <button
                      key={box.boxIndex}
                      type="button"
                      disabled={!canPick}
                      onClick={() => onSelectMysteryBox(box.boxIndex)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '4px 8px',
                        borderRadius: '8px',
                        border: box.isOpened
                          ? `1px solid ${boxFranchise?.config.secondaryColor ?? '#64748b'}`
                          : canPick
                            ? '1.5px solid #fbbf24'
                            : '1px solid rgba(255,255,255,0.12)',
                        background: box.isOpened
                          ? 'rgba(15, 23, 42, 0.9)'
                          : canPick
                            ? 'linear-gradient(135deg, rgba(245, 158, 11, 0.25), rgba(15, 23, 42, 0.9))'
                            : 'rgba(255,255,255,0.04)',
                        color: box.isOpened ? '#cbd5e1' : '#fde68a',
                        fontSize: '11px',
                        fontWeight: 800,
                        cursor: canPick ? 'pointer' : 'default',
                      }}
                    >
                      {boxFranchise ? (
                        <>
                          <FranchiseBadge config={boxFranchise.config} size={16} rounded={4} />
                          <span>{boxFranchise.config.code}</span>
                        </>
                      ) : (
                        <span>Box #{box.boxIndex + 1}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {snapshot.phase === 'TEAM_INTRODUCTION' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              {myFranchise && <FranchiseBadge config={myFranchise.config} size={38} rounded={9} />}
              <div>
                <div style={{ fontSize: '11px', fontWeight: 800, color: '#34d399' }}>
                  FRANCHISE OWNER ARRIVAL
                </div>
                <div style={{ fontSize: '15px', fontWeight: 800, marginTop: '2px' }}>
                  {myFranchise
                    ? `Welcome ${myParticipant?.displayName ?? 'Owner'} • ${myFranchise.config.name}`
                    : 'Assigned Managers Taking Their Seats'}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Your table team welcomes you • Starting Purse: {formatInrLakhs(myFranchise?.purseRemainingLakhs ?? 13000)}
                </div>
              </div>
            </div>
          )}

          {snapshot.phase === 'OPENING_CEREMONY' && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Sparkles size={20} color="#fbbf24" />
              <div>
                <div style={{ fontSize: '11px', fontWeight: 800, color: '#fbbf24' }}>
                  CINEMATIC OPENING CEREMONY
                </div>
                <div style={{ fontSize: '14px', fontWeight: 800, marginTop: '2px' }}>
                  10 IPL Franchises • ₹130 Cr Each • {snapshot.totalLotsCount} Eligible Players
                </div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Stage spotlight active — preparing marquee player lot shortly...
                </div>
              </div>
            </div>
          )}

          {snapshot.phase === 'AUCTION_COMPLETED' && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: '11px', fontWeight: 800, color: '#34d399' }}>AUCTION COMPLETED</div>
                <div style={{ fontSize: '14px', fontWeight: 800, marginTop: '2px' }}>
                  {snapshot.completedLotsCount} lots settled. Preparing Playing XI Selection...
                </div>
              </div>
              {isHost && (
                <button type="button" className="btn-primary" onClick={onProceedToFinalization} style={{ padding: '7px 12px', fontSize: '12px' }}>
                  Proceed to Playing XI
                </button>
              )}
            </div>
          )}

          {snapshot.phase === 'SQUAD_FINALIZATION' && (
            <div>
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#38bdf8' }}>SQUAD FINALIZATION</div>
              <div style={{ fontSize: '14px', fontWeight: 800, marginTop: '2px' }}>
                {Object.values(snapshot.lineups).filter((l) => l.isLocked).length}/10 Playing XIs Locked
              </div>
            </div>
          )}

          {snapshot.phase === 'FINAL_RESULTS' && snapshot.finalResults && (
            <div>
              <div style={{ fontSize: '11px', fontWeight: 800, color: snapshot.finalResults.isOfficialRuleEligible ? '#fbbf24' : '#f87171' }}>
                FINAL CHAMPIONSHIP RESULTS
              </div>
              <div style={{ fontSize: '14px', fontWeight: 800, marginTop: '2px' }}>
                {snapshot.finalResults.championTitle}
              </div>
            </div>
          )}

          {activeLot && snapshot.phase === 'AUCTION_ACTIVE' && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '3px' }}>
                  <span
                    style={{
                      background: '#f59e0b',
                      color: '#090d16',
                      fontWeight: 800,
                      fontSize: '10px',
                      padding: '2px 6px',
                      borderRadius: '5px',
                    }}
                  >
                    {activeLot.player.role}
                  </span>
                  <span style={{ fontSize: '11px', color: activeLot.player.isOverseas ? '#38bdf8' : '#34d399', fontWeight: 700 }}>
                    {activeLot.player.nationality}
                  </span>
                  <span style={{ fontSize: '11px', fontWeight: 800, color: '#fbbf24' }}>
                    ★ {snapshot.settings.auctionMode === 'prime_legends' ? activeLot.player.rating.primeRating : activeLot.player.rating.overallRating}/100
                    {activeLot.player.rating.isManualRatingOverride ? ' (Override)' : ''}
                  </span>
                  <span style={{ fontSize: '11px', color: remainingSeconds <= 4 ? '#f87171' : '#fbbf24', fontWeight: 800 }}>
                    • {snapshot.status === 'paused' ? 'PAUSED' : activeLot.status === 'active' ? `${remainingSeconds}s` : activeLot.status.toUpperCase()}
                  </span>
                  <button
                    type="button"
                    onClick={() => onToggleWatchlist(activeLot.player.id)}
                    style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, color: myWatchlist.has(activeLot.player.id) ? '#fbbf24' : '#64748b' }}
                    title="Toggle private watchlist"
                  >
                    <Star size={13} fill={myWatchlist.has(activeLot.player.id) ? '#fbbf24' : 'none'} />
                  </button>
                </div>
                <div style={{ fontSize: '17px', fontWeight: 800 }}>{activeLot.player.fullName}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                  Base {formatInrLakhs(activeLot.basePriceLakhs)} • {activeLot.player.careerStats.matches}M • {activeLot.player.careerStats.runs}R • {activeLot.player.careerStats.wickets}W
                </div>
              </div>

              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '10px', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '5px', justifyContent: 'flex-end' }}>
                  {leadingFranchise && <FranchiseBadge config={leadingFranchise.config} size={16} rounded={4} />}
                  <span>
                    {leadingFranchise ? `LEAD: ${leadingFranchise.config.code}` : 'OPENING'}
                  </span>
                </div>
                <div style={{ fontSize: '20px', fontWeight: 900, color: '#fbbf24' }}>
                  {activeLot.currentBidLakhs !== null
                    ? formatInrLakhs(activeLot.currentBidLakhs)
                    : formatInrLakhs(activeLot.basePriceLakhs)}
                </div>
              </div>
            </div>
          )}
        </div>

        <div
          className="glass-panel"
          style={{
            borderRadius: '14px',
            padding: '10px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          {snapshot.phase === 'LOBBY' && myParticipant && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onSetReady(!myParticipant.isReady)}
              style={{
                borderColor: myParticipant.isReady ? '#34d399' : undefined,
                color: myParticipant.isReady ? '#34d399' : undefined,
              }}
            >
              {myParticipant.isReady ? 'Ready ✓' : 'Mark Ready'}
            </button>
          )}

          {isHost && snapshot.phase === 'LOBBY' && (
            <>
              <button type="button" className="btn-primary" onClick={onBeginDraw}>
                {snapshot.settings.allocationMode === 'random_draw'
                  ? 'Begin Franchise Draw'
                  : 'Start Opening Ceremony'}
              </button>
              {snapshot.settings.allocationMode === 'manual_select' && (
                <button type="button" className="btn-secondary" onClick={onStartAuction}>
                  Direct Start
                </button>
              )}
            </>
          )}

          {isHost &&
            (snapshot.phase === 'FRANCHISE_DRAW' ||
              snapshot.phase === 'TEAM_INTRODUCTION' ||
              snapshot.phase === 'OPENING_CEREMONY') && (
              <>
                <button type="button" className="btn-secondary" onClick={onAdvancePhase}>
                  Next Phase
                </button>
                <button type="button" className="btn-primary" onClick={onSkipCeremony}>
                  Skip to Auction
                </button>
              </>
            )}

          {isHost && (snapshot.status === 'bidding' || snapshot.status === 'paused') && (
            <>
              <button type="button" className="btn-secondary" onClick={onTogglePause}>
                {snapshot.status === 'paused' ? <Play size={14} /> : <Pause size={14} />}
              </button>
              {activeLot && activeLot.status !== 'active' && (
                <button type="button" className="btn-secondary" onClick={onNextLot} style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <SkipForward size={14} />
                  <span>Next</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowEndAuctionModal(true)}
                style={{
                  border: '1px solid rgba(248, 113, 113, 0.7)',
                  background: '#dc2626',
                  color: '#ffffff',
                  borderRadius: '10px',
                  padding: '8px 12px',
                  fontWeight: 800,
                  fontSize: '12px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '5px',
                }}
                title="End Auction Early (Host Only)"
              >
                <Power size={13} />
                <span>End Auction</span>
              </button>
            </>
          )}

          {myFranchise && myParticipant?.role !== 'spectator' && (
            <button
              type="button"
              className="btn-primary"
              disabled={!canBid}
              onClick={() => {
                if (activeLot && nextBidLakhs !== null) {
                  onPlaceBid(activeLot.id, nextBidLakhs);
                }
              }}
              style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', padding: '11px 18px' }}
            >
              <Gavel size={16} />
              <span>
                {isHighestBidder
                  ? 'Holding Highest Bid'
                  : overseasBlocked
                    ? 'Overseas Cap (8/8)'
                    : squadFull
                      ? 'Squad Full (25/25)'
                      : reserveBlocked
                        ? 'Reserve for Min 18'
                        : nextBidLakhs !== null
                          ? `Raise Paddle • ${formatInrLakhs(nextBidLakhs)}`
                          : 'Waiting'}
              </span>
            </button>
          )}
        </div>
      </div>

      {showEndAuctionModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 65,
            background: 'rgba(4, 7, 15, 0.78)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '18px',
            pointerEvents: 'auto',
          }}
        >
          <div className="glass-panel" style={{ width: '100%', maxWidth: '470px', borderRadius: '16px', padding: '20px', border: '1px solid rgba(239, 68, 68, 0.45)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '9px', color: '#f87171', fontWeight: 900, fontSize: '16px', marginBottom: '10px' }}>
              <TriangleAlert size={20} />
              <span>End Auction Early?</span>
            </div>
            <ul style={{ margin: '0 0 14px 18px', padding: 0, fontSize: '12.5px', color: '#e2e8f0', lineHeight: 1.55 }}>
              <li>The current active lot will conclude safely before closing.</li>
              <li>All player purchases already completed will be preserved.</li>
              <li>All teams will proceed to Playing XI &amp; Squad Finalization.</li>
              <li>Teams with incomplete (&lt; {snapshot.settings.minSquadSize}) or illegal squads will be marked ineligible for official-rule rankings.</li>
            </ul>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <button
                type="button"
                onClick={() => {
                  setShowEndAuctionModal(false);
                  onEndAuctionEarly('end_now');
                }}
                style={{
                  background: '#dc2626',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '10px',
                  padding: '10px 14px',
                  fontWeight: 800,
                  fontSize: '13px',
                  cursor: 'pointer',
                }}
              >
                End Auction Now &amp; Preserve Squads
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setShowEndAuctionModal(false);
                  onEndAuctionEarly('squad_completion_round');
                }}
                style={{ padding: '9px 14px', fontSize: '12px', color: '#fbbf24', borderColor: 'rgba(251, 191, 36, 0.4)' }}
              >
                Run Squad-Completion Round (for Teams &lt; {snapshot.settings.minSquadSize} Players)
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowEndAuctionModal(false)}
                style={{ padding: '8px 14px', fontSize: '12px' }}
              >
                Cancel &amp; Continue Auction
              </button>
            </div>
          </div>
        </div>
      )}

      {snapshot.phase === 'SQUAD_FINALIZATION' && (
        <PlayingXiSelectionModal
          snapshot={snapshot}
          myFranchise={myFranchise}
          isHost={isHost}
          serverOffsetMs={serverOffsetMs}
          onUpdateLineup={onUpdateLineup}
          onLockLineup={onLockLineup}
          onFinalizeAll={onFinalizeAllLineups}
        />
      )}

      {snapshot.phase === 'FINAL_RESULTS' && snapshot.finalResults && (
        <FinalResultsCeremonyModal
          snapshot={snapshot}
          results={snapshot.finalResults}
          mySlotIndex={myFranchise?.slotIndex ?? null}
        />
      )}

      {showSquads && (
        <SquadDrawer
          snapshot={snapshot}
          mySlotIndex={myFranchise?.slotIndex ?? null}
          onClose={() => setShowSquads(false)}
        />
      )}

      {showDirectory && (
        <PlayerDirectoryDrawer
          watchlist={myWatchlist}
          onToggleWatchlist={onToggleWatchlist}
          onClose={() => setShowDirectory(false)}
        />
      )}
    </div>
  );
}
