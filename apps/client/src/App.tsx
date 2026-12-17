import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import type { CameraPreset, GraphicsQuality, RoomPhase } from '@auction-arena/shared';
import { useAuctionClient } from './state/useAuctionClient';
import { LobbyScreen } from './components/LobbyScreen';
import { BetaAccessGate } from './components/BetaAccessGate';
import { BroadcastHud } from './components/BroadcastHud';
import type { RenderPerformanceMetrics } from './scene/ArenaScene';
import { useCharacterAssetReport } from './scene/HumanCharacter';
import { setOfficialLogosEnabled } from './branding/franchiseLogos';
import {
  getServerBaseUrl,
  getStoredBetaToken,
  setStoredBetaToken,
} from './config/serverUrl';

const ArenaScene = lazy(() =>
  import('./scene/ArenaScene').then((m) => ({ default: m.ArenaScene }))
);
import { soundController } from './audio/soundEffects';
import {
  auctioneerNarration,
  type NarrationStatusSnapshot,
} from './audio/auctioneerNarration';

const EXPECTED_GLB_ASSETS = [
  '/assets/models/auctioneer.glb',
  '/assets/models/rep_1.glb',
  '/assets/models/rep_2.glb',
  '/assets/models/rep_3.glb',
  '/assets/models/rep_4.glb',
  '/assets/models/staff_1.glb',
  '/assets/models/spectator_1.glb',
];

function selectDefaultGraphicsPreset(): GraphicsQuality {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'medium';
  }
  const cores = navigator.hardwareConcurrency || 4;
  const memGb = (navigator as unknown as { deviceMemory?: number }).deviceMemory || 8;
  const isSmallViewport = window.innerWidth < 1100;
  return isSmallViewport || cores <= 6 || memGb <= 4 ? 'medium' : 'high';
}

