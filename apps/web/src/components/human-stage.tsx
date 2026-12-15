import { OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useLoader } from "@react-three/fiber";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import { PCFShadowMap, TextureLoader } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { createHumanRig } from "../lib/human-rig";
import { studioEnvironment } from "../lib/studio";
import type { PortraitId } from "../lib/portraits";
import styles from "../app/page.module.css";

type ModelProps = {
  id: PortraitId;
  speaking: boolean;
  listening: boolean;
  thinking: boolean;
  speed: number;
  mouthShapes: () => Record<string, number> | null;
  onReady: (id: PortraitId) => void;
};

function Human({ id, speaking, listening, thinking, speed, mouthShapes, onReady }: ModelProps) {
  const { scene } = useLoader(GLTFLoader, `/avatars/${id}.glb`, (loader) =>
    loader.setMeshoptDecoder(MeshoptDecoder)
  );
  const [front, profile, wool, iris] = useLoader(TextureLoader, [
    `/avatars/${id}-front.webp`,
    `/avatars/${id}-profile.webp`,
    "/avatars/wool.webp",
    "/avatars/iris.webp"
  ]);
  const rig = useMemo(
    () => createHumanRig(scene, id, { front, profile, wool, iris }),
    [scene, id, front, profile, wool, iris]
  );
  const motion = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)"), []);
  useEffect(() => {
    onReady(id);
    return () => rig.dispose();
  }, [rig, id, onReady]);

  useFrame(({ camera }, delta) => {
    const { x, y, z } = camera.position;
    rig.update(
      delta,
      speaking,
      speaking ? mouthShapes() : null,
      Math.atan2(x, z),
      Math.atan2(y, Math.hypot(x, z)),
      listening,
      motion.matches,
      speed,
      thinking
    );
  });
  return <primitive object={rig.root} dispose={null} />;
}

type StageProps = Omit<ModelProps, "onReady">;

export default function HumanStage(props: StageProps) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const [loaded, setLoaded] = useState<PortraitId>();
  const environment = useMemo(studioEnvironment, []);
  useEffect(() => () => environment.dispose(), [environment]);
  const ready = loaded === props.id;
  // The canvas mounts asynchronously, after the parent effect can run.
  const attachControls = useCallback((orbit: ComponentRef<typeof OrbitControls> | null) => {
    controls.current = orbit;
    orbit?.saveState();
  }, []);
  function resetView() {
    const orbit = controls.current;
    if (!orbit) return;
    // Flush any remaining drag momentum before restoring the saved camera.
    orbit.enableDamping = false;
    orbit.update();
    orbit.reset();
    orbit.enableDamping = true;
  }
  return (
    <div
      className={styles.studio}
      data-ready={ready}
      onDoubleClick={resetView}
      title="Drag to rotate, scroll or pinch to zoom, double-click to reset"
    >
      <Canvas
        flat
        dpr={[1.25, 1.75]}
        shadows={{ type: PCFShadowMap }}
        camera={{ position: [-0.105, 0.012, 0.79], fov: 29, near: 0.02, far: 6 }}
      >
        <primitive object={environment} attach="environment" />
        <directionalLight
          color="#fff7ee"
          position={[-4, 2.7, 3.55]}
          intensity={1.82}
          castShadow
          shadow-bias={-0.0002}
          shadow-normalBias={0.001}
          shadow-radius={4}
          shadow-intensity={0.7}
        >
          <orthographicCamera attach="shadow-camera" args={[-0.36, 0.36, 0.36, -0.36, 3, 8]} />
        </directionalLight>
        <directionalLight color="#ffe2c0" position={[2, 2, -2]} intensity={1.55} />
        <directionalLight color="#e1eaff" position={[3, 0, 4]} intensity={0.25} />
        <Suspense fallback={null}>
          <Human key={props.id} {...props} onReady={setLoaded} />
        </Suspense>
        <OrbitControls
          ref={attachControls}
          enablePan={false}
          target={[0, -0.041, 0]}
          minDistance={0.6}
          maxDistance={1.4}
          minPolarAngle={1.12}
          maxPolarAngle={1.82}
          minAzimuthAngle={-1.42}
          maxAzimuthAngle={1.42}
        />
      </Canvas>
    </div>
  );
}
