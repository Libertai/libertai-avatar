import { accessories } from "./accessories";
import {
  Box3,
  Texture,
  Euler,
  MathUtils,
  Mesh,
  MeshStandardMaterial,
  SkinnedMesh,
  Object3D,
  Quaternion,
  Vector3
} from "three";
import type { PortraitId } from "./portraits";
import { createHair } from "./hair";
import { shadeEye, shadeSkin, shadeMouth } from "./studio";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";

const speechTargets = {
  aa: "AE_AA",
  ih: "TD_I",
  ou: "UW_U",
  ee: "Ax_E",
  oh: "AO_a",
  round: "UH_OO",
  fv: "FV",
  s: "S",
  sh: "SH_CH",
  kg: "KG"
};
const rhythm = ["aa", "ee", "", "oh", "ih", "aa", "", "ou", "ee", ""];

// VALID's bones have different rest axes. Express offsets in the model's rest
// frame and convert once per bone instead of assuming a particular bone roll.
function joint(root: Object3D, name: string) {
  const bone = root.getObjectByName(name)!;
  const rest = bone.quaternion.clone();
  const axes = bone.parent!.getWorldQuaternion(new Quaternion());
  const inverse = axes.clone().invert();
  const offset = new Quaternion();
  const euler = new Euler();
  return (pitch: number, yaw: number, roll: number) => {
    offset.setFromEuler(euler.set(pitch, yaw, roll));
    bone.quaternion.copy(inverse).multiply(offset).multiply(axes).multiply(rest);
  };
}

