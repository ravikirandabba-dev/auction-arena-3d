import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, OrbitControls } from '@react-three/drei';
import { EffectComposer, Bloom, N8AO, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import type { CameraPreset, GraphicsQuality, RoomSnapshot } from '@auction-arena/shared';
import { Auditorium } from './Auditorium';
import { LedDisplayWall } from './LedDisplayWall';
import { PodiumAndAuctioneer } from './PodiumAndAuctioneer';
import { FranchiseTables, getFranchiseTableTransform } from './FranchiseTables';
import { MysteryBoxStage, getMysteryBoxWorldPosition } from './MysteryBoxStage';

export interface RenderPerformanceMetrics {
  fps: number;
  bufferWidth: number;
  bufferHeight: number;
  dpr: number;
}

interface ArenaSceneProps {
  snapshot: RoomSnapshot;
  mySlotIndex: number | null;
  canSelectMysteryBox: boolean;
  onSelectMysteryBox: (boxIndex: number) => void;
  remainingSeconds: number;
  quality: GraphicsQuality;
  resolutionScale?: number;
  adaptiveQuality?: boolean;
  cameraPreset: CameraPreset;
  pulseSlot: number | null;
  hammerFlashAt: number;
  isAuctioneerSpeaking?: boolean;
  onPerformanceMetrics?: (metrics: RenderPerformanceMetrics) => void;
  onAdaptiveDowngrade?: (nextQuality: GraphicsQuality) => void;
}

function computeLocalTablePoint(
  slotIndex: number,
  localX: number,
  localY: number,
  localZ: number
): THREE.Vector3 {
  const t = getFranchiseTableTransform(slotIndex);
  const [tx, ty, tz] = t.position;
  const offset = new THREE.Vector3(localX, localY, localZ);
  offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), t.rotationY);
  return new THREE.Vector3(tx + offset.x, ty + offset.y, tz + offset.z);
}

