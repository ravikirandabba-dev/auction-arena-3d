import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type {
  FinalResultsSummary,
  FranchiseState,
  LastHammerOutcome,
  RoomPhase,
} from '@auction-arena/shared';
import { HumanCharacter, type CharacterState } from './HumanCharacter';
import { useFranchiseLogo } from '../branding/franchiseLogos';
import {
  createCenterpieceEmblemTexture,
  createLaptopScreenTexture,
  createNameplateTexture,
  createRoundTabletopTexture,
  getDocumentTexture,
  getUpholsteredFabricTextures,
} from './pbrTextures';

interface FranchiseTablesProps {
  franchises: FranchiseState[];
  phase: RoomPhase;
  spotlightSlotIndex: number | null;
  highestBidderSlot: number | null;
  mySlotIndex: number | null;
  pulseSlot: number | null;
  isBiddingActive: boolean;
  lastOutcome: LastHammerOutcome | null;
  hammerFlashAt: number;
  finalResults?: FinalResultsSummary | null;
}

/**
 * Staggered 3-row arena pod layout inspired by Reference Image 2:
 * Row 1 (stage-side): slots 0, 1, 2
 * Row 2 (mid arc): slots 3, 4, 5, 6
 * Row 3 (foreground arc): slots 7, 8, 9
 * Every pod has >= 5.5m spacing and faces the central curved stage (0, 0, -10.2).
 */
const POD_POSITIONS: ReadonlyArray<[number, number, number]> = [
  [-7.8, 0, -2.2],
  [0, 0, -2.5],
  [7.8, 0, -2.2],
  [-10.2, 0, 2.8],
  [-3.7, 0, 3.3],
  [3.7, 0, 3.3],
  [10.2, 0, 2.8],
  [-6.8, 0, 8.2],
  [0, 0, 8.8],
  [6.8, 0, 8.2],
];

export function getFranchiseTableTransform(slotIndex: number): {
  position: [number, number, number];
  rotationY: number;
} {
  const pos = POD_POSITIONS[slotIndex] ?? [0, 0, 4];
  const [x, , z] = pos;
  const stageFocusZ = -10.2;
  const rotationY = Math.atan2(-x, stageFocusZ - z);
  return { position: [x, 0, z], rotationY };
}

function BanquetChair({
  position,
  rotationY,
  fabricColor,
  fabricTextures,
}: {
  position: [number, number, number];
  rotationY: number;
  fabricColor: string;
  fabricTextures: ReturnType<typeof getUpholsteredFabricTextures>;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Upholstered Skirted Banquet Chair Base + Grounded Floor Contact Shadow */}
      <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.36, 20]} />
        <meshBasicMaterial color="#030712" transparent opacity={0.42} />
      </mesh>
      <mesh castShadow receiveShadow position={[0, 0.23, 0]}>
        <boxGeometry args={[0.48, 0.46, 0.48]} />
        <meshStandardMaterial
          color={fabricColor}
          map={fabricTextures.map}
          roughnessMap={fabricTextures.roughnessMap}
          bumpMap={fabricTextures.bumpMap}
          bumpScale={0.01}
          roughness={0.78}
        />
      </mesh>
      {/* Upholstered Backrest */}
      <mesh castShadow receiveShadow position={[0, 0.66, -0.2]} rotation={[-0.08, 0, 0]}>
        <boxGeometry args={[0.46, 0.46, 0.08]} />
        <meshStandardMaterial
          color={fabricColor}
          map={fabricTextures.map}
          roughnessMap={fabricTextures.roughnessMap}
          bumpMap={fabricTextures.bumpMap}
          bumpScale={0.01}
          roughness={0.78}
        />
      </mesh>
    </group>
  );
}

