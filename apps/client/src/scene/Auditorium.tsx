import { useMemo } from 'react';
import * as THREE from 'three';
import {
  getDarkArenaCarpetTextures,
  getStageApronCarpetTextures,
  getStageDeckTextures,
  getStudioWallTextures,
} from './pbrTextures';
import { HumanCharacter } from './HumanCharacter';

function MetalTrussBeam({
  position,
  length,
  rotationY = 0,
}: {
  position: [number, number, number];
  length: number;
  rotationY?: number;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Four box-truss rails */}
      {[
        [-0.22, -0.22],
        [0.22, -0.22],
        [-0.22, 0.22],
        [0.22, 0.22],
      ].map(([rx, ry], idx) => (
        <mesh key={idx} position={[rx!, ry!, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.028, 0.028, length, 8]} />
          <meshStandardMaterial color="#2a3140" metalness={0.85} roughness={0.28} />
        </mesh>
      ))}
      {/* Cross-bracing rings */}
      {Array.from({ length: Math.max(4, Math.floor(length / 1.8)) }, (_, i) => {
        const z = -length / 2 + 0.9 + i * 1.8;
        return (
          <mesh key={i} position={[0, 0, z]}>
            <boxGeometry args={[0.46, 0.46, 0.035]} />
            <meshStandardMaterial color="#1f2533" metalness={0.82} roughness={0.32} wireframe />
          </mesh>
        );
      })}
    </group>
  );
}

function StageSpotlightFixture({
  position,
  color = '#fff4db',
}: {
  position: [number, number, number];
  color?: string;
}) {
  return (
    <group position={position} rotation={[0.45, 0, 0]}>
      {/* Housing */}
      <mesh>
        <cylinderGeometry args={[0.13, 0.16, 0.34, 12]} />
        <meshStandardMaterial color="#111827" metalness={0.8} roughness={0.3} />
      </mesh>
      {/* Glowing Fresnel Lens */}
      <mesh position={[0, -0.175, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.13, 14]} />
        <meshStandardMaterial
          color="#ffffff"
          emissive={color}
          emissiveIntensity={2.8}
        />
      </mesh>
    </group>
  );
}

function OverheadHaloCanopy() {
  const spokeAngles = useMemo(
    () => Array.from({ length: 16 }, (_, i) => (i / 16) * Math.PI * 2),
    []
  );

  return (
    <group position={[0, 6.45, -10.4]} scale={[1.45, 1, 0.92]}>
      {/* Outer Illuminated Blue/White Canopy Ring */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[2.35, 0.12, 14, 48]} />
        <meshStandardMaterial
          color="#cbd5e1"
          metalness={0.75}
          roughness={0.22}
          emissive="#60a5fa"
          emissiveIntensity={0.45}
        />
      </mesh>
      {/* Bright LED Underside Accent Strip */}
      <mesh position={[0, -0.09, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[2.22, 0.045, 10, 48]} />
        <meshStandardMaterial
          color="#e0f2fe"
          emissive="#93c5fd"
          emissiveIntensity={2.4}
        />
      </mesh>
      {/* Inner Hub Disc */}
      <mesh position={[0, 0.02, 0]}>
        <cylinderGeometry args={[1.05, 1.05, 0.14, 32]} />
        <meshStandardMaterial
          color="#1e293b"
          metalness={0.65}
          roughness={0.28}
        />
      </mesh>
      <mesh position={[0, -0.06, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.98, 32]} />
        <meshStandardMaterial
          color="#dbeafe"
          emissive="#bae6fd"
          emissiveIntensity={1.65}
        />
      </mesh>

      {/* Radial Structural Ribs */}
      {spokeAngles.map((a, idx) => (
        <mesh
          key={idx}
          position={[Math.cos(a) * 1.65, 0.02, Math.sin(a) * 1.65]}
          rotation={[0, -a, 0]}
        >
          <boxGeometry args={[1.35, 0.07, 0.055]} />
          <meshStandardMaterial color="#334155" metalness={0.8} roughness={0.28} />
        </mesh>
      ))}

      {/* Suspension Rigging Cables up to Ceiling Truss */}
      {[
        [-1.8, 0],
        [1.8, 0],
        [0, -1.8],
        [0, 1.8],
      ].map(([cx, cz], idx) => (
        <mesh key={idx} position={[cx!, 2.1, cz!]}>
          <cylinderGeometry args={[0.015, 0.015, 4.2, 6]} />
          <meshStandardMaterial color="#475569" metalness={0.9} roughness={0.2} />
        </mesh>
      ))}
    </group>
  );
}

function SideStageDesk({
  position,
  rotationY,
}: {
  position: [number, number, number];
  rotationY: number;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      <mesh castShadow receiveShadow position={[0, 0.48, 0]}>
        <boxGeometry args={[2.5, 0.96, 0.85]} />
        <meshStandardMaterial color="#161f33" metalness={0.45} roughness={0.32} />
      </mesh>
      {/* Glowing White/Cyan Front Panel Trim */}
      <mesh position={[0, 0.5, 0.435]}>
        <boxGeometry args={[2.1, 0.62, 0.03]} />
        <meshStandardMaterial
          color="#e2e8f0"
          emissive="#93c5fd"
          emissiveIntensity={0.45}
          roughness={0.25}
        />
      </mesh>
      <mesh castShadow position={[0, 0.99, 0]}>
        <boxGeometry args={[2.65, 0.06, 0.96]} />
        <meshStandardMaterial color="#0f172a" metalness={0.5} roughness={0.22} />
      </mesh>
    </group>
  );
}

function MediaCameraRig({
  position,
  rotationY,
}: {
  position: [number, number, number];
  rotationY: number;
}) {
  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Tripod legs */}
      {[0, 2.1, 4.2].map((a, i) => (
        <mesh
          key={i}
          position={[Math.sin(a) * 0.25, 0.65, Math.cos(a) * 0.25]}
          rotation={[Math.cos(a) * 0.28, 0, -Math.sin(a) * 0.28]}
        >
          <cylinderGeometry args={[0.02, 0.022, 1.35, 8]} />
          <meshStandardMaterial color="#1f2937" metalness={0.8} roughness={0.3} />
        </mesh>
      ))}
      {/* Broadcast Camera Body & Lens */}
      <mesh castShadow position={[0, 1.35, 0]}>
        <boxGeometry args={[0.24, 0.24, 0.48]} />
        <meshStandardMaterial color="#111827" metalness={0.5} roughness={0.35} />
      </mesh>
      <mesh position={[0, 1.35, 0.34]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.075, 0.065, 0.24, 14]} />
        <meshStandardMaterial color="#0f172a" metalness={0.85} roughness={0.2} />
      </mesh>
      {/* Tally Light */}
      <mesh position={[0, 1.5, 0.15]}>
        <boxGeometry args={[0.06, 0.04, 0.04]} />
        <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={1.6} />
      </mesh>
    </group>
  );
}