function CameraRig({
  preset,
  mySlotIndex,
  highestBidderSlot,
  winningSlotIndex,
  mysteryBoxSpotlightIndex,
}: {
  preset: CameraPreset;
  mySlotIndex: number | null;
  highestBidderSlot: number | null;
  winningSlotIndex: number | null;
  mysteryBoxSpotlightIndex: number | null;
}) {
  const controlsRef = useRef<React.ComponentRef<typeof OrbitControls>>(null);
  const { camera } = useThree();
  const desiredPos = useRef(new THREE.Vector3(0, 6.2, 16.8));
  const desiredTarget = useRef(new THREE.Vector3(0, 1.9, -4.5));
  const isTransitioning = useRef(false);
  const userInteracted = useRef(false);
  const aerialElapsed = useRef(0);

  useEffect(() => {
    userInteracted.current = false;
    aerialElapsed.current = 0;

    if (preset === 'opening_aerial') {
      camera.position.set(-4.2, 8.2, 17.5);
      desiredPos.current.set(0, 6.1, 16.4);
      desiredTarget.current.set(0, 2.0, -4.8);
    } else if (preset === 'wide_auditorium') {
      desiredPos.current.set(0, 6.2, 16.8);
      desiredTarget.current.set(0, 1.9, -4.5);
    } else if (preset === 'mystery_box') {
      if (mysteryBoxSpotlightIndex !== null) {
        const [bx, by, bz] = getMysteryBoxWorldPosition(mysteryBoxSpotlightIndex);
        desiredPos.current.set(bx * 0.72, by + 1.55, bz + 2.35);
        desiredTarget.current.set(bx, by + 0.78, bz);
      } else {
        // Wide elevated stage view framing all 10 black-and-gold mystery boxes on the front apron
        desiredPos.current.set(0, 3.25, -2.55);
        desiredTarget.current.set(0, 1.35, -8.35);
      }
    } else if (preset === 'first_person') {
      const slot = mySlotIndex ?? 8;
      // Owner perspective behind center seat looking across own 4 seated reps, table & glowing paddle toward stage
      desiredPos.current.copy(computeLocalTablePoint(slot, 0, 1.56, -2.75));
      desiredTarget.current.copy(computeLocalTablePoint(slot, 0, 1.25, 6.0));
    } else if (preset === 'auctioneer') {
      // Broadcast waist-up close-up framing auctioneer's face, suit, gavel strike & stage screen
      desiredPos.current.set(0.42, 2.48, -8.35);
      desiredTarget.current.set(0, 2.18, -11.4);
    } else if (preset === 'active_bidder') {
      const targetSlot = highestBidderSlot ?? mySlotIndex ?? 4;
      const t = getFranchiseTableTransform(targetSlot);
      desiredPos.current.copy(computeLocalTablePoint(targetSlot, 1.8, 2.6, -3.9));
      desiredTarget.current.set(t.position[0], 0.9, t.position[2]);
    } else if (preset === 'winning_celebration') {
      const targetSlot = winningSlotIndex ?? highestBidderSlot ?? mySlotIndex ?? 4;
      const t = getFranchiseTableTransform(targetSlot);
      desiredPos.current.copy(computeLocalTablePoint(targetSlot, -1.5, 2.25, -3.6));
      desiredTarget.current.set(t.position[0], 1.0, t.position[2]);
    } else if (preset === 'spectator') {
      desiredPos.current.set(12.5, 5.1, 11.2);
      desiredTarget.current.set(0, 1.9, -4.0);
    }

    isTransitioning.current = true;
  }, [preset, mySlotIndex, highestBidderSlot, winningSlotIndex, mysteryBoxSpotlightIndex, camera]);

  useFrame(({ clock }, delta) => {
    if (!controlsRef.current) return;

    if (preset === 'opening_aerial' && !userInteracted.current) {
      aerialElapsed.current += delta;
      const progress = Math.min(1, aerialElapsed.current / 4.2);
      const ease = 1 - Math.pow(1 - progress, 3);
      const start = new THREE.Vector3(-3.8, 7.9, 17.2);
      const end = new THREE.Vector3(0, 6.2, 16.8);
      camera.position.lerpVectors(start, end, ease);
      controlsRef.current.target.lerp(new THREE.Vector3(0, 1.9, -4.5), 0.08);
      controlsRef.current.update();
      return;
    }

    if (preset === 'spectator' && !isTransitioning.current && !userInteracted.current) {
      const t = clock.getElapsedTime() * 0.13;
      const sx = Math.sin(t) * 14.5;
      const sz = 2.5 + Math.cos(t) * 12.0;
      camera.position.lerp(new THREE.Vector3(sx, 5.2 + Math.sin(t * 1.4) * 0.4, sz), 0.03);
      controlsRef.current.target.lerp(new THREE.Vector3(0, 1.9, -4.5), 0.05);
      controlsRef.current.update();
      return;
    }

    if (!isTransitioning.current) return;
    camera.position.lerp(desiredPos.current, 0.09);
    controlsRef.current.target.lerp(desiredTarget.current, 0.09);
    controlsRef.current.update();

    if (
      camera.position.distanceTo(desiredPos.current) < 0.07 &&
      controlsRef.current.target.distanceTo(desiredTarget.current) < 0.07
    ) {
      isTransitioning.current = false;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.07}
      minDistance={1.5}
      maxDistance={26}
      minPolarAngle={0.16}
      maxPolarAngle={Math.PI * 0.48}
      onStart={() => {
        isTransitioning.current = false;
        userInteracted.current = true;
      }}
    />
  );
}

export function getRecommendedGraphicsPreset(): GraphicsQuality {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'medium';
  }
  const cores = navigator.hardwareConcurrency || 4;
  const memGb = (navigator as unknown as { deviceMemory?: number }).deviceMemory || 8;
  const isSmallViewport = window.innerWidth < 1100;
  if (isSmallViewport || cores <= 6 || memGb <= 4) {
    return 'medium';
  }
  return 'high';
}