function PhysicalAuctionPaddle({
  primaryColor,
  secondaryColor,
  raised,
}: {
  primaryColor: string;
  secondaryColor: string;
  raised: boolean;
}) {
  const paddleRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    if (!paddleRef.current) return;
    const t = clock.getElapsedTime();
    // Rests flat on the round tabletop at y=0.77, or lifts smoothly upright when bidding
    const targetY = raised ? 1.38 + Math.sin(t * 5) * 0.035 : 0.785;
    const targetRotX = raised ? 0.1 : -Math.PI / 2;
    paddleRef.current.position.y = THREE.MathUtils.lerp(paddleRef.current.position.y, targetY, 0.16);
    paddleRef.current.rotation.x = THREE.MathUtils.lerp(paddleRef.current.rotation.x, targetRotX, 0.16);
  });

  return (
    <group ref={paddleRef} position={[0.45, 0.785, 0.42]} rotation={[-Math.PI / 2, 0, -0.35]}>
      {/* Wooden Handle */}
      <mesh castShadow position={[0, -0.14, 0]}>
        <cylinderGeometry args={[0.016, 0.018, 0.24, 10]} />
        <meshStandardMaterial color="#4a2c16" roughness={0.35} />
      </mesh>
      {/* Team-Branded Paddle Head */}
      <mesh castShadow position={[0, 0.08, 0]}>
        <boxGeometry args={[0.28, 0.22, 0.024]} />
        <meshStandardMaterial
          color={primaryColor}
          emissive={raised ? primaryColor : '#000000'}
          emissiveIntensity={raised ? 0.45 : 0}
          roughness={0.28}
        />
      </mesh>
      {/* Gold Border Trim */}
      <mesh position={[0, 0.08, 0]}>
        <boxGeometry args={[0.3, 0.24, 0.016]} />
        <meshStandardMaterial color={secondaryColor} metalness={0.65} roughness={0.28} />
      </mesh>
    </group>
  );
}