export function createHumanRig(
  source: Object3D,
  id: PortraitId,
  maps: { front: Texture; profile: Texture; wool: Texture; iris: Texture }
) {
  const root = clone(source);
  root.updateMatrixWorld(true);
  const eye = root.getObjectByName("LeftEye")!.getWorldPosition(new Vector3());
  root.position.set(0, -eye.y, -eye.z);
  const chest = joint(root, "Spine2");
  const head = joint(root, "Head");
  const neck = joint(root, "Neck");
  const leftEye = joint(root, "LeftEye");
  const rightEye = joint(root, "RightEye");
  joint(root, "LeftShoulder")(0, 0, -0.23);
  joint(root, "RightShoulder")(0, 0, 0.23);
  joint(root, "LeftArm")(0, -0.07, -1.23);
  joint(root, "RightArm")(0, 0.07, 1.23);

  const skinTextures: ReturnType<typeof shadeSkin>[] = [];
  const materials: MeshStandardMaterial[] = [];
  const controls = new Map<string, ((weight: number, blend: number) => void)[]>();
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.frustumCulled = false;
    node.castShadow = node.receiveShadow = true;
    const material = node.material.clone() as MeshStandardMaterial;
    materials.push(material);
    const eye = node.name.endsWith("_eye");
    material.roughness = eye ? 0.29 : 0.67;
    material.normalScale.setScalar(0.65);
    if (eye) shadeEye(material, maps.iris, id);
    if (node.geometry.hasAttribute("_bounce"))
      skinTextures.push(shadeSkin(material, maps.front, maps.profile, maps.wool, id));
    if (node.name.includes("Teeth"))
      shadeMouth(material, new Box3().setFromBufferAttribute(node.geometry.attributes.position));
    node.material = material;
    const weights = node.morphTargetInfluences;
    if (!weights || !node.morphTargetDictionary) return;
    for (const [key, index] of Object.entries(node.morphTargetDictionary)) {
      // Teeth and lower jaw have their own corresponding set of speech targets.
      const name = key.replace(/^(h_expressions\.|(h_teeth\.)?t_)/, "").replace(/_h$/, "");
      if (!controls.has(name)) controls.set(name, []);
      controls.get(name)!.push((weight, blend) => {
        weights[index] += (weight - weights[index]) * blend;
      });
    }
  });
  root.updateMatrixWorld(true);
  const body = root.getObjectByName("H_DDS_HighRes") as SkinnedMesh;
  const atlas = (body.material as MeshStandardMaterial).map;
  const hair = atlas ? createHair(body, root.getObjectByName("Head")!, atlas, id) : null;
  const disposeAccessories = accessories(root.getObjectByName("Head")!, id);
  const drive = (name: string, value: number, blend = 1) => {
    controls.get(name)?.forEach((set) => set(value, blend));
  };
  let nextBlink = 2.8;
  let clock = 0;
  let energy = 0,
    cheek = 0,
    curiosity = 0,
    emphasis = 0,
    attention = 0,
    thought = 0,
    follow = 0;
  let glanceAt = 1.3,
    glanceX = 0,
    glanceY = 0,
    focusX = 0,
    focusY = 0;
  const asymmetry = id === "mira" || id === "kai" ? 1 : -1;
  return {
    root,
    update(
      delta: number,
      speaking: boolean,
      shapes: Record<string, number> | null,
      yaw: number,
      pitch: number,
      listening: boolean,
      still: boolean,
      speed = 1,
      thinking = false
    ) {
      const dt = Math.min(delta, 0.08);
      if (!still) clock += dt;
      const t = still ? 0 : clock;
      const talk = speaking && !still;
      const stress = talk ? (shapes?.emphasis ?? 0) : 0;
      const seal = talk ? (shapes?.seal ?? 0) : 0;
      const open = talk ? Math.min(1, (shapes?.aa ?? 0) + (shapes?.oh ?? 0) + (shapes?.ee ?? 0) * 0.6) : 0;
      energy = still ? 0 : MathUtils.damp(energy, talk ? 1 : 0, 6, dt);
      emphasis = still ? 0 : MathUtils.damp(emphasis, stress + 0.22 * open, stress > emphasis ? 16 : 6, dt);
      curiosity = still
        ? 0
        : MathUtils.damp(curiosity, talk ? (shapes?.question ?? 0) : 0, shapes?.question ? 12 : 3.4, dt);
      attention = still ? 0 : MathUtils.damp(attention, listening ? 1 : 0, 5, dt);
      thought = still ? 0 : MathUtils.damp(thought, thinking && !talk ? 1 : 0, 4, dt);
      // A cheek lift trails the vowel and lingers through short consonants.
      cheek = still ? 0 : MathUtils.damp(cheek, open * (0.4 + 0.6 * stress), open > cheek ? 10 : 4, dt);
      follow = MathUtils.damp(follow, MathUtils.clamp(yaw * 0.43, -0.35, 0.35), 3.7, dt);
      const breath = Math.sin(t * 1.62);
      const turn = 0.032 * Math.sin(t * 0.87) + 0.015 * Math.sin(t * 1.77) + follow + thought * 0.07 * asymmetry;
      const nod =
        energy * (Math.sin(t * 3.1) + Math.sin(t * 1.7)) * 0.014 +
        emphasis * 0.031 +
        attention * 0.034 -
        thought * 0.035 -
        curiosity * 0.07;
      const tilt =
        0.019 * Math.sin(t * 1.12) +
        asymmetry * (attention * 0.062 + curiosity * 0.069 - thought * 0.035 + emphasis * 0.019);
      chest(breath * 0.006, -0.07 + turn * 0.12, Math.sin(t * 0.6) * 0.009);
      neck(nod * 0.3, 0.025 + turn * 0.3, tilt * 0.3);
      head(nod * 0.7, 0.045 + turn * 0.58, tilt * 0.7);

      // Brief gaze shifts with held fixations, followed by a return to the camera.
      if (t >= glanceAt) {
        const away = focusX === 0;
        focusX = away ? (Math.random() < 0.5 ? -1 : 1) * (0.033 + Math.random() * 0.055) : 0;
        focusY = away ? (Math.random() - 0.45) * 0.076 : 0;
        glanceAt = t + (away ? 0.16 + Math.random() * 0.28 : 1.55 + Math.random() * 2.7);
      }
      glanceX = still ? 0 : MathUtils.damp(glanceX, focusX, 35, dt);
      glanceY = still ? 0 : MathUtils.damp(glanceY, focusY, 35, dt);
      const x = MathUtils.clamp(yaw - turn, -0.3, 0.3) + glanceX + thought * 0.11 * asymmetry;
      const y = MathUtils.clamp(-pitch - nod, -0.14, 0.14) + glanceY - thought * 0.045;
      leftEye(y + 0.032, x - 0.045, 0);
      rightEye(y + 0.032, x + 0.045, 0);
      if (t > nextBlink + 0.22) nextBlink = t + 2.25 + Math.random() * 3.8;
      const since = t - nextBlink;
      const blink = MathUtils.smoothstep(since, 0, 0.082) * (1 - MathUtils.smoothstep(since, 0.097, 0.22));
      hair?.update(blink, tilt);
      for (const skin of skinTextures)
        skin.expression.value = 0.14 + emphasis * 0.65 + curiosity * 0.25 + attention * 0.32 + thought * 0.18;
      const blend = still ? 1 : 1 - Math.exp(-dt * (seal > 0.25 ? 85 : 33));
      const syllable = rhythm[Math.floor(t * speed * 9) % rhythm.length];
      for (const [shape, target] of Object.entries(speechTargets)) {
        const amount = shapes ? (shapes[shape] ?? 0) : syllable === shape ? 0.68 : 0;
        drive(target, talk ? amount * (shape === "aa" ? 0.56 : shape === "oh" ? 0.63 : 0.81) : 0, blend);
      }
      for (const target of ["MPB_Up", "MPB_Down", "MPB"]) drive(target, seal * 0.72, blend);
      for (const side of ["L", "R"]) {
        const bias = (side === "L" ? 1 : -1) * asymmetry;
        const smile =
          0.61 +
          0.085 * Math.sin(t * 1.24) +
          0.075 * Math.sin(t * 2.67) +
          0.045 * bias +
          0.14 * attention +
          0.14 * curiosity -
          0.26 * thought;
        drive(side + "eyeClose", blink);
        drive(side + "eyeOpen", (0.09 + 0.045 * emphasis + 0.06 * attention) * (1 - blink));
        drive(side + "smileClose", Math.min(1, smile) * (1 - energy * 0.75) * (1 - seal));
        drive(side + "smileOpen", energy * (open * 0.085 + cheek * (0.17 + bias * 0.05)) * (1 - seal));
        drive(side + "squint", (0.018 + 0.06 * smile + cheek * 0.11 + 0.07 * thought) * (1 - blink));
        drive(side + "lowLid", (0.012 + cheek * 0.08 + Math.max(0, y) * 0.42) * (1 - blink));
        drive(
          side + "browUp",
          0.085 + 0.08 * attention + 0.22 * emphasis + 0.18 * curiosity + thought * (0.095 + 0.085 * bias)
        );
        drive(
          side + side + "browUp",
          0.06 + 0.19 * attention + 0.21 * curiosity + emphasis * (0.15 - 0.08 * bias) + 0.02 * Math.sin(t * 1.8)
        );
        drive(side + "browDown", thought * (0.18 - 0.08 * bias));
        drive(side + "nostril", 0.03 * (1 + breath) + 0.05 * emphasis);
      }
    },
    dispose() {
      disposeAccessories?.();
      hair?.dispose();
      skinTextures.forEach((texture) => texture.dispose());
      materials.forEach((material) => material.dispose());
      root.traverse((node) => {
        if (node instanceof SkinnedMesh) node.skeleton.dispose();
      });
    }
  };
}