export function Auditorium() {
  const darkCarpet = useMemo(() => getDarkArenaCarpetTextures(), []);
  const apronCarpet = useMemo(() => getStageApronCarpetTextures(), []);
  const stageDeck = useMemo(() => getStageDeckTextures(), []);
  const studioWall = useMemo(() => getStudioWallTextures(), []);

  const trussLights = useMemo(() => {
    const arr: Array<{ pos: [number, number, number]; color: string }> = [];
    for (let x = -11; x <= 11; x += 2.2) {
      arr.push({ pos: [x, 9.2, -7.8], color: x % 4.4 === 0 ? '#fff6e0' : '#dbeafe' });
    }
    for (let x = -10; x <= 10; x += 3.3) {
      arr.push({ pos: [x, 9.2, 0.5], color: '#fff3d6' });
      arr.push({ pos: [x, 9.2, 7.5], color: '#fff3d6' });
    }
    return arr;
  }, []);

  return (
    <group>
      {/* Main Dark Convention Arena Carpet Floor (matte fabric finish to prevent glare) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 2]} receiveShadow>
        <planeGeometry args={[52, 48]} />
        <meshStandardMaterial
          map={darkCarpet.map}
          roughnessMap={darkCarpet.roughnessMap}
          bumpMap={darkCarpet.bumpMap}
          bumpScale={0.015}
          roughness={0.97}
          metalness={0.0}
        />
      </mesh>

      {/* Light Warm Taupe Carpet Fan / Stage Apron in front of Curved Steps (Reference Image 2) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, -9.8]} scale={[1.45, 0.95, 1]} receiveShadow>
        <circleGeometry args={[9.2, 48, 0, Math.PI]} />
        <meshStandardMaterial
          map={apronCarpet.map}
          roughnessMap={apronCarpet.roughnessMap}
          bumpMap={apronCarpet.bumpMap}
          bumpScale={0.015}
          roughness={0.95}
          metalness={0.0}
        />
      </mesh>

      {/* Grand Curved Multi-Level Auction Stage with 4 Illuminated Steps */}
      <group position={[0, 0, -10.8]}>
        {[
          { radius: 9.2, height: 0.16, y: 0.08 },
          { radius: 8.65, height: 0.16, y: 0.24 },
          { radius: 8.1, height: 0.16, y: 0.4 },
          { radius: 7.55, height: 0.2, y: 0.58 },
        ].map((step, idx) => (
          <group key={idx} position={[0, step.y, 0]} scale={[1.38, 1, 0.72]}>
            <mesh receiveShadow castShadow>
              <cylinderGeometry args={[step.radius, step.radius + 0.06, step.height, 48]} />
              <meshStandardMaterial
                map={stageDeck.map}
                roughnessMap={stageDeck.roughnessMap}
                roughness={0.32}
                metalness={0.28}
              />
            </mesh>
            {/* Cyan/Blue LED Step Riser Strip */}
            <mesh position={[0, step.height / 2 - 0.015, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[step.radius + 0.01, 0.018, 8, 64]} />
              <meshStandardMaterial
                color="#7dd3fc"
                emissive="#38bdf8"
                emissiveIntensity={2.0}
              />
            </mesh>
          </group>
        ))}

        {/* Backlit Framing Pillars flanking the central broadcast LED wall (no center occlusion) */}
        {[-5.55, 5.55].map((px, i) => (
          <group key={i} position={[px, 2.85, -3.55]}>
            <mesh castShadow>
              <boxGeometry args={[0.38, 4.4, 0.34]} />
              <meshStandardMaterial color="#111b33" metalness={0.55} roughness={0.28} />
            </mesh>
            <mesh position={[0, 0, 0.18]}>
              <boxGeometry args={[0.12, 4.2, 0.04]} />
              <meshStandardMaterial
                color="#dbeafe"
                emissive="#60a5fa"
                emissiveIntensity={1.6}
              />
            </mesh>
          </group>
        ))}

        {/* Left & Right Curved Stage Broadcast Desks */}
        <SideStageDesk position={[-4.9, 0.68, 0.45]} rotationY={0.22} />
        <SideStageDesk position={[4.9, 0.68, 0.45]} rotationY={-0.22} />
      </group>

      {/* Suspended Elliptical Halo Canopy over Central Podium */}
      <OverheadHaloCanopy />

      {/* Event-Production Ceiling & Steel Box-Truss Rigging */}
      <mesh position={[0, 10.6, 1]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[52, 48]} />
        <meshStandardMaterial color="#10131c" roughness={0.9} />
      </mesh>
      <MetalTrussBeam position={[0, 9.55, -7.8]} length={28} rotationY={Math.PI / 2} />
      <MetalTrussBeam position={[0, 9.55, 0.5]} length={28} rotationY={Math.PI / 2} />
      <MetalTrussBeam position={[0, 9.55, 7.5]} length={28} rotationY={Math.PI / 2} />
      <MetalTrussBeam position={[-10.5, 9.55, 0]} length={22} />
      <MetalTrussBeam position={[10.5, 9.55, 0]} length={22} />

      {/* Overhead Stage Spotlights & Truss Cans */}
      {trussLights.map((l, idx) => (
        <StageSpotlightFixture key={idx} position={l.pos} color={l.color} />
      ))}

      {/* Convention Arena Perimeter Walls (Dark Ribbed Acoustic Studio Walls) */}
      <mesh position={[0, 5.3, -16.2]} receiveShadow>
        <planeGeometry args={[52, 10.6]} />
        <meshStandardMaterial
          map={studioWall.map}
          roughnessMap={studioWall.roughnessMap}
          bumpMap={studioWall.bumpMap}
          bumpScale={0.03}
          roughness={0.72}
        />
      </mesh>
      <mesh position={[0, 5.3, 19.5]} rotation={[0, Math.PI, 0]} receiveShadow>
        <planeGeometry args={[52, 10.6]} />
        <meshStandardMaterial map={studioWall.map} roughness={0.72} />
      </mesh>
      <mesh position={[-22, 5.3, 1.5]} rotation={[0, Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[44, 10.6]} />
        <meshStandardMaterial map={studioWall.map} roughness={0.72} />
      </mesh>
      <mesh position={[22, 5.3, 1.5]} rotation={[0, -Math.PI / 2, 0]} receiveShadow>
        <planeGeometry args={[44, 10.6]} />
        <meshStandardMaterial map={studioWall.map} roughness={0.72} />
      </mesh>

      {/* Broadcast Camera Tripods Flanking the Stage */}
      <MediaCameraRig position={[-11.2, 0, -6.4]} rotationY={0.45} />
      <MediaCameraRig position={[11.2, 0, -6.4]} rotationY={-0.45} />

      {/* Optional GLB Staff & Spectator Hooks (render when .glb files are supplied) */}
      <group position={[-8.4, 0, -4.8]}>
        <HumanCharacter glbPath="/assets/models/staff_1.glb" pose="standing" state="observing" lookYaw={0.25} phaseOffset={0.5} />
      </group>
      <group position={[8.6, 0, -4.6]}>
        <HumanCharacter glbPath="/assets/models/staff_1.glb" pose="standing" state="walking" lookYaw={-0.3} phaseOffset={2.1} />
      </group>
      {[-12.5, -10.8, 10.8, 12.5].map((sx, idx) => (
        <group key={`spec-${idx}`} position={[sx, 0, 14.2]} rotation={[0, Math.PI, 0]}>
          <mesh castShadow receiveShadow position={[0, 0.23, 0]}>
            <boxGeometry args={[0.48, 0.46, 0.48]} />
            <meshStandardMaterial color="#1f2937" roughness={0.75} />
          </mesh>
          <mesh castShadow receiveShadow position={[0, 0.66, -0.2]}>
            <boxGeometry args={[0.46, 0.46, 0.08]} />
            <meshStandardMaterial color="#1f2937" roughness={0.75} />
          </mesh>
          <HumanCharacter glbPath="/assets/models/spectator_1.glb" pose="seated" state="seated_idle" phaseOffset={idx * 1.1} />
        </group>
      ))}
    </group>
  );
}