function RoundTableProps({
  franchise,
  isHighest,
  isMine,
  logoImg,
  emblemTex,
}: {
  franchise: FranchiseState;
  isHighest: boolean;
  isMine: boolean;
  logoImg: HTMLImageElement | null;
  emblemTex: THREE.CanvasTexture;
}) {
  const laptopTex = useMemo(
    () => createLaptopScreenTexture(franchise.config.primaryColor, franchise.config.code),
    [franchise.config.primaryColor, franchise.config.code]
  );
  const docTex = useMemo(() => getDocumentTexture(), []);
  const nameplateTex = useMemo(
    () =>
      createNameplateTexture({
        code: franchise.config.code,
        name: franchise.config.name,
        city: franchise.config.city,
        primaryColor: franchise.config.primaryColor,
        secondaryColor: franchise.config.secondaryColor,
        isHighest,
        isMine,
        logoImg,
      }),
    [
      franchise.config.code,
      franchise.config.name,
      franchise.config.city,
      franchise.config.primaryColor,
      franchise.config.secondaryColor,
      isHighest,
      isMine,
      logoImg,
    ]
  );

  return (
    <group position={[0, 0.76, 0]}>
      {/* Central Glowing Frosted-Glass / Acrylic Light Drum with Franchise Centerpiece Emblem */}
      <mesh position={[0, 0.045, 0]}>
        <cylinderGeometry args={[0.32, 0.32, 0.08, 32]} />
        <meshStandardMaterial
          color="#ffffff"
          emissive="#e0f2fe"
          emissiveIntensity={1.6}
          roughness={0.18}
        />
      </mesh>
      <mesh position={[0, 0.087, 0]} rotation={[-Math.PI / 2, 0, Math.PI]}>
        <circleGeometry args={[0.29, 36]} />
        <meshStandardMaterial map={emblemTex} roughness={0.28} />
      </mesh>
      <mesh position={[0, 0.065, 0]}>
        <cylinderGeometry args={[0.36, 0.36, 0.11, 32, 1, true]} />
        <meshPhysicalMaterial
          color="#f8fafc"
          roughness={0.08}
          transmission={0.78}
          thickness={0.05}
          ior={1.48}
          transparent
          opacity={0.75}
        />
      </mesh>

      {/* Angled Physical Franchise Nameplate on Table */}
      <group position={[0, 0.1, 0.62]} rotation={[-0.42, Math.PI, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.56, 0.17, 0.025]} />
          <meshStandardMaterial color="#111827" metalness={0.65} roughness={0.28} />
        </mesh>
        <mesh position={[0, 0, 0.015]}>
          <planeGeometry args={[0.52, 0.145]} />
          <meshStandardMaterial
            map={nameplateTex}
            emissive={isHighest ? franchise.config.primaryColor : '#111827'}
            emissiveIntensity={isHighest ? 0.35 : 0.08}
          />
        </mesh>
      </group>

      {/* 2 Open Laptops angled toward seated team members */}
      {[
        { pos: [-0.66, 0, -0.25] as [number, number, number], rotY: 2.35 },
        { pos: [0.66, 0, -0.25] as [number, number, number], rotY: -2.35 },
      ].map((lap, idx) => (
        <group key={idx} position={lap.pos} rotation={[0, lap.rotY, 0]}>
          <mesh castShadow position={[0, 0.01, 0]}>
            <boxGeometry args={[0.34, 0.016, 0.24]} />
            <meshStandardMaterial color="#cbd5e1" metalness={0.75} roughness={0.25} />
          </mesh>
          <mesh castShadow position={[0, 0.12, -0.11]} rotation={[-0.28, 0, 0]}>
            <boxGeometry args={[0.34, 0.22, 0.012]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.7} roughness={0.25} />
          </mesh>
          <mesh position={[0, 0.12, -0.102]} rotation={[-0.28, 0, 0]}>
            <planeGeometry args={[0.31, 0.19]} />
            <meshBasicMaterial map={laptopTex} />
          </mesh>
        </group>
      ))}

      {/* Printed Auction Documents / Dossiers */}
      {[
        { pos: [-0.15, 0.008, -0.74] as [number, number, number], rotY: 0.12 },
        { pos: [0.22, 0.008, -0.72] as [number, number, number], rotY: -0.18 },
      ].map((doc, idx) => (
        <mesh
          key={idx}
          position={doc.pos}
          rotation={[-Math.PI / 2, 0, doc.rotY]}
          receiveShadow
        >
          <planeGeometry args={[0.21, 0.28]} />
          <meshStandardMaterial map={docTex} roughness={0.75} />
        </mesh>
      ))}

      {/* 2 Tabletop Microphones */}
      {[-0.45, 0.45].map((mx, idx) => (
        <group key={idx} position={[mx, 0, 0.12]}>
          <mesh position={[0, 0.012, 0]}>
            <cylinderGeometry args={[0.045, 0.055, 0.024, 10]} />
            <meshStandardMaterial color="#1e293b" metalness={0.7} roughness={0.3} />
          </mesh>
          <mesh position={[0, 0.13, 0.02]} rotation={[0.25, 0, 0]}>
            <cylinderGeometry args={[0.007, 0.009, 0.24, 8]} />
            <meshStandardMaterial color="#0f172a" metalness={0.85} roughness={0.2} />
          </mesh>
        </group>
      ))}

      {/* 3 Translucent Glass Water Bottles */}
      {[
        [-0.92, 0, 0.22],
        [0.92, 0, 0.22],
        [-0.42, 0, -0.58],
      ].map(([wx, wy, wz], idx) => (
        <group key={idx} position={[wx!, wy!, wz!]}>
          <mesh castShadow position={[0, 0.1, 0]}>
            <cylinderGeometry args={[0.032, 0.035, 0.2, 12]} />
            <meshPhysicalMaterial
              color="#e0f2fe"
              roughness={0.08}
              transmission={0.78}
              thickness={0.07}
              ior={1.45}
            />
          </mesh>
          <mesh position={[0, 0.21, 0]}>
            <cylinderGeometry args={[0.02, 0.022, 0.022, 10]} />
            <meshStandardMaterial color={franchise.config.primaryColor} roughness={0.3} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

const SEAT_SLOTS = [
  { angle: Math.PI * 0.62, glb: '/assets/models/rep_1.glb', scale: 0.97, yawOffset: 0.14 },
  { angle: Math.PI * 0.84, glb: '/assets/models/rep_2.glb', scale: 1.01, yawOffset: 0.04 },
  { angle: Math.PI * 1.16, glb: '/assets/models/rep_3.glb', scale: 1.0, yawOffset: -0.04 },
  { angle: Math.PI * 1.38, glb: '/assets/models/rep_4.glb', scale: 0.96, yawOffset: -0.14 },
] as const;

const HAIR_VARIATION_TINTS = ['#1b120d', '#3e2718', '#0f172a', '#523b26'] as const;

const CONFETTI_SEEDS = Array.from({ length: 24 }, (_, idx) => ({
  angle: (idx / 24) * Math.PI * 2,
  radius: 0.45 + ((idx * 37) % 10) * 0.08,
  speed: 0.9 + ((idx * 19) % 7) * 0.16,
  phase: idx * 0.42,
  color: idx % 3 === 0 ? '#fbbf24' : idx % 3 === 1 ? '#38bdf8' : '#34d399',
}));

function ChampionshipTrophyAndConfetti() {
  const cupRef = useRef<THREE.Group>(null);
  const confettiRef = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (cupRef.current) {
      cupRef.current.rotation.y = t * 0.85;
      cupRef.current.position.y = 0.86 + Math.sin(t * 2.2) * 0.03;
    }
    if (confettiRef.current) {
      confettiRef.current.children.forEach((child, i) => {
        const seed = CONFETTI_SEEDS[i % CONFETTI_SEEDS.length]!;
        const cycle = (t * seed.speed + seed.phase) % 2.4;
        child.position.y = 2.6 - cycle * 0.82;
        child.rotation.x = t * 3 + i;
        child.rotation.z = t * 2.3 - i;
      });
    }
  });

  return (
    <group>
      {/* Floating Animated Championship Trophy above Round Table Centerpiece */}
      <group ref={cupRef} position={[0, 0.86, 0]}>
        <mesh castShadow position={[0, 0.06, 0]}>
          <cylinderGeometry args={[0.14, 0.17, 0.12, 20]} />
          <meshStandardMaterial color="#1f2937" metalness={0.5} roughness={0.3} />
        </mesh>
        <mesh castShadow position={[0, 0.18, 0]}>
          <cylinderGeometry args={[0.045, 0.075, 0.14, 16]} />
          <meshStandardMaterial color="#fbbf24" metalness={0.9} roughness={0.18} />
        </mesh>
        <mesh castShadow position={[0, 0.34, 0]}>
          <cylinderGeometry args={[0.17, 0.07, 0.24, 24]} />
          <meshStandardMaterial
            color="#f59e0b"
            emissive="#fbbf24"
            emissiveIntensity={0.35}
            metalness={0.92}
            roughness={0.16}
          />
        </mesh>
        <mesh position={[-0.17, 0.34, 0]} rotation={[0, 0, 0.25]}>
          <torusGeometry args={[0.07, 0.016, 8, 16]} />
          <meshStandardMaterial color="#fbbf24" metalness={0.92} roughness={0.18} />
        </mesh>
        <mesh position={[0.17, 0.34, 0]} rotation={[0, 0, -0.25]}>
          <torusGeometry args={[0.07, 0.016, 8, 16]} />
          <meshStandardMaterial color="#fbbf24" metalness={0.92} roughness={0.18} />
        </mesh>
        <pointLight position={[0, 0.45, 0]} intensity={6} distance={3.5} color="#fde68a" />
      </group>

      {/* Gold & Team Confetti Rain */}
      <group ref={confettiRef}>
        {CONFETTI_SEEDS.map((s, idx) => (
          <mesh
            key={idx}
            position={[Math.cos(s.angle) * s.radius, 1.8, Math.sin(s.angle) * s.radius]}
          >
            <boxGeometry args={[0.045, 0.008, 0.065]} />
            <meshStandardMaterial color={s.color} emissive={s.color} emissiveIntensity={0.45} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function FranchisePodUnit({
  franchise,
  isHighest,
  wasOutbid,
  isMine,
  isPulsing,
  isBiddingActive,
  isCelebratingWin,
  isDisappointedOther,
  isWelcomingOwner,
  isChampionTrophyPod,
}: {
  franchise: FranchiseState;
  isHighest: boolean;
  wasOutbid: boolean;
  isMine: boolean;
  isPulsing: boolean;
  isBiddingActive: boolean;
  isCelebratingWin: boolean;
  isDisappointedOther: boolean;
  isWelcomingOwner: boolean;
  isChampionTrophyPod: boolean;
}) {
  const [repPaddleAttached, setRepPaddleAttached] = useState(false);
  const logo = useFranchiseLogo(franchise.config.code);
  const transform = useMemo(
    () => getFranchiseTableTransform(franchise.slotIndex),
    [franchise.slotIndex]
  );
  const fabricTex = useMemo(() => getUpholsteredFabricTextures(), []);
  const tabletopTex = useMemo(
    () =>
      createRoundTabletopTexture({
        code: franchise.config.code,
        primaryColor: franchise.config.primaryColor,
        secondaryColor: franchise.config.secondaryColor,
        logoImg: logo.image,
      }),
    [franchise.config.code, franchise.config.primaryColor, franchise.config.secondaryColor, logo.image]
  );
  const emblemTex = useMemo(
    () =>
      createCenterpieceEmblemTexture({
        code: franchise.config.code,
        primaryColor: franchise.config.primaryColor,
        secondaryColor: franchise.config.secondaryColor,
        logoImg: logo.image,
      }),
    [franchise.config.code, franchise.config.primaryColor, franchise.config.secondaryColor, logo.image]
  );

  const paddleRaised = isHighest || isPulsing;

  return (
    <group position={transform.position} rotation={[0, transform.rotationY, 0]}>
      {/* Curved Upholstered Booth Half-Wall on Stage-Side (+Z) with Glowing LED Top Rim (Reference Image 2) */}
      <group position={[0, 0, 0]}>
        <mesh castShadow receiveShadow position={[0, 0.44, 0]}>
          <cylinderGeometry
            args={[2.06, 2.06, 0.88, 36, 1, true, -Math.PI * 0.46, Math.PI * 0.92]}
          />
          <meshStandardMaterial
            color={franchise.config.primaryColor}
            map={fabricTex.map}
            roughnessMap={fabricTex.roughnessMap}
            bumpMap={fabricTex.bumpMap}
            bumpScale={0.01}
            roughness={0.82}
            side={THREE.DoubleSide}
          />
        </mesh>
        {/* Outer Curved Booth Back */}
        <mesh castShadow receiveShadow position={[0, 0.44, 0]}>
          <cylinderGeometry
            args={[2.16, 2.16, 0.88, 36, 1, true, -Math.PI * 0.46, Math.PI * 0.92]}
          />
          <meshStandardMaterial
            color="#111827"
            map={fabricTex.map}
            roughness={0.78}
            side={THREE.DoubleSide}
          />
        </mesh>
        {/* Glowing White LED Top Cap Rim aligned strictly with the curved booth wall (+Z arc) */}
        <mesh position={[0, 0.895, 0]}>
          <cylinderGeometry
            args={[2.17, 2.17, 0.045, 36, 1, true, -Math.PI * 0.46, Math.PI * 0.92]}
          />
          <meshStandardMaterial
            color="#ffffff"
            emissive={isHighest ? franchise.config.secondaryColor : '#e2e8f0'}
            emissiveIntensity={isHighest ? 2.2 : 1.35}
            side={THREE.DoubleSide}
          />
        </mesh>
        <mesh position={[0, 0.895, 0]}>
          <cylinderGeometry
            args={[2.05, 2.05, 0.045, 36, 1, true, -Math.PI * 0.46, Math.PI * 0.92]}
          />
          <meshStandardMaterial
            color="#ffffff"
            emissive={isHighest ? franchise.config.secondaryColor : '#e2e8f0'}
            emissiveIntensity={isHighest ? 2.2 : 1.35}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>

      {/* Circular Luxury Pedestal Table + Grounded Contact Shadow */}
      <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.42, 32]} />
        <meshBasicMaterial color="#030712" transparent opacity={0.34} />
      </mesh>
      <mesh castShadow receiveShadow position={[0, 0.36, 0]}>
        <cylinderGeometry args={[0.45, 0.58, 0.72, 24]} />
        <meshStandardMaterial color="#111827" metalness={0.5} roughness={0.32} />
      </mesh>
      <mesh castShadow receiveShadow position={[0, 0.735, 0]}>
        <cylinderGeometry args={[1.32, 1.32, 0.05, 48]} />
        <meshStandardMaterial
          map={tabletopTex}
          roughness={0.26}
          metalness={0.14}
        />
      </mesh>

      {/* Center Light Drum, Franchise Emblem, Laptops, Mics, Documents, Water Bottles & Nameplate */}
      <RoundTableProps
        franchise={franchise}
        isHighest={isHighest}
        isMine={isMine}
        logoImg={logo.image}
        emblemTex={emblemTex}
      />

      {isChampionTrophyPod && <ChampionshipTrophyAndConfetti />}

      {/* Physical Auction Paddle on table when GLB hand-bone attachment is not active */}
      {!repPaddleAttached && (
        <PhysicalAuctionPaddle
          primaryColor={franchise.config.primaryColor}
          secondaryColor={franchise.config.secondaryColor}
          raised={paddleRaised}
        />
      )}

      {/* 4 Team-Colored Upholstered Banquet Chairs + Rigged GLB Franchise Representatives */}
      {SEAT_SLOTS.map((seat, idx) => {
        const seatRadius = 1.62;
        const sx = Math.sin(seat.angle) * seatRadius;
        const sz = Math.cos(seat.angle) * seatRadius;
        const chairRotY = Math.atan2(-sx, -sz);

        const isPaddleHolder = idx === 2;
        let repState: CharacterState = 'seated_idle';
        if (isCelebratingWin) {
          repState = idx % 2 === 0 ? 'celebrating' : 'clapping';
        } else if (isWelcomingOwner) {
          repState = idx === 1 || idx === 2 ? 'clapping' : 'celebrating';
        } else if (isPaddleHolder && paddleRaised) {
          repState = 'raising_paddle';
        } else if (isPaddleHolder && wasOutbid) {
          repState = 'lowering_paddle';
        } else if (isDisappointedOther) {
          repState = idx === 1 ? 'clapping' : 'disappointed';
        } else if (isBiddingActive && (idx === 1 || idx === 3)) {
          repState = 'talking';
        } else if (idx === 0 || idx === 3) {
          repState = 'head_turn';
        }

        const handPaddle = isPaddleHolder ? (
          <group position={[-0.015, -0.025, 0.028]} rotation={[0, 0.35, 0]} scale={[0.8, 0.8, 0.8]}>
            <mesh castShadow position={[0, 0.14, 0]}>
              <cylinderGeometry args={[0.016, 0.018, 0.24, 10]} />
              <meshStandardMaterial color="#4a2c16" roughness={0.35} />
            </mesh>
            <mesh castShadow position={[0, 0.34, 0]}>
              <boxGeometry args={[0.28, 0.22, 0.024]} />
              <meshStandardMaterial
                color={franchise.config.primaryColor}
                emissive={paddleRaised ? franchise.config.primaryColor : '#000000'}
                emissiveIntensity={paddleRaised ? 0.5 : 0}
                roughness={0.28}
              />
            </mesh>
            <mesh position={[0, 0.34, 0]}>
              <boxGeometry args={[0.3, 0.24, 0.016]} />
              <meshStandardMaterial
                color={franchise.config.secondaryColor}
                metalness={0.65}
                roughness={0.28}
              />
            </mesh>
          </group>
        ) : undefined;

        const hairTint = HAIR_VARIATION_TINTS[(franchise.slotIndex + idx) % HAIR_VARIATION_TINTS.length];
        const showGlasses = (franchise.slotIndex + idx) % 2 === 0;

        const chestEmblem = (
          <mesh position={[0.088, 0.08, 0.143]} rotation={[-0.18, 0.15, 0]}>
            <boxGeometry args={[0.068, 0.068, 0.008]} />
            <meshStandardMaterial map={emblemTex} roughness={0.32} />
          </mesh>
        );

        return (
          <group key={idx} position={[sx, 0, sz]} rotation={[0, chairRotY, 0]}>
            <BanquetChair
              position={[0, 0, 0]}
              rotationY={0}
              fabricColor={franchise.config.primaryColor}
              fabricTextures={fabricTex}
            />
            <HumanCharacter
              glbPath={seat.glb}
              fallbackGlbPath="/assets/models/rep_1.glb"
              pose="seated"
              state={repState}
              lookYaw={seat.yawOffset}
              phaseOffset={franchise.slotIndex * 0.9 + idx * 1.3}
              tintColor={franchise.config.primaryColor}
              hairTintColor={hairTint}
              glassesVisible={showGlasses}
              scale={seat.scale}
              rightHandProp={handPaddle}
              chestProp={chestEmblem}
              onLoadedChange={isPaddleHolder ? setRepPaddleAttached : undefined}
            />
          </group>
        );
      })}
    </group>
  );
}

export function FranchiseTables({
  franchises,
  phase,
  spotlightSlotIndex,
  highestBidderSlot,
  mySlotIndex,
  pulseSlot,
  isBiddingActive,
  lastOutcome,
  hammerFlashAt,
  finalResults = null,
}: FranchiseTablesProps) {
  const recentlyResolved = hammerFlashAt > 0 && Date.now() - hammerFlashAt < 4000;
  const prevBidderRef = useRef<number | null>(null);
  const [outbidSlot, setOutbidSlot] = useState<number | null>(null);

  useEffect(() => {
    if (
      prevBidderRef.current !== null &&
      highestBidderSlot !== null &&
      prevBidderRef.current !== highestBidderSlot
    ) {
      setOutbidSlot(prevBidderRef.current);
      const timer = setTimeout(() => setOutbidSlot(null), 1600);
      prevBidderRef.current = highestBidderSlot;
      return () => clearTimeout(timer);
    }
    prevBidderRef.current = highestBidderSlot;
  }, [highestBidderSlot]);

  return (
    <group>
      {franchises.map((f) => {
        const isFinalChampion =
          phase === 'FINAL_RESULTS' &&
          Boolean(finalResults?.championSlotIndices.includes(f.slotIndex));
        const isWinner =
          isFinalChampion ||
          (recentlyResolved &&
            lastOutcome?.status === 'sold' &&
            lastOutcome.winningSlotIndex === f.slotIndex);
        const isDisappointed =
          recentlyResolved && lastOutcome !== null && !isWinner;
        const isWelcomingOwner =
          (phase === 'TEAM_INTRODUCTION' && (mySlotIndex === null || mySlotIndex === f.slotIndex)) ||
          (phase === 'OPENING_CEREMONY' && spotlightSlotIndex === f.slotIndex);

        return (
          <FranchisePodUnit
            key={f.slotIndex}
            franchise={f}
            isHighest={highestBidderSlot === f.slotIndex}
            wasOutbid={outbidSlot === f.slotIndex}
            isMine={mySlotIndex === f.slotIndex}
            isPulsing={pulseSlot === f.slotIndex}
            isBiddingActive={isBiddingActive}
            isCelebratingWin={isWinner}
            isDisappointedOther={isDisappointed}
            isWelcomingOwner={isWelcomingOwner}
            isChampionTrophyPod={isFinalChampion}
          />
        );
      })}
    </group>
  );
}