const QUALITY_DOWNGRADE_MAP: Record<GraphicsQuality, GraphicsQuality | null> = {
  ultra_4k: 'ultra',
  ultra: 'high',
  high: 'medium',
  medium: 'low',
  low: null,
};

function RenderQualityController({
  quality,
  targetDpr,
  adaptiveQuality,
  onPerformanceMetrics,
  onAdaptiveDowngrade,
}: {
  quality: GraphicsQuality;
  targetDpr: number;
  adaptiveQuality: boolean;
  onPerformanceMetrics?: (metrics: RenderPerformanceMetrics) => void;
  onAdaptiveDowngrade?: (nextQuality: GraphicsQuality) => void;
}) {
  const { gl, size, invalidate } = useThree();
  const framesRef = useRef(0);
  const elapsedRef = useRef(0);
  const lowFpsStreakRef = useRef(0);
  const warmupLeftRef = useRef(2);
  const lastDowngradeAtRef = useRef(0);

  useEffect(() => {
    gl.setPixelRatio(targetDpr);
    gl.setSize(size.width, size.height, false);
    invalidate();
    lowFpsStreakRef.current = 0;
    warmupLeftRef.current = 2;
  }, [gl, size.width, size.height, targetDpr, invalidate, quality]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.25);
    framesRef.current += 1;
    elapsedRef.current += dt;

    if (elapsedRef.current < 1.0) return;

    const fps = Math.round(framesRef.current / elapsedRef.current);
    framesRef.current = 0;
    elapsedRef.current = 0;

    onPerformanceMetrics?.({
      fps,
      bufferWidth: gl.domElement.width,
      bufferHeight: gl.domElement.height,
      dpr: Number(gl.getPixelRatio().toFixed(2)),
    });

    if (warmupLeftRef.current > 0) {
      warmupLeftRef.current -= 1;
      return;
    }

    if (!adaptiveQuality || !onAdaptiveDowngrade) {
      lowFpsStreakRef.current = 0;
      return;
    }

    if (fps < 28) {
      lowFpsStreakRef.current += 1;
      const now = performance.now();
      if (lowFpsStreakRef.current >= 2 && now - lastDowngradeAtRef.current > 3500) {
        const nextQuality = QUALITY_DOWNGRADE_MAP[quality];
        if (nextQuality) {
          lastDowngradeAtRef.current = now;
          lowFpsStreakRef.current = 0;
          onAdaptiveDowngrade(nextQuality);
        }
      }
    } else {
      lowFpsStreakRef.current = 0;
    }
  });

  return null;
}

