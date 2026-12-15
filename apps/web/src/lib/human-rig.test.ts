// @vitest-environment node
import { readFileSync } from "node:fs";
import {
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Vector3,
  Texture,
  InstancedBufferGeometry,
  ShaderMaterial
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { expect, it } from "vitest";
import { createHumanRig } from "./human-rig";
import { PORTRAITS } from "./portraits";

function weights(root: Object3D, suffix: string) {
  const values: number[] = [];
  root.traverse((node) => {
    if (!(node instanceof Mesh) || !node.morphTargetDictionary) return;
    for (const [name, index] of Object.entries(node.morphTargetDictionary)) {
      if (name.endsWith(suffix)) values.push(node.morphTargetInfluences![index]);
    }
  });
  return values;
}

it.each(PORTRAITS)("poses $name and drives the face and jaw together", async ({ id }) => {
  // Parse the shipped geometry, skeleton and morphs. Only image decoding needs a browser.
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({
    name: "test-material",
    loadMaterial: async () => new MeshStandardMaterial({ map: new Texture() })
  }));
  const bytes = readFileSync(`public/avatars/${id}.glb`);
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
  const rig = createHumanRig(scene, id, {
    front: new Texture(),
    profile: new Texture(),
    iris: new Texture(),
    wool: new Texture()
  });
  const surface = rig.root.getObjectByName("H_DDS_HighRes") as Mesh;
  const positions = surface.geometry.getAttribute("position");
  const bounds = surface.geometry.boundingBox!;
  expect(bounds.max.y - bounds.min.y).toBeGreaterThan(1.7);
  expect(bounds.max.z - bounds.min.z).toBeGreaterThan(0.25);
  for (const name of ["_surface", "_profile"]) {
    const map = surface.geometry.getAttribute(name);
    expect(map.count).toBe(positions.count);
    expect(map.itemSize).toBe(4);
    expect(map.normalized).toBe(true);
    let covered = 0;
    for (let i = 0; i < map.count; i++) {
      if (map.getZ(i) < 0.9) continue;
      if (map.getX(i) > 0 && map.getX(i) < 1 && map.getY(i) > 0 && map.getY(i) < 1) covered++;
    }
    expect(covered).toBeGreaterThan(name === "_surface" ? 500 : 50);
  }
  if (id !== "elias")
    expect(rig.root.getObjectByName(id === "kai" ? "Glasses" : "Hoops")?.parent?.name).toBe("Head");
  const light = surface.geometry.getAttribute("_bounce");
  expect(light.count).toBe(surface.geometry.getAttribute("position").count);
  expect(light.itemSize).toBe(4);
  expect(light.normalized).toBe(true);
  expect(light.array.some((value, i) => i % 4 === 0 && value > 10)).toBe(true);
  const hair = rig.root.getObjectByName("Hair") as Mesh<InstancedBufferGeometry, ShaderMaterial>;
  const locks = hair.getObjectByName("Locks") as Mesh;
  expect(locks.geometry.getAttribute("position").array.every(Number.isFinite)).toBe(true);
  expect(locks.geometry.index!.count).toBeGreaterThan(10000);
  expect(hair.parent?.name).toBe("Head");
  expect(hair.geometry.instanceCount).toBeGreaterThan(3000);
  expect(hair.material.defines[id.toUpperCase()]).toBe(1);
  expect(scene.getObjectByName("Hair")).toBeUndefined();
  const position = (name: string) => rig.root.getObjectByName(name)!.getWorldPosition(new Vector3());
  expect(position("LeftEye").y).toBeCloseTo(0);
  expect(position("RightHand").y).toBeLessThan(position("RightArm").y - 0.3);
  const shapes = { aa: "AE_AA", ih: "TD_I", ou: "UW_U", ee: "Ax_E", oh: "AO_a" };
  for (const [key, target] of Object.entries(shapes)) {
    rig.update(0.08, true, { [key]: 1 }, 0.4, 0, false, false);
    const [face, jaw] = weights(rig.root, target + "_h");
    expect(face).toBeGreaterThan(0.5);
    expect(jaw).toBeCloseTo(face);
    expect(weights(scene, target + "_h")).toEqual([0, 0]);
  }
  for (let i = 0; i < 50; i++) rig.update(0.05, false, null, 0, 0, false, false);
  expect(hair.material.uniforms.blink.value).toBeGreaterThan(0.95);
  expect(weights(rig.root, "eyeClose_h")).toHaveLength(2);
  expect(weights(rig.root, "eyeClose_h").every((value) => value > 0.95)).toBe(true);
  expect(weights(rig.root, "AO_a_h")[0]).toBeCloseTo(0);
  rig.update(0.08, true, { aa: 1 }, 0, 0, false, true);
  expect(weights(rig.root, "AE_AA_h")[0]).toBeCloseTo(0);
  for (const [key, target] of Object.entries({ fv: "FV", s: "S", sh: "SH_CH", kg: "KG", round: "UH_OO" })) {
    rig.update(0.08, true, { [key]: 1 }, 0, 0, false, false);
    const [face, jaw] = weights(rig.root, target + "_h");
    expect(face).toBeGreaterThan(0.65);
    expect(jaw).toBeCloseTo(face);
  }
  rig.update(0.08, true, { seal: 1 }, 0, 0, false, false);
  for (const part of ["MPB_Up", "MPB_Down", "MPB"]) expect(weights(rig.root, part + "_h")[0]).toBeGreaterThan(0.6);
  rig.update(0.08, false, null, 0, 0, true, false);
  expect(weights(rig.root, "LeyeOpen_h")[0]).toBeGreaterThan(0.01);
  rig.update(0.08, false, null, 0, 0, false, false, 1, true);
  expect(weights(rig.root, "LbrowDown_h")[0]).toBeGreaterThan(0.015);
  rig.dispose();
});