export function App() {
  const [betaLoading, setBetaLoading] = useState(true);
  const [betaGateRequired, setBetaGateRequired] = useState(false);
  const [betaAuthenticated, setBetaAuthenticated] = useState(false);
  const [betaToken, setBetaToken] = useState<string | null>(() => getStoredBetaToken());

  useEffect(() => {
    let active = true;
    fetch(`${getServerBaseUrl()}/api/client-config`, {
      credentials: 'include',
      headers: betaToken ? { 'x-beta-session': betaToken } : undefined,
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as {
          betaGateRequired?: boolean;
          betaAuthenticated?: boolean;
          officialLogosEnabled?: boolean;
        };
      })
      .then((cfg) => {
        if (!active || !cfg) return;
        setOfficialLogosEnabled(cfg.officialLogosEnabled !== false);
        const required = Boolean(cfg.betaGateRequired);
        setBetaGateRequired(required);
        setBetaAuthenticated(!required || Boolean(cfg.betaAuthenticated));
      })
      .catch(() => {
        // Offline / Vite standalone dev keeps default open access
        if (active) {
          setBetaGateRequired(false);
          setBetaAuthenticated(true);
        }
      })
      .finally(() => {
        if (active) setBetaLoading(false);
      });
    return () => {
      active = false;
    };
  }, [betaToken]);

  const handleBetaAuthRequired = useCallback(() => {
    setStoredBetaToken(null);
    setBetaToken(null);
    setBetaGateRequired(true);
    setBetaAuthenticated(false);
  }, []);

  const canEnterArena = !betaLoading && (!betaGateRequired || betaAuthenticated);

  const {
    connected,
    snapshot,
    myParticipant,
    myFranchise,
    myWatchlist,
    serverOffsetMs,
    errorToast,
    pulseSlot,
    hammerFlashAt,
    lastRevealedBox,
    createRoom,
    joinRoom,
    setReady,
    beginDraw,
    selectMysteryBox,
    advancePhase,
    skipCeremony,
    startAuction,
    nextLot,
    togglePause,
    placeBid,
    toggleWatchlist,
    endAuctionEarly,
    proceedToFinalization,
    updateLineup,
    lockLineup,
    finalizeAllLineups,
  } = useAuctionClient({
    enabled: canEnterArena,
    betaToken,
    onBetaAuthRequired: handleBetaAuthRequired,
  });

  const [quality, setQuality] = useState<GraphicsQuality>(selectDefaultGraphicsPreset);
  const [resolutionScale, setResolutionScale] = useState<number>(1);
  const [adaptiveQuality, setAdaptiveQuality] = useState<boolean>(true);
  const [renderMetrics, setRenderMetrics] = useState<RenderPerformanceMetrics | null>(null);
  const [narrationStatus, setNarrationStatus] = useState<NarrationStatusSnapshot>(() =>
    auctioneerNarration.getSnapshot()
  );
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('wide_auditorium');
  const [autoFocusBidder, setAutoFocusBidder] = useState(false);
  const [cinemaMode, setCinemaMode] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);

  const handleManualQualityChange = useCallback((nextQuality: GraphicsQuality) => {
    setQuality(nextQuality);
    if (nextQuality === 'ultra_4k') {
      setAdaptiveQuality(false);
    }
  }, []);

  useEffect(() => {
    return auctioneerNarration.subscribe(setNarrationStatus);
  }, []);

  useEffect(() => {
    if (canEnterArena) {
      void auctioneerNarration.loadCapabilities();
    }
  }, [canEnterArena]);

  const cameraPresetRef = useRef<CameraPreset>(cameraPreset);
  cameraPresetRef.current = cameraPreset;
  const soldTimersRef = useRef<number[]>([]);

  const clearSoldSequence = useCallback(() => {
    for (const id of soldTimersRef.current) {
      clearTimeout(id);
    }
    soldTimersRef.current = [];
  }, []);

  const handleManualCameraChange = useCallback(
    (next: CameraPreset) => {
      clearSoldSequence();
      setCameraPreset(next);
    },
    [clearSoldSequence]
  );

  const assetReport = useCharacterAssetReport(EXPECTED_GLB_ASSETS, canEnterArena);

  const prevPhaseRef = useRef<RoomPhase | null>(null);

  // Automatic camera choreography tied to authoritative RoomPhase transitions
  useEffect(() => {
    if (!snapshot) {
      prevPhaseRef.current = null;
      return;
    }
    const prevPhase = prevPhaseRef.current;
    prevPhaseRef.current = snapshot.phase;
    if (prevPhase === snapshot.phase) return;

    clearSoldSequence();
    if (snapshot.phase === 'FRANCHISE_DRAW') {
      setCameraPreset('mystery_box');
    } else if (snapshot.phase === 'TEAM_INTRODUCTION') {
      setCameraPreset('first_person');
    } else if (snapshot.phase === 'OPENING_CEREMONY') {
      setCameraPreset('opening_aerial');
    } else if (snapshot.phase === 'AUCTION_ACTIVE') {
      setCameraPreset('wide_auditorium');
    } else if (snapshot.phase === 'FINAL_RESULTS') {
      setCameraPreset('winning_celebration');
    }
  }, [snapshot?.phase, snapshot, clearSoldSequence]);

  // Automatic camera focus when Auto-Bid tracking is enabled
  useEffect(() => {
    if (
      autoFocusBidder &&
      snapshot?.phase === 'AUCTION_ACTIVE' &&
      snapshot?.activeLot?.highestBidderSlot !== null &&
      snapshot?.activeLot?.status === 'active'
    ) {
      setCameraPreset('active_bidder');
    }
  }, [autoFocusBidder, snapshot?.phase, snapshot?.activeLot?.highestBidderSlot, snapshot?.activeLot?.status]);

  // Cinematic presentation driven by server-authoritative lot:resolved event:
  // SOLD -> Auctioneer gavel strike -> Winning franchise celebration -> restore
  // UNSOLD -> Auctioneer final strike -> restore
  useEffect(() => {
    if (hammerFlashAt <= 0 || !snapshot?.lastOutcome) return;
    clearSoldSequence();
    const restorePreset =
      cameraPresetRef.current === 'auctioneer' || cameraPresetRef.current === 'winning_celebration'
        ? 'wide_auditorium'
        : cameraPresetRef.current;

    setCameraPreset('auctioneer');
    if (snapshot.lastOutcome.status === 'sold') {
      const celebrateTimer = window.setTimeout(() => {
        setCameraPreset('winning_celebration');
      }, 1550);
      const restoreTimer = window.setTimeout(() => {
        if (!autoFocusBidder) {
          setCameraPreset(restorePreset);
        }
      }, 4200);
      soldTimersRef.current = [celebrateTimer, restoreTimer];
    } else {
      const restoreTimer = window.setTimeout(() => {
        if (!autoFocusBidder) {
          setCameraPreset(restorePreset);
        }
      }, 1900);
      soldTimersRef.current = [restoreTimer];
    }
    return clearSoldSequence;
  }, [hammerFlashAt, snapshot?.lastOutcome?.status, snapshot?.lastOutcome?.lotId, snapshot?.lastOutcome, autoFocusBidder, clearSoldSequence]);

  const toggleCinemaMode = useCallback(() => {
    setCinemaMode((prev) => {
      const next = !prev;
      if (next && document.documentElement.requestFullscreen && !document.fullscreenElement) {
        void document.documentElement.requestFullscreen().catch(() => {});
      } else if (!next && document.fullscreenElement && document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {});
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const activeLot = snapshot?.activeLot;
    const endsAt = activeLot?.endsAtMs ?? null;
    if (!endsAt || snapshot?.status !== 'bidding' || activeLot?.status !== 'active') {
      setRemainingSeconds(0);
      return;
    }

    const lotId = activeLot.id;
    const bidSeq = activeLot.bidSequence;

    const updateClock = () => {
      const serverNow = Date.now() + serverOffsetMs;
      const msLeft = endsAt - serverNow;
      const secs = Math.max(0, Math.ceil(msLeft / 1000));
      setRemainingSeconds(secs);

      // Final 3 seconds professional countdown tick ONLY (3 -> 2 -> 1), cleanly reset when late bid advances bidSequence
      if (msLeft > 50 && (secs === 3 || secs === 2 || secs === 1)) {
        soundController.triggerCountdownTick(lotId, bidSeq, secs);
      }
    };

    updateClock();
    const timer = setInterval(updateClock, 150);
    return () => clearInterval(timer);
  }, [snapshot?.activeLot?.id, snapshot?.activeLot?.bidSequence, snapshot?.activeLot?.endsAtMs, snapshot?.activeLot?.status, snapshot?.status, serverOffsetMs]);

  if (betaLoading) {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'grid',
          placeItems: 'center',
          background: '#060913',
          color: '#cbd5e1',
          fontSize: '14px',
          fontWeight: 600,
        }}
      >
        Initializing AUCTION ARENA 3D...
      </div>
    );
  }

  if (betaGateRequired && !betaAuthenticated) {
    return (
      <BetaAccessGate
        onVerified={(token) => {
          setBetaToken(token);
          setBetaAuthenticated(true);
        }}
      />
    );
  }

  if (!snapshot) {
    return (
      <LobbyScreen
        connected={connected}
        errorToast={errorToast}
        onCreateRoom={createRoom}
        onJoinRoom={joinRoom}
      />
    );
  }

  const canSelectMysteryBox =
    snapshot.phase === 'FRANCHISE_DRAW' &&
    myParticipant !== null &&
    myParticipant.role !== 'spectator' &&
    myParticipant.assignedSlot === null;

  return (
    <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      <Suspense
        fallback={
          <div
            style={{
              width: '100%',
              height: '100%',
              display: 'grid',
              placeItems: 'center',
              background: '#090d16',
              color: '#fbbf24',
              fontSize: '15px',
              fontWeight: 700,
            }}
          >
            Loading 3D Auction Auditorium...
          </div>
        }
      >
        <ArenaScene
          snapshot={snapshot}
          mySlotIndex={myFranchise?.slotIndex ?? null}
          canSelectMysteryBox={canSelectMysteryBox}
          onSelectMysteryBox={selectMysteryBox}
          remainingSeconds={remainingSeconds}
          quality={quality}
          resolutionScale={resolutionScale}
          adaptiveQuality={adaptiveQuality}
          cameraPreset={cameraPreset}
          pulseSlot={pulseSlot}
          hammerFlashAt={hammerFlashAt}
          isAuctioneerSpeaking={narrationStatus.isSpeaking}
          onPerformanceMetrics={setRenderMetrics}
          onAdaptiveDowngrade={setQuality}
        />
      </Suspense>

      <BroadcastHud
        snapshot={snapshot}
        myParticipant={myParticipant}
        myFranchise={myFranchise}
        myWatchlist={myWatchlist}
        remainingSeconds={remainingSeconds}
        serverOffsetMs={serverOffsetMs}
        quality={quality}
        onQualityChange={handleManualQualityChange}
        resolutionScale={resolutionScale}
        onResolutionScaleChange={setResolutionScale}
        adaptiveQuality={adaptiveQuality}
        onToggleAdaptiveQuality={() => setAdaptiveQuality((v) => !v)}
        renderMetrics={renderMetrics}
        narrationStatus={narrationStatus}
        onLanguageChange={(lang) => auctioneerNarration.setLanguage(lang)}
        cameraPreset={cameraPreset}
        onCameraPresetChange={handleManualCameraChange}
        autoFocusBidder={autoFocusBidder}
        onToggleAutoFocus={() => setAutoFocusBidder((v) => !v)}
        cinemaMode={cinemaMode}
        onToggleCinemaMode={toggleCinemaMode}
        missingGlbCount={assetReport.checked ? assetReport.missingPaths.length : 0}
        hammerFlashAt={hammerFlashAt}
        lastRevealedBox={lastRevealedBox}
        errorToast={errorToast}
        onSetReady={setReady}
        onBeginDraw={beginDraw}
        onSelectMysteryBox={selectMysteryBox}
        onAdvancePhase={advancePhase}
        onSkipCeremony={skipCeremony}
        onStartAuction={startAuction}
        onNextLot={nextLot}
        onTogglePause={togglePause}
        onPlaceBid={placeBid}
        onToggleWatchlist={toggleWatchlist}
        onEndAuctionEarly={endAuctionEarly}
        onProceedToFinalization={proceedToFinalization}
        onUpdateLineup={updateLineup}
        onLockLineup={lockLineup}
        onFinalizeAllLineups={finalizeAllLineups}
      />
    </div>
  );
}
export default App;
