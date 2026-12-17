import * as THREE from 'three';

export interface CharacterClipSet {
  clipsByKey: Record<string, THREE.AnimationClip>;
  missingEmbeddedNames: string[];
}

interface RestTransform {
  node: THREE.Object3D;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

type BoneRole =
  | 'hips'
  | 'spine'
  | 'spine1'
  | 'spine2'
  | 'neck'
  | 'head'
  | 'leftShoulder'
  | 'leftArm'
  | 'leftForeArm'
  | 'leftHand'
  | 'rightShoulder'
  | 'rightArm'
  | 'rightForeArm'
  | 'rightHand'
  | 'leftUpLeg'
  | 'leftLeg'
  | 'leftFoot'
  | 'rightUpLeg'
  | 'rightLeg'
  | 'rightFoot'
  | 'leftIndex1'
  | 'leftMiddle1'
  | 'leftRing1'
  | 'leftPinky1'
  | 'rightThumb1'
  | 'rightIndex1'
  | 'rightIndex2'
  | 'rightMiddle1'
  | 'rightMiddle2'
  | 'rightRing1'
  | 'rightRing2'
  | 'rightPinky1'
  | 'rightPinky2';

const BONE_ALIASES: Record<BoneRole, string[]> = {
  hips: ['Hips', 'mixamorigHips'],
  spine: ['Spine', 'mixamorigSpine'],
  spine1: ['Spine1', 'mixamorigSpine1'],
  spine2: ['Spine2', 'mixamorigSpine2'],
  neck: ['Neck', 'mixamorigNeck'],
  head: ['Head', 'mixamorigHead'],
  leftShoulder: ['LeftShoulder', 'mixamorigLeftShoulder'],
  leftArm: ['LeftArm', 'mixamorigLeftArm'],
  leftForeArm: ['LeftForeArm', 'mixamorigLeftForeArm'],
  leftHand: ['LeftHand', 'mixamorigLeftHand'],
  rightShoulder: ['RightShoulder', 'mixamorigRightShoulder'],
  rightArm: ['RightArm', 'mixamorigRightArm'],
  rightForeArm: ['RightForeArm', 'mixamorigRightForeArm'],
  rightHand: ['RightHand', 'mixamorigRightHand'],
  leftUpLeg: ['LeftUpLeg', 'mixamorigLeftUpLeg'],
  leftLeg: ['LeftLeg', 'mixamorigLeftLeg'],
  leftFoot: ['LeftFoot', 'mixamorigLeftFoot'],
  rightUpLeg: ['RightUpLeg', 'mixamorigRightUpLeg'],
  rightLeg: ['RightLeg', 'mixamorigRightLeg'],
  rightFoot: ['RightFoot', 'mixamorigRightFoot'],
  leftIndex1: ['LeftHandIndex1', 'mixamorigLeftHandIndex1'],
  leftMiddle1: ['LeftHandMiddle1', 'mixamorigLeftHandMiddle1'],
  leftRing1: ['LeftHandRing1', 'mixamorigLeftHandRing1'],
  leftPinky1: ['LeftHandPinky1', 'mixamorigLeftHandPinky1'],
  rightThumb1: ['RightHandThumb1', 'mixamorigRightHandThumb1'],
  rightIndex1: ['RightHandIndex1', 'mixamorigRightHandIndex1'],
  rightIndex2: ['RightHandIndex2', 'mixamorigRightHandIndex2'],
  rightMiddle1: ['RightHandMiddle1', 'mixamorigRightHandMiddle1'],
  rightMiddle2: ['RightHandMiddle2', 'mixamorigRightHandMiddle2'],
  rightRing1: ['RightHandRing1', 'mixamorigRightHandRing1'],
  rightRing2: ['RightHandRing2', 'mixamorigRightHandRing2'],
  rightPinky1: ['RightHandPinky1', 'mixamorigRightHandPinky1'],
  rightPinky2: ['RightHandPinky2', 'mixamorigRightHandPinky2'],
};

const EXPECTED_CLIPS = [
  'SeatedIdle',
  'Discuss',
  'HeadTurn',
  'RaisePaddle',
  'LowerPaddle',
  'Celebrate',
  'Clap',
  'Disappointed',
  'Talk',
  'StrikeHammer',
] as const;

function resolveRigBones(root: THREE.Object3D): Map<BoneRole, THREE.Object3D> {
  const byName = new Map<string, THREE.Object3D>();
  root.traverse((obj) => {
    if (obj.name && !byName.has(obj.name)) {
      byName.set(obj.name, obj);
    }
  });

  const resolved = new Map<BoneRole, THREE.Object3D>();
  for (const [role, candidates] of Object.entries(BONE_ALIASES) as [BoneRole, string[]][]) {
    for (const candidate of candidates) {
      const exact = byName.get(candidate);
      if (exact) {
        resolved.set(role, exact);
        break;
      }
    }
    if (!resolved.has(role)) {
      for (const [name, obj] of byName.entries()) {
        if (candidates.some((c) => name.toLowerCase().endsWith(c.toLowerCase()))) {
          resolved.set(role, obj);
          break;
        }
      }
    }
  }
  return resolved;
}

function captureRestPose(bones: Map<BoneRole, THREE.Object3D>): Map<BoneRole, RestTransform> {
  const rest = new Map<BoneRole, RestTransform>();
  for (const [role, node] of bones.entries()) {
    rest.set(role, {
      node,
      position: node.position.clone(),
      quaternion: node.quaternion.clone(),
    });
  }
  return rest;
}

function restoreRestPose(rest: Map<BoneRole, RestTransform>) {
  for (const entry of rest.values()) {
    entry.node.position.copy(entry.position);
    entry.node.quaternion.copy(entry.quaternion);
  }
}

function applyLocalOffsetEuler(
  rest: Map<BoneRole, RestTransform>,
  role: BoneRole,
  rx: number,
  ry: number,
  rz: number
) {
  const entry = rest.get(role);
  if (!entry) return;
  const delta = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
  entry.node.quaternion.copy(entry.quaternion).multiply(delta);
}

/**
 * Rig-independent world-direction bone aiming:
 * Computes the local quaternion on `role` so the vector pointing to `childRole`
 * aligns cleanly with `desiredWorldDir` regardless of bone roll convention.
 */
function aimBoneWorld(
  root: THREE.Object3D,
  bones: Map<BoneRole, THREE.Object3D>,
  role: BoneRole,
  childRole: BoneRole,
  desiredWorldDir: THREE.Vector3,
  twistRad = 0
) {
  const bone = bones.get(role);
  const child = bones.get(childRole);
  if (!bone || !child || !bone.parent) return;

  root.updateMatrixWorld(true);
  const parentWorldQ = new THREE.Quaternion();
  bone.parent.getWorldQuaternion(parentWorldQ);

  const curWorldQ = new THREE.Quaternion();
  bone.getWorldQuaternion(curWorldQ);

  const localLimbDir = child.position.clone().normalize();
  if (localLimbDir.lengthSq() < 1e-6) return;

  const worldLimbDir = localLimbDir.applyQuaternion(curWorldQ).normalize();
  const targetDir = desiredWorldDir.clone().normalize();
  const deltaWorld = new THREE.Quaternion().setFromUnitVectors(worldLimbDir, targetDir);
  const newWorldQ = deltaWorld.multiply(curWorldQ);

  if (Math.abs(twistRad) > 1e-4) {
    const twistQ = new THREE.Quaternion().setFromAxisAngle(targetDir, twistRad);
    newWorldQ.premultiply(twistQ);
  }

  bone.quaternion.copy(parentWorldQ).invert().multiply(newWorldQ);
}

interface KeyframePose {
  hipsPos: THREE.Vector3;
  rotations: Map<BoneRole, THREE.Quaternion>;
}

function snapshotPose(bones: Map<BoneRole, THREE.Object3D>, rolesToTrack: BoneRole[]): KeyframePose {
  const hips = bones.get('hips');
  const hipsPos = hips ? hips.position.clone() : new THREE.Vector3(0, 0.53, -0.04);
  const rotations = new Map<BoneRole, THREE.Quaternion>();
  for (const role of rolesToTrack) {
    const b = bones.get(role);
    if (b) {
      rotations.set(role, b.quaternion.clone());
    }
  }
  return { hipsPos, rotations };
}

function applySeatedBasePose(
  root: THREE.Object3D,
  bones: Map<BoneRole, THREE.Object3D>,
  rest: Map<BoneRole, RestTransform>,
  options?: {
    spinePitch?: number;
    spineYaw?: number;
    neckPitch?: number;
    headYaw?: number;
    headPitch?: number;
    chestBreath?: number;
  }
) {
  restoreRestPose(rest);

  const hips = bones.get('hips');
  if (hips) {
    // Anchor hips directly atop the 0.46m banquet chair cushion so shoes rest on floor (y ~ 0.04m)
    hips.position.set(0, 0.53, -0.02);
  }

  // Forward thighs clearing beneath 0.76m tabletop, vertical shins to floor
  aimBoneWorld(root, bones, 'leftUpLeg', 'leftLeg', new THREE.Vector3(-0.04, -0.05, 1.0));
  aimBoneWorld(root, bones, 'rightUpLeg', 'rightLeg', new THREE.Vector3(0.04, -0.05, 1.0));
  aimBoneWorld(root, bones, 'leftLeg', 'leftFoot', new THREE.Vector3(-0.02, -1.0, 0.04));
  aimBoneWorld(root, bones, 'rightLeg', 'rightFoot', new THREE.Vector3(0.02, -1.0, 0.04));

  const spinePitch = options?.spinePitch ?? 0.05;
  const spineYaw = options?.spineYaw ?? 0;
  const chestBreath = options?.chestBreath ?? 0;

  applyLocalOffsetEuler(rest, 'spine', spinePitch, spineYaw * 0.5, 0);
  applyLocalOffsetEuler(rest, 'spine1', chestBreath, spineYaw * 0.5, 0);
  applyLocalOffsetEuler(rest, 'spine2', -chestBreath * 0.5, 0, 0);
  applyLocalOffsetEuler(rest, 'neck', options?.neckPitch ?? 0.02, (options?.headYaw ?? 0) * 0.35, 0);
  applyLocalOffsetEuler(rest, 'head', options?.headPitch ?? 0.02, (options?.headYaw ?? 0) * 0.65, 0);
}

function setRestingTableArms(
  root: THREE.Object3D,
  bones: Map<BoneRole, THREE.Object3D>,
  rest: Map<BoneRole, RestTransform>
) {
  // Natural pronated forearms resting gently toward the tabletop
  aimBoneWorld(root, bones, 'leftArm', 'leftForeArm', new THREE.Vector3(0.22, -0.76, 0.61));
  aimBoneWorld(root, bones, 'leftForeArm', 'leftHand', new THREE.Vector3(-0.14, -0.22, 0.96), -0.95);
  aimBoneWorld(root, bones, 'rightArm', 'rightForeArm', new THREE.Vector3(-0.22, -0.76, 0.61));
  aimBoneWorld(root, bones, 'rightForeArm', 'rightHand', new THREE.Vector3(0.14, -0.14, 0.98), 0.75);

  // Relaxed natural finger drape
  for (const role of ['leftIndex1', 'leftMiddle1', 'leftRing1', 'leftPinky1'] as const) {
    applyLocalOffsetEuler(rest, role, 0.35, 0, 0);
  }
  for (const role of ['rightIndex1', 'rightMiddle1', 'rightRing1', 'rightPinky1'] as const) {
    applyLocalOffsetEuler(rest, role, 0.45, 0, 0);
  }
  for (const role of ['rightIndex2', 'rightMiddle2', 'rightRing2', 'rightPinky2'] as const) {
    applyLocalOffsetEuler(rest, role, 0.35, 0, 0);
  }
}

function setRaisedPaddleRightArm(
  root: THREE.Object3D,
  bones: Map<BoneRole, THREE.Object3D>,
  rest: Map<BoneRole, RestTransform>,
  raiseAmount: number
) {
  const upperStart = new THREE.Vector3(-0.22, -0.76, 0.61).normalize();
  const upperRaised = new THREE.Vector3(-0.18, 0.72, 0.67).normalize();
  const upperDir = upperStart.lerp(upperRaised, raiseAmount).normalize();

  const foreStart = new THREE.Vector3(0.14, -0.14, 0.98).normalize();
  const foreRaised = new THREE.Vector3(0.04, 0.95, 0.30).normalize();
  const foreDir = foreStart.lerp(foreRaised, raiseAmount).normalize();

  const foreTwist = THREE.MathUtils.lerp(0.75, 0.0, raiseAmount);
  aimBoneWorld(root, bones, 'rightArm', 'rightForeArm', upperDir);
  aimBoneWorld(root, bones, 'rightForeArm', 'rightHand', foreDir, foreTwist);

  // Close fingers around paddle wooden handle
  const curl = THREE.MathUtils.lerp(0.45, 1.05, raiseAmount);
  for (const role of ['rightIndex1', 'rightMiddle1', 'rightRing1', 'rightPinky1'] as const) {
    applyLocalOffsetEuler(rest, role, curl, 0, 0);
  }
  for (const role of ['rightIndex2', 'rightMiddle2', 'rightRing2', 'rightPinky2'] as const) {
    applyLocalOffsetEuler(rest, role, curl * 0.85, 0, 0);
  }
  applyLocalOffsetEuler(rest, 'rightThumb1', 0.25, 0.15, 0.45 * raiseAmount);
}

function compileClip(
  name: string,
  times: number[],
  poses: KeyframePose[],
  bones: Map<BoneRole, THREE.Object3D>,
  rolesToTrack: BoneRole[]
): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];

  const hipsBone = bones.get('hips');
  if (hipsBone) {
    const posValues: number[] = [];
    for (const p of poses) {
      posValues.push(p.hipsPos.x, p.hipsPos.y, p.hipsPos.z);
    }
    tracks.push(new THREE.VectorKeyframeTrack(`${hipsBone.name}.position`, times, posValues));
  }

  for (const role of rolesToTrack) {
    const bone = bones.get(role);
    if (!bone) continue;
    const quatValues: number[] = [];
    for (const pose of poses) {
      const q = pose.rotations.get(role) ?? bone.quaternion;
      quatValues.push(q.x, q.y, q.z, q.w);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, times, quatValues));
  }

  const duration = times[times.length - 1] ?? 1;
  return new THREE.AnimationClip(name, duration, tracks);
}

