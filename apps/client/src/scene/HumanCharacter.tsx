import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { buildRetargetedClipsForSkeleton, type CharacterClipSet } from './characterAnimations';

export type CharacterPose = 'standing' | 'seated';
export type CharacterState =
  | 'idle'
  | 'standing_idle'
  | 'seated_idle'
  | 'walking'
  | 'breathing'
  | 'head_turn'
  | 'talking'
  | 'raising_paddle'
  | 'lowering_paddle'
  | 'clapping'
  | 'celebrating'
  | 'disappointed'
  | 'hammering'
  | 'observing';

export interface GlbAvailabilityReport {
  checked: boolean;
  missingPaths: string[];
  loadedPaths: string[];
}

const gltfLoader = new GLTFLoader();
gltfLoader.setWithCredentials(true);
const modelCache = new Map<
  string,
  Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] } | null>
>();

const RIGHT_HAND_BONE_NAMES = [
  'mixamorigRightHand',
  'RightHand',
  'hand_r',
  'Hand_R',
  'Bip01_R_Hand',
  'wrist_r',
];

const ONE_SHOT_STATES = new Set<CharacterState>([
  'raising_paddle',
  'lowering_paddle',
  'hammering',
]);

export function loadOptionalGlb(path: string) {
  let pending = modelCache.get(path);
  if (!pending) {
    pending = fetch(path, { method: 'HEAD', credentials: 'include' })
      .then((res) => {
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || contentType.includes('text/html')) {
          return null;
        }
        return new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] } | null>(
          (resolve) => {
            gltfLoader.load(
              path,
              (gltf) => {
                gltf.scene.traverse((obj) => {
                  if ((obj as THREE.Mesh).isMesh) {
                    const mesh = obj as THREE.Mesh;
                    mesh.receiveShadow = true;
                    const mat = mesh.material;
                    if (mat && !Array.isArray(mat) && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
                      const stdMat = mat as THREE.MeshStandardMaterial;
                      for (const tex of [stdMat.map, stdMat.normalMap, stdMat.roughnessMap, stdMat.metalnessMap]) {
                        if (tex) {
                          tex.anisotropy = 4;
                          tex.minFilter = THREE.LinearMipmapLinearFilter;
                          tex.magFilter = THREE.LinearFilter;
                        }
                      }
                    }
                  }
                });
                resolve({ scene: gltf.scene, animations: gltf.animations });
              },
              undefined,
              () => resolve(null)
            );
          }
        );
      })
      .catch(() => null);
    modelCache.set(path, pending);
  }
  return pending;
}

export function useCharacterAssetReport(paths: string[], enabled = true): GlbAvailabilityReport {
  const [report, setReport] = useState<GlbAvailabilityReport>({
    checked: false,
    missingPaths: [],
    loadedPaths: [],
  });

  const key = paths.join('|');
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    Promise.all(paths.map(async (p) => ({ path: p, glb: await loadOptionalGlb(p) }))).then(
      (results) => {
        if (!active) return;
        setReport({
          checked: true,
          missingPaths: results.filter((r) => !r.glb).map((r) => r.path),
          loadedPaths: results.filter((r) => Boolean(r.glb)).map((r) => r.path),
        });
      }
    );
    return () => {
      active = false;
    };
  }, [key, enabled]);

  return report;
}

interface HumanCharacterProps {
  glbPath: string;
  fallbackGlbPath?: string;
  pose: CharacterPose;
  state: CharacterState;
  lookYaw?: number;
  phaseOffset?: number;
  tintColor?: string;
  suitEmissiveIntensity?: number;
  hairTintColor?: string;
  glassesVisible?: boolean;
  scale?: number;
  castShadow?: boolean;
  rightHandProp?: ReactNode;
  chestProp?: ReactNode;
  onLoadedChange?: (loaded: boolean) => void;
  onAnimationProgress?: (state: CharacterState, timeSec: number) => void;
}

function isRightHandBone(name: string): boolean {
  const lower = name.toLowerCase();
  return RIGHT_HAND_BONE_NAMES.some((n) => {
    const target = n.toLowerCase();
    return lower === target || lower.endsWith(':' + target) || lower.endsWith('/' + target);
  });
}

function isChestBone(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower === 'spine2' ||
    lower === 'mixamorigspine2' ||
    lower.endsWith(':spine2') ||
    lower.endsWith('/spine2')
  );
}

/**
 * Rigged GLB Human Loader with SkeletonUtils cloning, procedural clip retargeting,
 * AnimationMixer blending, right-hand bone attachment portal, and distance throttling.
 * Returns null when neither glbPath nor fallbackGlbPath exists (zero primitive stand-ins).
 */
