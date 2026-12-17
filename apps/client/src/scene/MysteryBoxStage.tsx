import { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { FranchiseState, MysteryBoxPublicState } from '@auction-arena/shared';
import { drawFranchiseBadgeOrLogo, useFranchiseLogo } from '../branding/franchiseLogos';

interface MysteryBoxStageProps {
  boxes: MysteryBoxPublicState[];
  franchises: FranchiseState[];
  canSelect: boolean;
  spotlightBoxIndex: number | null;
  onSelectBox: (boxIndex: number) => void;
}

const BOX_STAGE_LAYOUT: ReadonlyArray<[number, number, number]> = [
  // Front arc on curved auction stage (y = 0.68m stage floor)
  [-4.4, 0.68, -7.7],
  [-2.2, 0.68, -7.4],
  [0.0, 0.68, -7.25],
  [2.2, 0.68, -7.4],
  [4.4, 0.68, -7.7],
  // Second raised arc behind front row (clear of podium at 0, 0.68, -10.2)
  [-5.2, 0.68, -8.9],
  [-2.8, 0.68, -8.65],
  [0.0, 0.68, -8.5],
  [2.8, 0.68, -8.65],
  [5.2, 0.68, -8.9],
];

export function getMysteryBoxWorldPosition(boxIndex: number): [number, number, number] {
  return BOX_STAGE_LAYOUT[boxIndex] ?? [0, 0.68, -8.0];
}

function createEngravedPlateTexture(boxNumber: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = '#d4af37';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 244, 116);

  ctx.fillStyle = '#fde68a';
  ctx.font = '900 54px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`#${String(boxNumber).padStart(2, '0')}`, 128, 66);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createRevealCardTexture(params: {
  franchise: FranchiseState;
  managerName: string;
  logoImg: HTMLImageElement | null;
}): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 384;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 384);
  grad.addColorStop(0, '#090d16');
  grad.addColorStop(1, '#111c33');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 384);

  ctx.strokeStyle = params.franchise.config.secondaryColor;
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 500, 372);

  // Team color top ribbon
  ctx.fillStyle = params.franchise.config.primaryColor;
  ctx.fillRect(10, 10, 492, 38);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 18px Inter, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('FRANCHISE ALLOCATED • ₹130 CR PURSE', 256, 35);

  // Center actual logo / badge
  drawFranchiseBadgeOrLogo(ctx, params.franchise.config, params.logoImg, 166, 62, 180, 180);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 28px Inter, system-ui, sans-serif';
  ctx.fillText(params.franchise.config.name.toUpperCase(), 256, 282, 470);

  ctx.fillStyle = '#fbbf24';
  ctx.font = '700 22px Inter, system-ui, sans-serif';
  ctx.fillText(`MANAGER: ${params.managerName.toUpperCase()}`, 256, 326, 460);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function ConfettiBurst({ primaryColor, secondaryColor }: { primaryColor: string; secondaryColor: string }) {
  const groupRef = useRef<THREE.Group>(null);
  const particles = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => ({
        angle: (i / 18) * Math.PI * 2,
        speed: 0.45 + (i % 5) * 0.14,
        phase: i * 0.4,
        color: i % 3 === 0 ? primaryColor : i % 3 === 1 ? secondaryColor : '#fde68a',
      })),
    [primaryColor, secondaryColor]
  );

  useFrame(({ clock }) => {
    if (!groupRef.current) return;
    const t = clock.getElapsedTime();
    groupRef.current.children.forEach((child, idx) => {
      const p = particles[idx];
      if (!p) return;
      const cycle = ((t * 0.7 + p.phase) % 2.4) / 2.4;
      const radius = 0.25 + cycle * p.speed;
      child.position.set(
        Math.cos(p.angle + cycle * 2.1) * radius,
        0.72 + Math.sin(cycle * Math.PI) * 0.65 - cycle * 0.25,
        Math.sin(p.angle + cycle * 2.1) * radius
      );
      child.rotation.set(t * 2.4 + idx, t * 1.9, idx);
    });
  });

  return (
    <group ref={groupRef}>
      {particles.map((p, idx) => (
        <mesh key={idx}>
          <planeGeometry args={[0.045, 0.025]} />
          <meshStandardMaterial color={p.color} emissive={p.color} emissiveIntensity={0.6} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
}

function MysteryBoxUnit({
  box,
  franchise,
  canSelect,
  isSpotlight,
  onSelectBox,
}: {
  box: MysteryBoxPublicState;
  franchise: FranchiseState | null;
  canSelect: boolean;
  isSpotlight: boolean;
  onSelectBox: (boxIndex: number) => void;
}) {
  const [hovered, setHovered] = useState(false);
  const lidRef = useRef<THREE.Group>(null);
  const crestRef = useRef<THREE.Group>(null);

  const pos = getMysteryBoxWorldPosition(box.boxIndex);
  const plateTex = useMemo(() => createEngravedPlateTexture(box.boxIndex + 1), [box.boxIndex]);
  const logo = useFranchiseLogo(franchise?.config.code ?? null);

  const revealTex = useMemo(() => {
    if (!box.isOpened || !franchise) return null;
    return createRevealCardTexture({
      franchise,
      managerName: box.openedByName ?? franchise.managerName,
      logoImg: logo.image,
    });
  }, [box.isOpened, box.openedByName, franchise, logo.image]);

  useFrame(({ clock }, delta) => {
    if (lidRef.current) {
      const targetAngle = box.isOpened ? -Math.PI * 0.64 : 0;
      lidRef.current.rotation.x = THREE.MathUtils.lerp(
        lidRef.current.rotation.x,
        targetAngle,
        Math.min(1, delta * 5.2)
      );
    }
    if (crestRef.current && box.isOpened) {
      const targetY = 1.06 + Math.sin(clock.getElapsedTime() * 2.2) * 0.03;
      crestRef.current.position.y = THREE.MathUtils.lerp(
        crestRef.current.position.y,
        targetY,
        Math.min(1, delta * 4.5)
      );
    }
  });

  const interactive = canSelect && !box.isOpened;

  return (
    <group position={pos}>
      {/* Contact shadow grounded cleanly onto stage deck */}
      <mesh position={[0, 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.56, 28]} />
        <meshBasicMaterial color="#030712" transparent opacity={0.55} />
      </mesh>

      {/* Luxury Obsidian & Brushed-Gold Pedestal */}
      <mesh castShadow receiveShadow position={[0, 0.28, 0]}>
        <cylinderGeometry args={[0.38, 0.44, 0.56, 28]} />
        <meshStandardMaterial color="#0b101b" metalness={0.55} roughness={0.28} />
      </mesh>
      <mesh position={[0, 0.565, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.39, 0.018, 10, 28]} />
        <meshStandardMaterial
          color="#d4af37"
          emissive={hovered || isSpotlight ? '#fbbf24' : '#78350f'}
          emissiveIntensity={hovered || isSpotlight ? 1.5 : 0.4}
          metalness={0.85}
          roughness={0.2}
        />
      </mesh>

      {/* Sealed / Hinged Black & Gold Lacquer Mystery Box */}
      <group
        position={[0, 0.58, 0]}
        onPointerOver={(e) => {
          if (!interactive) return;
          e.stopPropagation();
          setHovered(true);
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          setHovered(false);
          document.body.style.cursor = 'default';
        }}
        onClick={(e) => {
          if (!interactive) return;
          e.stopPropagation();
          onSelectBox(box.boxIndex);
        }}
      >
        {/* Box Lower Body */}
        <mesh castShadow receiveShadow position={[0, 0.14, 0]}>
          <boxGeometry args={[0.56, 0.28, 0.44]} />
          <meshStandardMaterial
            color="#0a0e17"
            metalness={0.5}
            roughness={0.22}
          />
        </mesh>

        {/* Gold Trim Band */}
        <mesh position={[0, 0.275, 0]}>
          <boxGeometry args={[0.576, 0.024, 0.456]} />
          <meshStandardMaterial
            color="#d4af37"
            emissive={interactive && hovered ? '#fbbf24' : '#000000'}
            emissiveIntensity={interactive && hovered ? 0.65 : 0}
            metalness={0.88}
            roughness={0.18}
          />
        </mesh>

        {/* Engraved Front Box Number Plate (#01 .. #10) */}
        <mesh position={[0, 0.14, 0.225]}>
          <planeGeometry args={[0.28, 0.14]} />
          <meshStandardMaterial map={plateTex} roughness={0.3} metalness={0.35} />
        </mesh>

        {/* Hinged Lid pivoting from rear top edge (-Z) */}
        <group ref={lidRef} position={[0, 0.285, -0.22]}>
          <mesh castShadow position={[0, 0.04, 0.22]}>
            <boxGeometry args={[0.58, 0.08, 0.46]} />
            <meshStandardMaterial color="#111827" metalness={0.55} roughness={0.2} />
          </mesh>
          <mesh position={[0, 0.085, 0.22]}>
            <boxGeometry args={[0.24, 0.015, 0.12]} />
            <meshStandardMaterial color="#d4af37" metalness={0.9} roughness={0.18} />
          </mesh>
        </group>

        {/* Interior warm gold glow + Floating Logo Reveal Card once opened */}
        {box.isOpened && franchise && (
          <>
            <pointLight
              position={[0, 0.55, 0.2]}
              intensity={10}
              distance={3.2}
              color={franchise.config.primaryColor}
            />
            <mesh position={[0, 0.29, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <planeGeometry args={[0.48, 0.36]} />
              <meshStandardMaterial
                color={franchise.config.secondaryColor}
                emissive={franchise.config.primaryColor}
                emissiveIntensity={1.6}
              />
            </mesh>
            {revealTex && (
              <group ref={crestRef} position={[0, 0.48, 0]}>
                <mesh castShadow>
                  <boxGeometry args={[0.88, 0.66, 0.03]} />
                  <meshStandardMaterial color="#0f172a" metalness={0.65} roughness={0.25} />
                </mesh>
                <mesh position={[0, 0, 0.018]}>
                  <planeGeometry args={[0.84, 0.63]} />
                  <meshBasicMaterial map={revealTex} toneMapped={false} />
                </mesh>
              </group>
            )}
            <ConfettiBurst
              primaryColor={franchise.config.primaryColor}
              secondaryColor={franchise.config.secondaryColor}
            />
          </>
        )}
      </group>
    </group>
  );
}

export function MysteryBoxStage({
  boxes,
  franchises,
  canSelect,
  spotlightBoxIndex,
  onSelectBox,
}: MysteryBoxStageProps) {
  return (
    <group>
      {/* Focused overhead ceremony spotlights illuminating the 10 mystery boxes */}
      <pointLight position={[-3.5, 4.2, -7.2]} intensity={24} distance={10} color="#fff6e0" />
      <pointLight position={[3.5, 4.2, -7.2]} intensity={24} distance={10} color="#fff6e0" />

      {boxes.map((box) => {
        const franchise =
          box.isOpened && box.revealedSlotIndex !== null
            ? franchises[box.revealedSlotIndex] ?? null
            : null;
        return (
          <MysteryBoxUnit
            key={box.boxIndex}
            box={box}
            franchise={franchise}
            canSelect={canSelect}
            isSpotlight={spotlightBoxIndex === box.boxIndex}
            onSelectBox={onSelectBox}
          />
        );
      })}
    </group>
  );
}
