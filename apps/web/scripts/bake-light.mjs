// Offline diffuse light transport for the four local VALID meshes. Run from
// the repository root with node apps/web/scripts/bake-light.mjs [mira ...].
import { bakeAttribute } from "./bake-attribute.mjs";
import sharp from "sharp";
import { BufferGeometry, Color, DoubleSide, MeshStandardMaterial, Ray, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { MeshBVH } from "three-mesh-bvh";

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: "no-images", loadMaterial: async () => new MeshStandardMaterial() }));
const windowLight = new Vector3(-0.82, 0.54, 0.72).normalize();
const rim = new Vector3(0.7, 0.5, -0.65).normalize();

async function bake(bytes, atlas) {
  const { scene } = await loader.parseAsync(new Uint8Array(bytes).buffer, "");
  scene.updateMatrixWorld(true);
  const mesh = scene.getObjectByName("H_DDS_HighRes");
  const { position, normal, uv } = mesh.geometry.attributes;
  const {
    data,
    info: { width, height }
  } = await sharp(atlas).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const normals = [],
    points = [],
    colors = [];
  for (let i = 0; i < position.count; i++) {
    const p = new Vector3().fromBufferAttribute(position, i);
    const n = new Vector3().fromBufferAttribute(normal, i).add(p);
    mesh.localToWorld(mesh.applyBoneTransform(i, p));
    mesh.localToWorld(mesh.applyBoneTransform(i, n));
    points.push(p);
    normals.push(n.sub(p).normalize());
    const index = 3 * (Math.floor(uv.getY(i) * height) * width + Math.floor(uv.getX(i) * width));
    colors.push(new Color(data[index] / 255, data[index + 1] / 255, data[index + 2] / 255).convertSRGBToLinear());
  }

  const geo = new BufferGeometry().setFromPoints(points);
  geo.setIndex(mesh.geometry.index.clone());
  const tree = new MeshBVH(geo);
  const samples = 192;
  const ray = new Ray(),
    tangent = new Vector3(),
    bitangent = new Vector3();
  const links = new Int32Array(samples * points.length).fill(-1);
  const direct = [],
    visibility = [];
  // Cosine-weighted hemisphere. Store a sparse form factor matrix so later
  // bounces use exactly the same surface visibility as the first pass.
  for (const [i, p] of points.entries()) {
    const n = normals[i];
    tangent.set(0, 1, 0);
    if (Math.abs(n.y) > 0.98) tangent.set(1, 0, 0);
    tangent.cross(n).normalize();
    bitangent.crossVectors(n, tangent);
    ray.origin.copy(p).addScaledVector(n, 0.00038);
    let visible = 0,
      key = 0,
      edge = 0;
    for (let s = 0; s < samples; s++) {
      const radius = Math.sqrt((s + 0.5) / samples);
      const angle = 2.39996323 * s;
      const d = ray.direction
        .copy(n)
        .multiplyScalar(Math.sqrt(1 - radius * radius))
        .addScaledVector(tangent, Math.cos(angle) * radius)
        .addScaledVector(bitangent, Math.sin(angle) * radius);
      const hit = tree.raycastFirst(ray, DoubleSide, 0.0001, 1.8);
      if (hit) {
        links[i * samples + s] = hit.faceIndex * 3;
      } else {
        visible++;
        key += Math.pow(Math.max(0, d.dot(windowLight)), 10);
        edge += Math.pow(Math.max(0, d.dot(rim)), 14);
      }
    }
    visibility.push(visible / samples);
    direct.push(
      new Color(0.31, 0.3, 0.29)
        .multiplyScalar(visible / samples)
        .add(new Color(5.5, 5.25, 4.95).multiplyScalar(key / samples))
        .add(new Color(5, 3.8, 2.9).multiplyScalar(edge / samples))
    );
  }
  let light = direct;
  const indices = geo.index.array;
  for (let pass = 0; pass < 3; pass++) {
    const reflected = light.map((v, i) => v.clone().multiply(colors[i]));
    light = points.map((_, i) => {
      const sum = new Color(0, 0, 0);
      for (let j = i * samples; j < (i + 1) * samples; j++) {
        const face = links[j];
        if (face >= 0)
          sum
            .add(reflected[indices[face]])
            .add(reflected[indices[face + 1]])
            .add(reflected[indices[face + 2]]);
      }
      return sum.multiplyScalar(1 / (3 * samples)).add(direct[i]);
    });
  }
  // RGB stores colored interreflection only. A stores sky visibility.
  // Leave the primary light dynamic so expressions move through it.
  const result = Buffer.alloc(4 * points.length);
  light.forEach((v, i) => {
    const bounced = v.sub(direct[i]);
    [bounced.r * 2, bounced.g * 2, bounced.b * 2, visibility[i]].forEach((value, k) => {
      result[4 * i + k] = Math.round(255 * Math.min(1, Math.max(0, value)));
    });
  });
  return result;
}

for (const id of process.argv.length > 2 ? process.argv.slice(2) : ["mira", "elias", "jade", "kai"]) {
  await bakeAttribute(
    new URL("../public/avatars/" + id + ".glb", import.meta.url),
    "_BOUNCE",
    5121,
    (bytes, gltf, bin) => {
      const atlas = gltf.bufferViews[gltf.images.find((im) => im.name.includes("color")).bufferView];
      return bake(bytes, bin.subarray(atlas.byteOffset, atlas.byteOffset + atlas.byteLength));
    }
  );
}