export function HumanCharacter({
  glbPath,
  fallbackGlbPath,
  pose,
  state,
  lookYaw = 0,
  phaseOffset = 0,
  tintColor,
  suitEmissiveIntensity = 0.14,
  hairTintColor,
  glassesVisible,
  scale = 1,
  castShadow = false,
  rightHandProp,
  chestProp,
  onLoadedChange,
  onAnimationProgress,
}: HumanCharacterProps) {
  const groupRef = useRef<THREE.Group>(null);
  const frameCounter = useRef(0);
  const accumulatedDelta = useRef(0);
  const hasPlayedInitial = useRef(false);
  const activeActionRef = useRef<THREE.AnimationAction | null>(null);
  const worldPos = useMemo(() => new THREE.Vector3(), []);

  const [glbAsset, setGlbAsset] = useState<{
    scene: THREE.Group;
    animations: THREE.AnimationClip[];
  } | null>(null);

  useEffect(() => {
    let mounted = true;
    loadOptionalGlb(glbPath).then(async (loaded) => {
      if (!mounted) return;
      if (loaded) {
        setGlbAsset(loaded);
        onLoadedChange?.(true);
        return;
      }
      if (fallbackGlbPath && fallbackGlbPath !== glbPath) {
        const fallbackLoaded = await loadOptionalGlb(fallbackGlbPath);
        if (!mounted) return;
        if (fallbackLoaded) {
          setGlbAsset(fallbackLoaded);
          onLoadedChange?.(true);
          return;
        }
      }
      onLoadedChange?.(false);
    });
    return () => {
      mounted = false;
    };
  }, [glbPath, fallbackGlbPath, onLoadedChange]);

  const { clonedScene, rightHandBone, chestBone, clipSet } = useMemo<{
    clonedScene: THREE.Group | null;
    rightHandBone: THREE.Object3D | null;
    chestBone: THREE.Object3D | null;
    clipSet: CharacterClipSet | null;
  }>(() => {
    if (!glbAsset) {
      return { clonedScene: null, rightHandBone: null, chestBone: null, clipSet: null };
    }
    const cloned = cloneSkinned(glbAsset.scene) as THREE.Group;
    let foundHand: THREE.Object3D | null = null;
    let foundChest: THREE.Object3D | null = null;

    cloned.traverse((obj) => {
      if ((obj as THREE.Bone).isBone || obj.type === 'Bone') {
        if (!foundHand && isRightHandBone(obj.name)) {
          foundHand = obj;
        }
        if (!foundChest && isChestBone(obj.name)) {
          foundChest = obj;
        }
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const nameLower = mesh.name.toLowerCase();
        const isSmallDetailMesh =
          nameLower.includes('glasses') ||
          nameLower.includes('eye') ||
          nameLower.includes('teeth') ||
          nameLower.includes('hair');
        mesh.castShadow = castShadow && !isSmallDetailMesh;
        mesh.receiveShadow = true;

        if (typeof glassesVisible === 'boolean' && nameLower.includes('glasses')) {
          mesh.visible = glassesVisible;
        }

        const mat = mesh.material;
        if (mat && !Array.isArray(mat) && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
          const stdMat = mat as THREE.MeshStandardMaterial;
          const matLower = stdMat.name.toLowerCase();
          const isOutfit =
            nameLower.includes('suit') ||
            nameLower.includes('jacket') ||
            nameLower.includes('blazer') ||
            nameLower.includes('avaturn_look') ||
            matLower.includes('look');
          const isHair = nameLower.includes('hair') || matLower.includes('hair');

          if (tintColor && isOutfit) {
            const clonedMat = stdMat.clone();
            const tint = new THREE.Color(tintColor);
            clonedMat.color.lerp(tint, 0.78);
            clonedMat.emissive.copy(tint);
            clonedMat.emissiveIntensity = suitEmissiveIntensity;
            clonedMat.roughness = Math.min(0.88, clonedMat.roughness + 0.04);
            mesh.material = clonedMat;
          } else if (hairTintColor && isHair) {
            const clonedMat = stdMat.clone();
            clonedMat.color.lerp(new THREE.Color(hairTintColor), 0.72);
            mesh.material = clonedMat;
          }
        }
      }
    });

    const builtClips = buildRetargetedClipsForSkeleton(cloned, glbAsset.animations);
    return { clonedScene: cloned, rightHandBone: foundHand, chestBone: foundChest, clipSet: builtClips };
  }, [glbAsset, tintColor, suitEmissiveIntensity, hairTintColor, glassesVisible, castShadow]);

  const mixer = useMemo(() => {
    if (!clonedScene) return null;
    hasPlayedInitial.current = false;
    return new THREE.AnimationMixer(clonedScene);
  }, [clonedScene]);

  useEffect(() => {
    if (!mixer || !clipSet) return;

    const clipNameByState: Record<CharacterState, string[]> = {
      idle: pose === 'seated' ? ['SeatedIdle', 'Breathing', 'standing_idle'] : ['StandingIdle', 'standing_idle', 'Idle'],
      standing_idle: ['StandingIdle', 'standing_idle', 'Idle', 'SeatedIdle'],
      seated_idle: ['SeatedIdle', 'Breathing'],
      walking: ['Walk', 'Walking', 'SeatedIdle'],
      breathing: [pose === 'seated' ? 'SeatedIdle' : 'standing_idle', 'Breathing'],
      head_turn: ['HeadTurn', pose === 'seated' ? 'SeatedIdle' : 'standing_idle'],
      talking: pose === 'standing' ? ['Talk', 'Gesture', 'standing_idle'] : ['Discuss', 'Talk', 'SeatedIdle'],
      raising_paddle: ['RaisePaddle', 'SeatedIdle'],
      lowering_paddle: ['LowerPaddle', 'SeatedIdle'],
      clapping: ['Clap', 'Celebrate', 'SeatedIdle'],
      celebrating: ['Celebrate', 'Clap', 'SeatedIdle'],
      disappointed: ['Disappointed', 'SeatedIdle'],
      hammering: ['StrikeHammer', 'Talk', 'standing_idle'],
      observing: [pose === 'seated' ? 'SeatedIdle' : 'standing_idle'],
    };

    const candidates = clipNameByState[state];
    let clip: THREE.AnimationClip | undefined;
    for (const candidate of candidates) {
      if (clipSet.clipsByKey[candidate]) {
        clip = clipSet.clipsByKey[candidate];
        break;
      }
      const fuzzyKey = Object.keys(clipSet.clipsByKey).find((k) =>
        k.toLowerCase().includes(candidate.toLowerCase())
      );
      if (fuzzyKey) {
        clip = clipSet.clipsByKey[fuzzyKey];
        break;
      }
    }

    if (!clip) {
      clip = Object.values(clipSet.clipsByKey)[0];
    }
    if (!clip) return;

    const action = mixer.clipAction(clip);
    activeActionRef.current = action;
    if (ONE_SHOT_STATES.has(state)) {
      action.setLoop(THREE.LoopOnce, 1);
      action.clampWhenFinished = true;
      action.timeScale = 1.0;
    } else {
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.clampWhenFinished = false;
      action.timeScale = 0.94 + ((phaseOffset * 13) % 14) / 100;
      action.time = (phaseOffset * 0.7) % Math.max(0.5, clip.duration);
    }

    if (!hasPlayedInitial.current) {
      hasPlayedInitial.current = true;
      action.reset().setEffectiveWeight(1).play();
      mixer.update(0.016);
    } else {
      action.reset().fadeIn(0.22).play();
    }

    return () => {
      action.fadeOut(0.2);
      if (activeActionRef.current === action) {
        activeActionRef.current = null;
      }
    };
  }, [mixer, clipSet, state, pose, phaseOffset]);

  // Distance-based animation update throttling for 50+ characters
  useFrame(({ camera }, delta) => {
    if (!mixer || !groupRef.current) return;
    accumulatedDelta.current += delta;
    frameCounter.current++;

    groupRef.current.getWorldPosition(worldPos);
    const dist = camera.position.distanceTo(worldPos);

    const stride = dist > 20 ? 5 : dist > 11 ? 3 : 1;
    if (frameCounter.current % stride === 0) {
      mixer.update(accumulatedDelta.current);
      accumulatedDelta.current = 0;
      if (onAnimationProgress && activeActionRef.current) {
        onAnimationProgress(state, activeActionRef.current.time);
      }
    }
  });

  if (!clonedScene) {
    return null;
  }

  return (
    <group ref={groupRef} rotation={[0, lookYaw, 0]} scale={[scale, scale, scale]}>
      <primitive object={clonedScene} />
      {rightHandProp && rightHandBone ? createPortal(rightHandProp, rightHandBone) : null}
      {chestProp && chestBone ? createPortal(chestProp, chestBone) : null}
    </group>
  );
}
