import { readFileSync, writeFileSync } from "node:fs";

export async function bakeAttribute(file, name, componentType, generate) {
  const bytes = readFileSync(file);
  const end = 20 + bytes.readUInt32LE(12);
  const gltf = JSON.parse(bytes.toString("utf8", 20, end));
  const bin = bytes.subarray(end + 8);
  const pixels = await generate(bytes, gltf, bin);
  const primitive = gltf.meshes.find((m) => m.name === "H_DDS_HighRes").primitives[0];
  const stride = componentType === 5121 ? 4 : 8;
  let payload = bin;
  if (primitive.attributes[name] !== undefined) {
    const accessor = gltf.accessors[primitive.attributes[name]];
    const view = gltf.bufferViews[accessor.bufferView];
    if (view.byteLength !== pixels.length) throw Error("Stale vertex buffer");
    pixels.copy(payload, view.byteOffset);
  } else {
    const bufferView =
      gltf.bufferViews.push({
        buffer: 0,
        byteOffset: bin.length,
        byteLength: pixels.length,
        byteStride: stride,
        target: 34962
      }) - 1;
    primitive.attributes[name] =
      gltf.accessors.push({
        bufferView,
        componentType,
        normalized: true,
        count: pixels.length / stride,
        type: "VEC4"
      }) - 1;
    payload = Buffer.concat([bin, pixels]);
  }
  writeFileSync(file, writeGlb(bytes, gltf, payload));
  console.log(file, pixels.length / stride, "vertices");
}

export function writeGlb(bytes, gltf, payload) {
  const end = 20 + bytes.readUInt32LE(12);
  gltf.buffers[0].byteLength = payload.length;
  const json = Buffer.from(JSON.stringify(gltf));
  const padded = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 32)]);
  const header = Buffer.from(bytes.subarray(0, 20));
  header.writeUInt32LE(padded.length, 12);
  header.writeUInt32LE(padded.length + payload.length + 28, 8);
  const chunk = Buffer.from(bytes.subarray(end, end + 8));
  chunk.writeUInt32LE(payload.length, 0);
  return Buffer.concat([header, padded, chunk, payload]);
}