const SEATED_TRACKED_ROLES: BoneRole[] = [
  'hips',
  'spine',
  'spine1',
  'spine2',
  'neck',
  'head',
  'leftArm',
  'leftForeArm',
  'leftHand',
  'rightArm',
  'rightForeArm',
  'rightHand',
  'leftUpLeg',
  'leftLeg',
  'leftFoot',
  'rightUpLeg',
  'rightLeg',
  'rightFoot',
  'leftIndex1',
  'leftMiddle1',
  'leftRing1',
  'leftPinky1',
  'rightThumb1',
  'rightIndex1',
  'rightIndex2',
  'rightMiddle1',
  'rightMiddle2',
  'rightRing1',
  'rightRing2',
  'rightPinky1',
  'rightPinky2',
];

/**
 * Inspects embedded GLB clips and synthesizes any missing seated/auction clips
 * directly onto the avatar's actual bone hierarchy so THREE.AnimationMixer drives
 * realistic seated postures, paddle raises, discussions, clapping, and celebrations.
 */
export function buildRetargetedClipsForSkeleton(
  root: THREE.Object3D,
  embeddedClips: THREE.AnimationClip[]
): CharacterClipSet {
  const bones = resolveRigBones(root);
  const rest = captureRestPose(bones);
  const clipsByKey: Record<string, THREE.AnimationClip> = {};
  const missingEmbeddedNames: string[] = [];

  // Map any existing embedded clips cleanly first
  for (const clip of embeddedClips) {
    const lower = clip.name.toLowerCase();
    if (lower.includes('idle') && !lower.includes('seated')) {
      clipsByKey.standing_idle = clip;
    }
    clipsByKey[clip.name] = clip;
  }

  const hasEmbedded = (name: string) =>
    embeddedClips.find((c) => c.name.toLowerCase().includes(name.toLowerCase()));

  for (const expected of EXPECTED_CLIPS) {
    const found = hasEmbedded(expected);
    if (found) {
      clipsByKey[expected] = found;
    } else {
      missingEmbeddedNames.push(expected);
    }
  }

  if (bones.size === 0) {
    return { clipsByKey, missingEmbeddedNames };
  }

  // 1. SeatedIdle (gentle breathing + subtle attentive head movement)
  if (!clipsByKey.SeatedIdle) {
    const times = [0, 1.8, 3.6, 5.2, 6.4];
    const poses: KeyframePose[] = [];
    const breaths = [0.0, 0.028, 0.005, 0.024, 0.0];
    const headYaws = [0.0, 0.07, -0.05, 0.03, 0.0];

    for (let i = 0; i < times.length; i++) {
      applySeatedBasePose(root, bones, rest, {
        spinePitch: 0.05,
        chestBreath: breaths[i],
        headYaw: headYaws[i],
      });
      setRestingTableArms(root, bones, rest);
      poses.push(snapshotPose(bones, SEATED_TRACKED_ROLES));
    }
    clipsByKey.SeatedIdle = compileClip('SeatedIdle', times, poses, bones, SEATED_TRACKED_ROLES);
  }

  // 2. Discuss (animated team strategy chatter leaning toward teammates)
  if (!clipsByKey.Discuss) {
    const times = [0, 0.85, 1.75, 2.65, 3.5];
    const poses: KeyframePose[] = [];
    const yaws = [0.04, 0.24, -0.20, 0.16, 0.04];
    const spineYaws = [0.0, 0.12, -0.10, 0.08, 0.0];
    const gestureLift = [0.15, 0.55, 0.25, 0.45, 0.15];

    for (let i = 0; i < times.length; i++) {
      const lift = gestureLift[i] ?? 0.15;
      applySeatedBasePose(root, bones, rest, {
        spinePitch: 0.11,
        spineYaw: spineYaws[i],
        headYaw: yaws[i],
        headPitch: 0.04,
      });
      setRestingTableArms(root, bones, rest);
      // Expressive hand gesture above tabletop
      aimBoneWorld(
        root,
        bones,
        'leftForeArm',
        'leftHand',
        new THREE.Vector3(0.05, 0.15 + lift * 0.45, 0.88)
      );
      aimBoneWorld(
        root,
        bones,
        'rightForeArm',
        'rightHand',
        new THREE.Vector3(0.18, 0.05 + lift * 0.25, 0.94)
      );
      poses.push(snapshotPose(bones, SEATED_TRACKED_ROLES));
    }
    clipsByKey.Discuss = compileClip('Discuss', times, poses, bones, SEATED_TRACKED_ROLES);
  }

  // 3. HeadTurn (checking rival tables and looking back toward stage)
  if (!clipsByKey.HeadTurn) {
    const times = [0, 1.0, 2.2, 3.2];
    const poses: KeyframePose[] = [];
    const yaws = [0.0, -0.34, 0.28, 0.0];
    for (let i = 0; i < times.length; i++) {
      applySeatedBasePose(root, bones, rest, {
        spinePitch: 0.05,
        headYaw: yaws[i],
      });
      setRestingTableArms(root, bones, rest);
      poses.push(snapshotPose(bones, SEATED_TRACKED_ROLES));
    }
    clipsByKey.HeadTurn = compileClip('HeadTurn', times, poses, bones, SEATED_TRACKED_ROLES);
  }

  // 4. RaisePaddle (crisp bid raise lifting RightHand clearly overhead with paddle)
  if (!clipsByKey.RaisePaddle) {
    const times = [0, 0.26, 0.55];
    const poses: KeyframePose[] = [];
    const amounts = [0.0, 0.82, 1.0];
    for (let i = 0; i < times.length; i++) {
      const amt = amounts[i] ?? 0;
      applySeatedBasePose(root, bones, rest, {
        spinePitch: 0.04 - amt * 0.05,
        headPitch: -amt * 0.06,
      });
      setRestingTableArms(root, bones, rest);
      setRaisedPaddleRightArm(root, bones, rest, amt);
      poses.push(snapshotPose(bones, SEATED_TRACKED_ROLES));
    }
    clipsByKey.RaisePaddle = compileClip('RaisePaddle', times, poses, bones, SEATED_TRACKED_ROLES);
  }

  // 5. LowerPaddle (smooth return from raised paddle back down to tabletop)
  if (!clipsByKey.LowerPaddle) {
    const times = [0, 0.25, 0.55];
    const poses: KeyframePose[] = [];
    const amounts = [1.0, 0.35, 0.0];
    for (let i = 0; i < times.length; i++) {
      const amt = amounts[i] ?? 0;
      applySeatedBasePose(root, bones, rest, {
        spinePitch: 0.04 - amt * 0.04,
      });
      setRestingTableArms(root, bones, rest);
      setRaisedPaddleRightArm(root, bones, rest, amt);
      poses.push(snapshotPose(bones, SEATED_TRACKED_ROLES));
    }
    clipsByKey.LowerPaddle = compileClip('LowerPaddle', times, poses, bones, SEATED_TRACKED_ROLES);
  }

  // 6. Celebrate (winning franchise fist/arm pumps)
  if (!clipsByKey.Celebrate) {
    const times = [0, 0.45, 0.9, 1.35, 1.8];
    const poses: KeyframePose[] = [];
    const pumps = [0.65, 1.0, 0.72, 1.0, 0.65];
    for (let i = 0; i < times.length; i++) {
      const p = pumps[i] ?? 0.65;
      applySeatedBasePose(root, bones, rest, {
        spinePitch: -0.05 * p,
        headPitch: -0.10 * p,
        chestBreath: 0.03 * p,
      });
      aimBoneWorld(
        root,
        bones,
        'leftArm',
        'leftForeArm',
        new THREE.Vector3(0.32, 0.55 + p * 0.35, 0.48)
      );
      aimBoneWorld(
        root,
        bones,
        'leftForeArm',
        'leftHand',
        new THREE.Vector3(0.08, 0.85 + p * 0.14, 0.28)
      );
      aimBoneWorld(
        root,
        bones,
        'rightArm',
        'rightForeArm',
        new THREE.Vector3(-0.32, 0.55 + p * 0.35, 0.48)
      );
      aimBoneWorld(
        root,
        bones,
        'rightForeArm',
        'rightHand',
        new THREE.Vector3(-0.08, 0.85 + p * 0.14, 0.28)
      );
      poses.push(snapshotPose(bones, SEATED_TRACKED_ROLES));
    }
    clipsByKey.Celebrate = compileClip('Celebrate', times, poses, bones, SEATED_TRACKED_ROLES);
  }

  // 7. Clap (rhythmic applause at chest level)
  if (!clipsByKey.Clap) {
    const times = [0, 0.22, 0.44, 0.66, 0.88];
    const poses: KeyframePose[] = [];
    const spreads = [0.12, 0.36, 0.12, 0.36, 0.12];
    for (let i = 0; i < times.length; i++) {
      const s = spreads[i] ?? 0.12;
      applySeatedBasePose(root, bones, rest, {
        spinePitch: 0.06,
        headPitch: i % 2 === 0 ? 0.05 : 0.01,
      });
      aimBoneWorld(root, bones, 'leftArm', 'leftForeArm', new THREE.Vector3(0.20, -0.58, 0.78));
      aimBoneWorld(
        root,
        bones,
        'leftForeArm',
        'leftHand',
        new THREE.Vector3(-0.68 + s * 0.45, 0.30, 0.68)
      );
      aimBoneWorld(root, bones, 'rightArm', 'rightForeArm', new THREE.Vector3(-0.20, -0.58, 0.78));
      aimBoneWorld(
        root,
        bones,
        'rightForeArm',
        'rightHand',
        new THREE.Vector3(0.68 - s * 0.45, 0.30, 0.68)
      );
      poses.push(snapshotPose(bones, SEATED_TRACKED_ROLES));
    }
    clipsByKey.Clap = compileClip('Clap', times, poses, bones, SEATED_TRACKED_ROLES);
  }

  // 8. Disappointed (head shake & slumped posture after losing a bid)
  if (!clipsByKey.Disappointed) {
    const times = [0, 0.6, 1.3, 2.0, 2.6];
    const poses: KeyframePose[] = [];
    const shakes = [0.0, -0.22, 0.22, -0.14, 0.0];
    for (let i = 0; i < times.length; i++) {
      applySeatedBasePose(root, bones, rest, {
        spinePitch: 0.16,
        headPitch: 0.20,
        headYaw: shakes[i],
      });
      setRestingTableArms(root, bones, rest);
      poses.push(snapshotPose(bones, SEATED_TRACKED_ROLES));
    }
    clipsByKey.Disappointed = compileClip('Disappointed', times, poses, bones, SEATED_TRACKED_ROLES);
  }

  const STANDING_TRACKED_ROLES: BoneRole[] = [
    'hips',
    'spine',
    'spine1',
    'spine2',
    'neck',
    'head',
    'leftArm',
    'leftForeArm',
    'leftHand',
    'rightArm',
    'rightForeArm',
    'rightHand',
    'rightThumb1',
    'rightIndex1',
    'rightIndex2',
    'rightMiddle1',
    'rightMiddle2',
    'rightRing1',
    'rightRing2',
    'rightPinky1',
    'rightPinky2',
  ];

  const applyStandingAuctioneerPose = (options?: {
    spinePitch?: number;
    spineYaw?: number;
    headYaw?: number;
    headPitch?: number;
    chestBreath?: number;
  }) => {
    restoreRestPose(rest);
    const hips = bones.get('hips');
    const restHipsPos = rest.get('hips')?.position;
    if (hips && restHipsPos) {
      hips.position.copy(restHipsPos);
    }
    const breath = options?.chestBreath ?? 0;
    applyLocalOffsetEuler(rest, 'spine', options?.spinePitch ?? 0.03, (options?.spineYaw ?? 0) * 0.5, 0);
    applyLocalOffsetEuler(rest, 'spine1', breath, (options?.spineYaw ?? 0) * 0.5, 0);
    applyLocalOffsetEuler(rest, 'spine2', -breath * 0.5, 0, 0);
    applyLocalOffsetEuler(rest, 'neck', 0.02, (options?.headYaw ?? 0) * 0.35, 0);
    applyLocalOffsetEuler(rest, 'head', options?.headPitch ?? 0.02, (options?.headYaw ?? 0) * 0.65, 0);
  };

  // 9. Talk (standing auctioneer speaking & gesturing behind podium holding gavel)
  if (!clipsByKey.Talk) {
    const times = [0, 0.9, 1.8, 2.7, 3.6];
    const poses: KeyframePose[] = [];
    const headYaws = [0.02, 0.22, -0.18, 0.14, 0.02];
    const headPitches = [0.02, 0.06, 0.01, 0.05, 0.02];
    const leftLift = [0.18, 0.42, 0.24, 0.38, 0.18];
    const gavelPoise = [0.22, 0.38, 0.18, 0.32, 0.22];

    for (let i = 0; i < times.length; i++) {
      applyStandingAuctioneerPose({
        spinePitch: 0.03,
        spineYaw: (headYaws[i] ?? 0) * 0.4,
        headYaw: headYaws[i],
        headPitch: headPitches[i],
        chestBreath: i % 2 === 0 ? 0.02 : 0.0,
      });

      aimBoneWorld(root, bones, 'leftArm', 'leftForeArm', new THREE.Vector3(0.22, -0.78, 0.58));
      aimBoneWorld(
        root,
        bones,
        'leftForeArm',
        'leftHand',
        new THREE.Vector3(-0.18, leftLift[i] ?? 0.22, 0.94),
        -0.8
      );

      aimBoneWorld(root, bones, 'rightArm', 'rightForeArm', new THREE.Vector3(-0.20, -0.72, 0.66));
      aimBoneWorld(
        root,
        bones,
        'rightForeArm',
        'rightHand',
        new THREE.Vector3(0.10, gavelPoise[i] ?? 0.25, 0.93),
        0.25
      );

      // Authoritative grip around gavel handle
      for (const role of ['rightIndex1', 'rightMiddle1', 'rightRing1', 'rightPinky1'] as const) {
        applyLocalOffsetEuler(rest, role, 1.0, 0, 0);
      }
      for (const role of ['rightIndex2', 'rightMiddle2', 'rightRing2', 'rightPinky2'] as const) {
        applyLocalOffsetEuler(rest, role, 0.85, 0, 0);
      }
      applyLocalOffsetEuler(rest, 'rightThumb1', 0.25, 0.15, 0.45);

      poses.push(snapshotPose(bones, STANDING_TRACKED_ROLES));
    }
    clipsByKey.Talk = compileClip('Talk', times, poses, bones, STANDING_TRACKED_ROLES);
  }

  // 10. StrikeHammer (single decisive auctioneer gavel strike hitting wooden block at t=0.42s)
  if (!clipsByKey.StrikeHammer) {
    const times = [0, 0.24, 0.42, 0.74, 1.0];
    const poses: KeyframePose[] = [];
    // Sequence: wind up high -> crisp contact down onto block (0.42s) -> settle poise
    const upperY = [0.22, 0.30, -0.58, -0.54, -0.48];
    const foreY = [0.88, 0.95, -0.24, -0.18, -0.05];
    const spinePitch = [-0.04, -0.06, 0.08, 0.06, 0.03];

    for (let i = 0; i < times.length; i++) {
      applyStandingAuctioneerPose({
        spinePitch: spinePitch[i] ?? 0.03,
        headPitch: (spinePitch[i] ?? 0) * 0.6,
      });

      aimBoneWorld(root, bones, 'leftArm', 'leftForeArm', new THREE.Vector3(0.22, -0.78, 0.58));
      aimBoneWorld(root, bones, 'leftForeArm', 'leftHand', new THREE.Vector3(-0.18, 0.18, 0.96), -0.8);

      const uY = upperY[i] ?? -0.5;
      const fY = foreY[i] ?? -0.2;
      aimBoneWorld(
        root,
        bones,
        'rightArm',
        'rightForeArm',
        new THREE.Vector3(-0.18, uY, Math.sqrt(Math.max(0.05, 1 - 0.18 * 0.18 - uY * uY)))
      );
      aimBoneWorld(
        root,
        bones,
        'rightForeArm',
        'rightHand',
        new THREE.Vector3(0.06, fY, Math.sqrt(Math.max(0.05, 1 - 0.06 * 0.06 - fY * fY))),
        0.15
      );

      for (const role of ['rightIndex1', 'rightMiddle1', 'rightRing1', 'rightPinky1'] as const) {
        applyLocalOffsetEuler(rest, role, 1.08, 0, 0);
      }
      for (const role of ['rightIndex2', 'rightMiddle2', 'rightRing2', 'rightPinky2'] as const) {
        applyLocalOffsetEuler(rest, role, 0.9, 0, 0);
      }
      applyLocalOffsetEuler(rest, 'rightThumb1', 0.25, 0.15, 0.45);

      poses.push(snapshotPose(bones, STANDING_TRACKED_ROLES));
    }
    clipsByKey.StrikeHammer = compileClip('StrikeHammer', times, poses, bones, STANDING_TRACKED_ROLES);
  }

  // Leave root back at clean rest pose so AnimationMixer has full clean authority
  restoreRestPose(rest);
  root.updateMatrixWorld(true);

  return { clipsByKey, missingEmbeddedNames };
}
