// Run from the repository root with BLENDER=/path/to/blender node apps/web/scripts/fit-head.mjs mira
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { BufferGeometry, Float32BufferAttribute, Matrix3, MeshStandardMaterial, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { bakeAttribute, writeGlb } from "./bake-attribute.mjs";

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
loader.register(() => ({ name: "no-images", loadMaterial: async () => new MeshStandardMaterial() }));
const dir = fileURLToPath(new URL("../public/avatars/", import.meta.url));
const fit = fileURLToPath(new URL("fit-head.py", import.meta.url));
const directory = mkdtempSync(join(tmpdir(), "avatar-fit-"));
const source = join(directory, "basis.json");
const result = join(directory, "fit.bin");
async function update(id) {
  if (!["mira", "elias", "jade", "kai"].includes(id)) throw Error("Unknown avatar");
  const file = join(dir, id + ".glb");
  const bytes = readFileSync(file);
  const end = 20 + bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.toString("utf8", 20, end));
  const bin = bytes.subarray(end + 8);
  const atlas = gltf.bufferViews[gltf.images.find((im) => im.name.includes("color")).bufferView];
  writeFileSync(
    join(directory, "atlas.webp"),
    bin.subarray(atlas.byteOffset, atlas.byteOffset + atlas.byteLength)
  );
  const primitive = gltf.meshes.find((m) => m.name === "H_DDS_HighRes").primitives[0];
  const { attributes } = primitive;
  // Preserve the original accessor so a re-fit always begins at the same basis.
  const fitted = attributes.POSITION;
  const fittedNormal = attributes.NORMAL;
  primitive.extras ??= {};
  primitive.extras.restPosition ??= fitted;
  primitive.extras.restNormal ??= fittedNormal;
  attributes.NORMAL = primitive.extras.restNormal;
  attributes.POSITION = primitive.extras.restPosition;
  const original = writeGlb(bytes, gltf, bin);
  const { scene } = await loader.parseAsync(new Uint8Array(original).buffer, "");
  scene.updateMatrixWorld(true);
  const eye = scene.getObjectByName("LeftEye").getWorldPosition(new Vector3());
  eye.x = 0;
  const body = scene.getObjectByName("H_DDS_HighRes");
  const { position, uv } = body.geometry.attributes;
  const points = () =>
    Array.from({ length: position.count }, (_, i) =>
      body.localToWorld(body.getVertexPosition(i, new Vector3())).sub(eye).multiplyScalar(1000).toArray()
    );
  const rest = points();
  const keys = {};
  for (const [name, index] of Object.entries(body.morphTargetDictionary)) {
    body.morphTargetInfluences[index] = 1;
    keys[name.replace("h_expressions.", "").replace(/_h$/, "")] = points();
    body.morphTargetInfluences[index] = 0;
  }
  const parts = {};
  if (process.env.AVATAR_SCENE)
    scene.traverse((node) => {
      if (!node.isMesh || node === body) return;
      const { uv } = node.geometry.attributes;
      const vertices = () =>
        Array.from({ length: uv.count }, (_, i) =>
          node.localToWorld(node.getVertexPosition(i, new Vector3())).sub(eye).multiplyScalar(1000).toArray()
        );
      const poses = {};
      for (const [name, index] of Object.entries(node.morphTargetDictionary ?? {})) {
        node.morphTargetInfluences[index] = 1;
        poses[name.replace(/^(h_teeth\.)?t_/, "").replace(/_h$/, "")] = vertices();
        node.morphTargetInfluences[index] = 0;
      }
      parts[node.name] = {
        rest: vertices(),
        faces: Array.from(node.geometry.index.array),
        uv: Array.from({ length: uv.count }, (_, i) => [uv.getX(i), uv.getY(i)]),
        poses
      };
    });
  writeFileSync(
    source,
    JSON.stringify({
      rest,
      keys,
      parts,
      faces: Array.from(body.geometry.index.array),
      uv: rest.map((_, i) => [uv.getX(i), uv.getY(i)])
    })
  );
  execFileSync(
    process.env.BLENDER || "blender",
    [
      "-b",
      "--factory-startup",
      "-noaudio",
      "-t",
      "6",
      "--python-exit-code",
      "1",
      "--python",
      fit,
      "--",
      source,
      result,
      dir,
      id
    ],
    { stdio: "inherit" }
  );
  const data = readFileSync(result);
  if (data.length !== position.count * 28) throw Error("Inconsistent vertex count");
  // Convert fitted world offsets back through each vertex's skinning matrix.
  const updated = Buffer.alloc(position.count * 8);
  const fittedVertices = new Float32Array(3 * position.count);
  const normals = Buffer.alloc(4 * position.count);
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.count; i++) {
    const p = new Vector3().fromBufferAttribute(position, i);
    const v = new Vector3(...[0, 4, 8].map((k) => data.readFloatLE(i * 12 + k)));
    if (v.lengthSq() > 0) {
      const transform = (point) => body.localToWorld(body.applyBoneTransform(i, point));
      const origin = transform(new Vector3());
      const [a, b, c] = [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1]
      ].map((axis) => transform(new Vector3(...axis)).sub(origin));
      const matrix = new Matrix3().set(a.x, b.x, c.x, a.y, b.y, c.y, a.z, b.z, c.z);
      p.add(v.multiplyScalar(0.001).applyMatrix3(matrix.invert()));
    }
    p.toArray(fittedVertices, i * 3);
    p.toArray().forEach((value, k) => {
      const n = Math.round(32767 * value);
      if (!Number.isFinite(n)) throw Error("Nonfinite position");
      min[k] = Math.min(min[k], n);
      max[k] = Math.max(max[k], n);
      updated.writeInt16LE(n, i * 8 + 2 * k);
    });
  }
  // Transfer only the change in geometric normal, retaining the original
  // shading across UV seams on unchanged parts of the body.
  function geometryNormals(attr) {
    const geo = new BufferGeometry();
    geo.setAttribute("position", attr);
    geo.setIndex(body.geometry.index);
    geo.computeVertexNormals();
    return geo.getAttribute("normal");
  }
  const oldNormals = geometryNormals(position);
  const newNormals = geometryNormals(new Float32BufferAttribute(fittedVertices, 3));
  for (let i = 0; i < position.count; i++) {
    const n = new Vector3()
      .fromBufferAttribute(body.geometry.attributes.normal, i)
      .add(new Vector3().fromBufferAttribute(newNormals, i))
      .sub(new Vector3().fromBufferAttribute(oldNormals, i))
      .normalize();
    n.toArray().forEach((value, k) => normals.writeInt8(Math.round(value * 127), 4 * i + k));
  }
  let payload = bin;
  if (fitted === attributes.POSITION) {
    const bufferView =
      gltf.bufferViews.push({
        buffer: 0,
        byteOffset: bin.length,
        byteStride: 8,
        byteLength: updated.length,
        target: 34962
      }) - 1;
    attributes.POSITION = gltf.accessors.push({ ...gltf.accessors[fitted], bufferView, byteOffset: 0 }) - 1;
    payload = Buffer.concat([bin, updated]);
  } else {
    attributes.POSITION = fitted;
    updated.copy(payload, gltf.bufferViews[gltf.accessors[fitted].bufferView].byteOffset);
  }
  if (fittedNormal === attributes.NORMAL) {
    const bufferView =
      gltf.bufferViews.push({
        buffer: 0,
        byteOffset: payload.length,
        byteStride: 4,
        byteLength: normals.length,
        target: 34962
      }) - 1;
    attributes.NORMAL =
      gltf.accessors.push({
        bufferView,
        type: "VEC3",
        componentType: 5120,
        count: position.count,
        normalized: true
      }) - 1;
    payload = Buffer.concat([payload, normals]);
  } else {
    attributes.NORMAL = fittedNormal;
    normals.copy(payload, gltf.bufferViews[gltf.accessors[fittedNormal].bufferView].byteOffset);
  }
  Object.assign(gltf.accessors[attributes.POSITION], { min, max });
  const tmp = join(directory, id + ".glb");
  writeFileSync(tmp, writeGlb(bytes, gltf, payload));
  for (const [name, offset] of [
    ["_SURFACE", 12],
    ["_PROFILE", 20]
  ]) {
    await bakeAttribute(tmp, name, 5123, () =>
      data.subarray(position.count * offset, position.count * (offset + 8))
    );
  }
  writeFileSync(file, readFileSync(tmp));
}
try {
  for (const id of process.argv.length > 2 ? process.argv.slice(2) : ["mira", "elias", "jade", "kai"])
    await update(id);
} finally {
  rmSync(directory, { recursive: true });
}