export function ArenaScene({
  snapshot,
  mySlotIndex,
  canSelectMysteryBox,
  onSelectMysteryBox,
  remainingSeconds,
  quality,
  resolutionScale = 1,
  adaptiveQuality = false,
  cameraPreset,
  pulseSlot,
  hammerFlashAt,
  isAuctioneerSpeaking = false,
  onPerformanceMetrics,
  onAdaptiveDowngrade,
}: ArenaSceneProps) {
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() =>
    typeof window !== 'undefined' ? { w: window.innerWidth, h: window.innerHeight } : { w: 1280, h: 720 }
  );

  useEffect(() => {
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const targetDpr = useMemo(() => {
    const nativeDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    let baseDpr = 1;
    if (quality === 'low') baseDpr = 0.9;
    else if (quality === 'medium') baseDpr = Math.min(nativeDpr, 1.15);
    else if (quality === 'high') baseDpr = Math.min(nativeDpr, 1.5);
    else if (quality === 'ultra') baseDpr = Math.min(Math.max(nativeDpr, 1.35), 2.0);
    else {
      // Ultra 4K (opt-in): scales up to 3840x2160 while capping excessive small-window supersampling
      const vw = Math.max(640, viewport.w);
      const vh = Math.max(360, viewport.h);
      const uhdDpr = Math.min(3840 / vw, 2160 / vh);
      baseDpr = Math.min(2.5, Math.max(1.75, uhdDpr));
    }
    return Number(Math.max(0.5, Math.min(2.5, baseDpr * resolutionScale)).toFixed(2));
  }, [quality, resolutionScale, viewport.w, viewport.h]);

  const dpr: [number, number] = useMemo(() => [0.5, Math.max(1, targetDpr)], [targetDpr]);

  const shadowMapSize: [number, number] = useMemo(() => {
    if (quality === 'ultra_4k') return [2048, 2048];
    if (quality === 'ultra') return [1536, 1536];
    if (quality === 'high') return [1024, 1024];
    return [512, 512];
  }, [quality]);

  const isUltraTier = quality === 'ultra' || quality === 'ultra_4k';
  const shadowsEnabled = quality !== 'low';
  const highestBidderSlot = snapshot.activeLot?.highestBidderSlot ?? null;
  const championSlot =
    snapshot.phase === 'FINAL_RESULTS'
      ? (snapshot.finalResults?.championSlotIndices[0] ?? null)
      : null;
  const winningSlotIndex =
    championSlot ??
    (snapshot.lastOutcome?.status === 'sold' ? snapshot.lastOutcome.winningSlotIndex : null);
  const isBiddingActive = snapshot.status === 'bidding' && snapshot.activeLot?.status === 'active';
  const isCeremonySpeaking =
    snapshot.phase === 'FRANCHISE_DRAW' ||
    snapshot.phase === 'TEAM_INTRODUCTION' ||
    snapshot.phase === 'OPENING_CEREMONY';

  return (
    <Canvas
      shadows={shadowsEnabled}
      dpr={dpr}
      camera={{ position: [0, 6.2, 16.8], fov: 54, near: 0.1, far: 140 }}
      gl={{
        antialias: quality !== 'low',
        powerPreference: 'high-performance',
        toneMapping: THREE.ACESFilmicToneMapping,
        toneMappingExposure: 1.18,
      }}
    >
      <RenderQualityController
        quality={quality}
        targetDpr={targetDpr}
        adaptiveQuality={adaptiveQuality}
        onPerformanceMetrics={onPerformanceMetrics}
        onAdaptiveDowngrade={onAdaptiveDowngrade}
      />
      <color attach="background" args={['#0d111a']} />
      <fog attach="fog" args={['#0d111a', 32, 60]} />

      {/* Offline Studio HDR Environment Lighting for glass, brushed metal, leather & table reflections */}
      <Environment resolution={isUltraTier ? 512 : 256} frames={1}>
        <Lightformer
          form="rect"
          intensity={1.6}
          color="#fff7ea"
          position={[0, 10, 0]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[28, 28, 1]}
        />
        <Lightformer
          form="ring"
          intensity={1.8}
          color="#bae6fd"
          position={[0, 6.5, -10]}
          rotation={[Math.PI / 2, 0, 0]}
          scale={[8, 8, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.4}
          color="#e2e8f0"
          position={[-14, 5, 4]}
          rotation={[0, Math.PI / 2, 0]}
          scale={[18, 6, 1]}
        />
        <Lightformer
          form="rect"
          intensity={1.4}
          color="#e2e8f0"
          position={[14, 5, 4]}
          rotation={[0, -Math.PI / 2, 0]}
          scale={[18, 6, 1]}
        />
      </Environment>

      {/* Balanced Televised Studio Broadcast Lighting (all 4 quality tiers cleanly illuminated) */}
      <ambientLight intensity={0.68} color="#f8fafc" />
      <hemisphereLight args={['#fff6e5', '#2a3040', 1.1]} />

      {/* Overhead Truss Production Key Light with Contact/Soft Shadows */}
      <directionalLight
        position={[4, 14, 8]}
        intensity={2.1}
        color="#fff8eb"
        castShadow={shadowsEnabled}
        shadow-mapSize={shadowMapSize}
        shadow-bias={-0.0004}
        shadow-camera-near={1}
        shadow-camera-far={48}
        shadow-camera-left={-20}
        shadow-camera-right={20}
        shadow-camera-top={20}
        shadow-camera-bottom={-20}
      />

      {/* Counter-Fill Light for clear visibility on chairs, tables & human faces */}
      <directionalLight position={[-10, 10, 10]} intensity={1.05} color="#e0f2fe" />

      {/* Overhead Stage & Pod Spotlights */}
      <spotLight
        position={[0, 9.2, -5.5]}
        angle={0.6}
        penumbra={0.85}
        intensity={52}
        color="#fff5dc"
        castShadow={false}
      />
      <pointLight position={[0, 6.1, -10.4]} intensity={20} distance={18} decay={1.6} color="#dbeafe" />
      <pointLight position={[-6.5, 6.8, 2.5]} intensity={22} distance={22} decay={1.6} color="#fff7e6" />
      <pointLight position={[6.5, 6.8, 2.5]} intensity={22} distance={22} decay={1.6} color="#fff7e6" />
      <pointLight position={[0, 7.2, 8.5]} intensity={18} distance={22} decay={1.7} color="#fff7e6" />

      <Auditorium />
      <LedDisplayWall
        roomName={snapshot.roomName}
        roomStatus={snapshot.status}
        phase={snapshot.phase}
        auctionMode={snapshot.settings.auctionMode}
        totalLotsCount={snapshot.totalLotsCount}
        ceremony={snapshot.ceremony}
        activeLot={snapshot.activeLot}
        lastOutcome={snapshot.lastOutcome}
        franchises={snapshot.franchises}
        remainingSeconds={remainingSeconds}
        lineups={snapshot.lineups}
        finalResults={snapshot.finalResults}
        quality={quality}
      />
      <PodiumAndAuctioneer
        highestBidderSlot={highestBidderSlot}
        spotlightSlotIndex={snapshot.ceremony?.spotlightSlotIndex ?? null}
        isBiddingActive={isBiddingActive}
        isCeremonySpeaking={isCeremonySpeaking}
        isNarrationSpeaking={isAuctioneerSpeaking}
        hammerFlashAt={hammerFlashAt}
        resolvedLotId={snapshot.lastOutcome?.lotId ?? null}
      />
      {snapshot.phase === 'FRANCHISE_DRAW' && (
        <MysteryBoxStage
          boxes={snapshot.mysteryBoxes}
          franchises={snapshot.franchises}
          canSelect={canSelectMysteryBox}
          spotlightBoxIndex={snapshot.ceremony?.lastRevealedBoxIndex ?? null}
          onSelectBox={onSelectMysteryBox}
        />
      )}
      <FranchiseTables
        franchises={snapshot.franchises}
        phase={snapshot.phase}
        spotlightSlotIndex={snapshot.ceremony?.spotlightSlotIndex ?? null}
        highestBidderSlot={highestBidderSlot}
        mySlotIndex={mySlotIndex}
        pulseSlot={pulseSlot}
        isBiddingActive={isBiddingActive}
        lastOutcome={snapshot.lastOutcome}
        hammerFlashAt={hammerFlashAt}
        finalResults={snapshot.finalResults}
      />
      <CameraRig
        preset={cameraPreset}
        mySlotIndex={mySlotIndex}
        highestBidderSlot={highestBidderSlot}
        winningSlotIndex={winningSlotIndex}
        mysteryBoxSpotlightIndex={snapshot.ceremony?.lastRevealedBoxIndex ?? null}
      />

      {/* Post-Processing Pipeline: Half-Res Ambient Occlusion (Ultra tiers) + Minimal Broadcast Bloom */}
      {quality !== 'low' && quality !== 'medium' && (
        <EffectComposer multisampling={0}>
          {isUltraTier ? (
            <N8AO
              halfRes
              aoRadius={0.95}
              intensity={1.35}
              distanceFalloff={1.0}
              aoSamples={8}
              denoiseSamples={4}
            />
          ) : (
            <></>
          )}
          <Bloom
            intensity={0.18}
            luminanceThreshold={1.08}
            luminanceSmoothing={0.2}
            mipmapBlur
          />
          <Vignette eskil={false} offset={0.32} darkness={0.22} />
        </EffectComposer>
      )}
    </Canvas>
  );
}
