import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Grid, OrbitControls, useGLTF } from "@react-three/drei";
import { VRM, VRMLoaderPlugin, type VRMPose } from "@pixiv/three-vrm";
import { AnimationMixer, Euler, Quaternion } from "three";
import type { Group } from "three";
import { loadGestureClip } from "../lib/gestures";
import WebGLStage from "./webgl-stage";
import { ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { VISEME_SHAPES } from "../lib/tts";

export default function VrmStage({
  avatarUrl,
  isSpeaking,
  mouthShapes,
  gestureUrl,
  setError,
  fallback
}: {
  avatarUrl: string;
  isSpeaking: boolean;
  mouthShapes: () => Record<string, number> | null;
  gestureUrl: string;
  setError: (message: string) => void;
  fallback: ReactNode;
}) {
  return (
    <WebGLStage resetKey={avatarUrl} fallback={fallback}>
      <Canvas camera={{ position: [0, 0.72, 3.2], fov: 40 }}>
        <color attach="background" args={["#111315"]} />
        <CameraRig />
        <ambientLight intensity={1.2} />
        <directionalLight position={[2, 4, 3]} intensity={2.1} />

        <Suspense fallback={null}>
          <VrmAvatar
            url={avatarUrl}
            speaking={isSpeaking}
            mouthShapes={mouthShapes}
            gestureUrl={gestureUrl}
            onGestureError={setError}
          />
        </Suspense>

        <Grid
          position={[0, -0.95, 0]}
          args={[8, 8]}
          cellColor="#3a454c"
          sectionColor="#78d6b6"
          fadeDistance={7}
          fadeStrength={1}
        />

        <OrbitControls enablePan={false} minDistance={1.8} maxDistance={5} target={[0, 0.25, 0]} />
      </Canvas>
    </WebGLStage>
  );
}

const idlePoseQuaternions = {
  hips: new Quaternion(),
  spine: new Quaternion(),
  chest: new Quaternion(),
  neck: new Quaternion(),
  head: new Quaternion(),
  leftShoulder: new Quaternion(),
  rightShoulder: new Quaternion(),
  leftUpperArm: new Quaternion(),
  rightUpperArm: new Quaternion(),
  leftLowerArm: new Quaternion(),
  rightLowerArm: new Quaternion(),
  leftHand: new Quaternion(),
  rightHand: new Quaternion()
};

function CameraRig() {
  const camera = useThree((state) => state.camera);

  useEffect(() => {
    camera.lookAt(0, 0.25, 0);
  }, [camera]);

  return null;
}

function VrmAvatar({
  url,
  speaking,
  mouthShapes,
  gestureUrl,
  onGestureError
}: {
  url: string;
  speaking: boolean;
  mouthShapes: () => Record<string, number> | null;
  gestureUrl: string;
  onGestureError: (message: string) => void;
}) {
  const group = useRef<Group>(null);
  const camera = useThree((state) => state.camera);
  const face = useRef<FaceState>({ shapes: { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 }, blink: 0, nextBlink: 2 });
  const [mixer, setMixer] = useState<AnimationMixer | null>(null);
  const gltf = useGLTF(url, undefined, undefined, (loader) => {
    loader.register((parser) => new VRMLoaderPlugin(parser as never) as never);
  });
  const vrm = gltf.userData.vrm as VRM | undefined;

  useEffect(() => {
    if (vrm?.lookAt) {
      vrm.lookAt.target = camera;
    }
  }, [vrm, camera]);

  useEffect(() => {
    if (!vrm || !gestureUrl.trim()) {
      setMixer(null);
      return;
    }

    let cancelled = false;
    loadGestureClip(gestureUrl, vrm)
      .then((clip) => {
        if (cancelled) {
          return;
        }
        if (!clip) {
          onGestureError("That .vrma file contains no animation.");
          return;
        }
        const nextMixer = new AnimationMixer(vrm.scene);
        nextMixer.clipAction(clip).play();
        setMixer(nextMixer);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          onGestureError(err instanceof Error ? err.message : "Could not load the gesture clip.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [vrm, gestureUrl, onGestureError]);

  useFrame((state, delta) => {
    if (group.current) {
      group.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.4) * 0.08;
    }
    if (!vrm) {
      return;
    }

    // A loaded clip owns the humanoid rig; the procedural pose would fight it.
    if (mixer) {
      mixer.update(delta);
    } else {
      applyIdlePose(vrm, state.clock.elapsedTime, speaking);
    }
    vrm.update(delta);

    const expression = vrm.expressionManager;
    if (!expression) {
      return;
    }

    const target = mouthShapes() ?? (speaking ? talkingFallback(state.clock.elapsedTime) : CLOSED_MOUTH);
    for (const shape of VISEME_SHAPES) {
      // Damp toward the target so phoneme changes read as motion, not as flicker.
      const current = face.current.shapes[shape] ?? 0;
      const next = current + ((target[shape] ?? 0) - current) * Math.min(1, delta * 22);
      face.current.shapes[shape] = next;
      expression.setValue(shape, next);
    }

    expression.setValue("blink", advanceBlink(face.current, delta));
  });

  if (!vrm) {
    return null;
  }

  return <primitive ref={group} object={vrm.scene} position={[0, -0.95, 0]} />;
}

type FaceState = {
  shapes: Record<string, number>;
  blink: number;
  nextBlink: number;
};

const CLOSED_MOUTH: Record<string, number> = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };
const BLINK_DURATION = 0.13;

function talkingFallback(elapsed: number): Record<string, number> {
  return { ...CLOSED_MOUTH, aa: 0.65 + Math.sin(elapsed * 16) * 0.25 };
}

/** Advance the blink clock, returning the eyelid weight for this frame. */
function advanceBlink(face: FaceState, delta: number): number {
  face.nextBlink -= delta;
  if (face.nextBlink <= 0) {
    face.blink = BLINK_DURATION;
    face.nextBlink = 2 + Math.random() * 4;
  }

  if (face.blink <= 0) {
    return 0;
  }

  face.blink = Math.max(0, face.blink - delta);
  // Triangular envelope: lids close and reopen across the blink window.
  const progress = 1 - face.blink / BLINK_DURATION;
  return 1 - Math.abs(progress * 2 - 1);
}

function applyIdlePose(vrm: VRM, elapsed: number, speaking: boolean) {
  const breath = Math.sin(elapsed * 1.8) * 0.035;
  const listen = Math.sin(elapsed * 0.7) * 0.025;

  // Beat gestures: overlapping slow waves so the arms never repeat on an obvious loop,
  // with the two sides offset so they do not move as a mirrored pair.
  const emphasis = speaking ? 1 : 0.12;
  const beat = Math.sin(elapsed * 4.2) * 0.6 + Math.sin(elapsed * 2.3 + 1.1) * 0.4;
  const leftBeat = beat * emphasis * 0.14;
  const rightBeat = (Math.sin(elapsed * 3.7 + 2.4) * 0.6 + Math.sin(elapsed * 2.1) * 0.4) * emphasis * 0.14;
  const nod = speaking ? Math.sin(elapsed * 3.1) * 0.05 : 0;
  const sway = Math.sin(elapsed * 0.9) * 0.02 * (speaking ? 1.6 : 1);

  idlePoseQuaternions.hips.setFromEuler(new Euler(0, listen * 0.25, sway * 0.5));
  idlePoseQuaternions.spine.setFromEuler(new Euler(breath * 0.35, sway, 0));
  idlePoseQuaternions.chest.setFromEuler(new Euler(breath, listen * 0.2 + sway * 0.5, 0));
  idlePoseQuaternions.neck.setFromEuler(new Euler(-0.02 + breath * 0.2 + nod * 0.5, listen * 0.45, 0));
  idlePoseQuaternions.head.setFromEuler(
    new Euler(0.035 + breath * 0.18 + nod, listen + sway * 0.6, Math.sin(elapsed * 0.55) * 0.018)
  );

  idlePoseQuaternions.leftShoulder.setFromEuler(new Euler(0, 0, -0.08 - leftBeat * 0.3));
  idlePoseQuaternions.rightShoulder.setFromEuler(new Euler(0, 0, 0.08 + rightBeat * 0.3));
  idlePoseQuaternions.leftUpperArm.setFromEuler(new Euler(0.06 + leftBeat * 0.5, 0.05, -1.05 + leftBeat));
  idlePoseQuaternions.rightUpperArm.setFromEuler(new Euler(0.06 + rightBeat * 0.5, -0.05, 1.05 - rightBeat));
  idlePoseQuaternions.leftLowerArm.setFromEuler(new Euler(0.04, 0.08 + leftBeat * 1.6, -0.32 - leftBeat * 0.8));
  idlePoseQuaternions.rightLowerArm.setFromEuler(new Euler(0.04, -0.08 - rightBeat * 1.6, 0.32 + rightBeat * 0.8));
  idlePoseQuaternions.leftHand.setFromEuler(new Euler(0.04 + leftBeat, 0.02, -0.08));
  idlePoseQuaternions.rightHand.setFromEuler(new Euler(0.04 + rightBeat, -0.02, 0.08));

  const pose: VRMPose = {
    hips: { rotation: idlePoseQuaternions.hips.toArray() },
    spine: { rotation: idlePoseQuaternions.spine.toArray() },
    chest: { rotation: idlePoseQuaternions.chest.toArray() },
    neck: { rotation: idlePoseQuaternions.neck.toArray() },
    head: { rotation: idlePoseQuaternions.head.toArray() },
    leftShoulder: { rotation: idlePoseQuaternions.leftShoulder.toArray() },
    rightShoulder: { rotation: idlePoseQuaternions.rightShoulder.toArray() },
    leftUpperArm: { rotation: idlePoseQuaternions.leftUpperArm.toArray() },
    rightUpperArm: { rotation: idlePoseQuaternions.rightUpperArm.toArray() },
    leftLowerArm: { rotation: idlePoseQuaternions.leftLowerArm.toArray() },
    rightLowerArm: { rotation: idlePoseQuaternions.rightLowerArm.toArray() },
    leftHand: { rotation: idlePoseQuaternions.leftHand.toArray() },
    rightHand: { rotation: idlePoseQuaternions.rightHand.toArray() }
  };

  vrm.humanoid?.setNormalizedPose(pose);
}
