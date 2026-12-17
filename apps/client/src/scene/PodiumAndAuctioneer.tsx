import { useCallback, useEffect, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { HumanCharacter, type CharacterState } from './HumanCharacter';
import { soundController } from '../audio/soundEffects';

interface PodiumAndAuctioneerProps {
  highestBidderSlot: number | null;
  spotlightSlotIndex?: number | null;
  isBiddingActive: boolean;
  isCeremonySpeaking?: boolean;
  isNarrationSpeaking?: boolean;
  hammerFlashAt: number;
  resolvedLotId?: string | null;
}

export function PodiumAndAuctioneer({
  highestBidderSlot,
  spotlightSlotIndex = null,
  isBiddingActive,
  isCeremonySpeaking = false,
  isNarrationSpeaking = false,
  hammerFlashAt,
  resolvedLotId = null,
}: PodiumAndAuctioneerProps) {
  const gavelRef = useRef<THREE.Group>(null);
  const [auctioneerLoaded, setAuctioneerLoaded] = useState(false);
  const [isHammering, setIsHammering] = useState(false);
  const hammerFlashLotRef = useRef<string | null>(null);

  useEffect(() => {
    if (hammerFlashAt <= 0) return;
    const elapsed = Date.now() - hammerFlashAt;
    if (elapsed >= 1650) return;
    hammerFlashLotRef.current = resolvedLotId;
    setIsHammering(true);
    const timer = setTimeout(() => setIsHammering(false), 1650 - elapsed);
    return () => clearTimeout(timer);
  }, [hammerFlashAt, resolvedLotId]);

  const handleAnimationProgress = useCallback((animState: CharacterState, timeSec: number) => {
    // Synchronize the single natural wooden gavel TAP exactly with the 0.42s strike contact frame
    if (animState === 'hammering' && timeSec >= 0.41 && hammerFlashLotRef.current) {
      soundController.triggerSynchronizedGavelTap(hammerFlashLotRef.current);
    }
  }, []);

  const focusSlot = highestBidderSlot ?? spotlightSlotIndex;
  let lookYaw = 0;
  if (focusSlot !== null && focusSlot !== undefined) {
    const normalized = (focusSlot / 9) * 2 - 1;
    lookYaw = -normalized * 0.42;
  }

  useFrame(() => {
    const msSinceHammer = Date.now() - hammerFlashAt;
    const hammeringNow = hammerFlashAt > 0 && msSinceHammer < 1650;
    if (gavelRef.current) {
      if (hammeringNow) {
        const strike = Math.abs(Math.sin((msSinceHammer / 1650) * Math.PI));
        gavelRef.current.rotation.x = -strike * 1.1;
      } else {
        gavelRef.current.rotation.x = THREE.MathUtils.lerp(gavelRef.current.rotation.x, 0, 0.12);
      }
    }
  });

  // Realistic gavel aligned inside RightHand (+Y along hand grip, barrel horizontal across strike axis)
  const handGavel = (
    <group position={[-0.012, -0.02, 0.024]} scale={[0.92, 0.92, 0.92]}>
      <mesh castShadow position={[0, 0.14, 0]}>
        <cylinderGeometry args={[0.015, 0.017, 0.28, 10]} />
        <meshStandardMaterial color="#6b3e1f" roughness={0.34} />
      </mesh>
      <mesh castShadow position={[0, 0.27, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.048, 0.048, 0.15, 16]} />
        <meshStandardMaterial color="#3b2010" roughness={0.26} />
      </mesh>
      <mesh position={[0, 0.27, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.051, 0.051, 0.032, 16]} />
        <meshStandardMaterial color="#fbbf24" metalness={0.75} roughness={0.25} />
      </mesh>
    </group>
  );

  // Subtle gold auctioneer lapel badge attached to Spine2 chest bone
  const auctioneerLapelPin = (
    <group position={[0.088, 0.08, 0.142]} rotation={[-0.18, 0.15, 0]}>
      <mesh>
        <cylinderGeometry args={[0.022, 0.022, 0.008, 16]} />
        <meshStandardMaterial color="#fbbf24" metalness={0.8} roughness={0.22} />
      </mesh>
    </group>
  );

  return (
    <group position={[0, 0.68, -10.2]}>
      {/* Sculpted 3-Point Broadcast Portrait Lighting on Auctioneer Face, Hands & Gavel */}
      <pointLight position={[0.75, 2.15, -0.15]} intensity={7.5} distance={4.5} decay={1.6} color="#fff4e6" />
      <pointLight position={[-0.85, 1.95, -0.15]} intensity={4.2} distance={4.5} decay={1.6} color="#e0f2fe" />
      <pointLight position={[0, 2.28, -1.95]} intensity={6.0} distance={3.5} decay={1.6} color="#bae6fd" />

      {/* Rigged GLB Auctioneer behind circular podium (automatically uses auctioneer.glb or temporary rep_1.glb) */}
      <group position={[0, 0, -1.26]}>
        <HumanCharacter
          glbPath="/assets/models/auctioneer.glb"
          fallbackGlbPath="/assets/models/rep_1.glb"
          pose="standing"
          state={
            isHammering
              ? 'hammering'
              : isNarrationSpeaking || isBiddingActive || isCeremonySpeaking
                ? 'talking'
                : 'standing_idle'
          }
          lookYaw={lookYaw}
          tintColor="#0b0e14"
          suitEmissiveIntensity={0}
          hairTintColor="#14100d"
          glassesVisible={false}
          scale={1.0}
          castShadow
          rightHandProp={handGavel}
          chestProp={auctioneerLapelPin}
          onLoadedChange={setAuctioneerLoaded}
          onAnimationProgress={handleAnimationProgress}
        />
      </group>

      {/* Circular Illuminated Broadcast Podium (Reference Image 2 centerpiece) */}
      <group position={[0, 0, 0]}>
        <mesh castShadow receiveShadow position={[0, 0.56, 0]}>
          <cylinderGeometry args={[0.92, 0.98, 1.12, 36]} />
          <meshStandardMaterial color="#172546" metalness={0.45} roughness={0.28} />
        </mesh>
        {/* Glowing Top & Mid LED Accent Rings */}
        <mesh position={[0, 1.06, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.94, 0.025, 10, 36]} />
          <meshStandardMaterial color="#e0f2fe" emissive="#60a5fa" emissiveIntensity={1.9} />
        </mesh>
        <mesh position={[0, 0.1, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.99, 0.022, 10, 36]} />
          <meshStandardMaterial color="#e0f2fe" emissive="#38bdf8" emissiveIntensity={1.6} />
        </mesh>
        {/* Podium Top Writing Deck */}
        <mesh castShadow receiveShadow position={[0, 1.14, 0]}>
          <cylinderGeometry args={[1.05, 1.02, 0.07, 36]} />
          <meshStandardMaterial color="#0f172a" metalness={0.55} roughness={0.2} />
        </mesh>

        {/* Podium Laptop */}
        <group position={[0.36, 1.18, -0.05]} rotation={[0, Math.PI, 0]}>
          <mesh castShadow position={[0, 0.01, 0]}>
            <boxGeometry args={[0.36, 0.018, 0.24]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.75} roughness={0.25} />
          </mesh>
          <mesh position={[0, 0.12, -0.11]} rotation={[-0.3, 0, 0]}>
            <boxGeometry args={[0.36, 0.22, 0.012]} />
            <meshStandardMaterial color="#1e293b" metalness={0.5} roughness={0.3} />
          </mesh>
        </group>

        {/* Dual Gooseneck Microphones */}
        {[-0.25, 0.1].map((xPos, idx) => (
          <group key={idx} position={[xPos, 1.18, 0.22]}>
            <mesh position={[0, 0.16, 0]} rotation={[0.25, 0, 0]}>
              <cylinderGeometry args={[0.011, 0.014, 0.34, 8]} />
              <meshStandardMaterial color="#1e293b" metalness={0.85} roughness={0.22} />
            </mesh>
            <mesh position={[0, 0.33, 0.05]}>
              <sphereGeometry args={[0.028, 12, 12]} />
              <meshStandardMaterial color="#94a3b8" metalness={0.9} roughness={0.2} />
            </mesh>
          </group>
        ))}

        {/* Sound Block & Resting/Fallback Wooden Gavel aligned beneath RightHand strike arc */}
        <mesh position={[-0.24, 1.2, -0.62]} castShadow>
          <cylinderGeometry args={[0.13, 0.15, 0.05, 20]} />
          <meshStandardMaterial color="#4a2c16" roughness={0.3} />
        </mesh>
        {!auctioneerLoaded && (
          <group ref={gavelRef} position={[-0.24, 1.32, -0.5]}>
            <mesh castShadow rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.018, 0.018, 0.3, 10]} />
              <meshStandardMaterial color="#6b3e1f" roughness={0.35} />
            </mesh>
            <mesh castShadow position={[0, 0, -0.14]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.055, 0.055, 0.16, 14]} />
              <meshStandardMaterial color="#3b2010" roughness={0.28} />
            </mesh>
          </group>
        )}
      </group>
    </group>
  );
}
