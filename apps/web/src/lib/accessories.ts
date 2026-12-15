import {
  CatmullRomCurve3,
  CircleGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  TorusGeometry,
  TubeGeometry,
  Vector3
} from "three";
import type { PortraitId } from "./portraits";

export function accessories(head: Object3D, id: PortraitId) {
  if (id === "elias") return;
  // Coordinates in millimetres, relative to the neutral eye plane.
  const group = new Group();
  group.name = id === "kai" ? "Glasses" : "Hoops";
  group.matrixAutoUpdate = false;
  group.matrix
    .copy(head.matrixWorld)
    .invert()
    .scale(new Vector3(0.001, 0.001, 0.001));
  head.add(group);
  const frame = new MeshStandardMaterial({
    color: id === "kai" ? 0xa8a098 : 0xffb837,
    metalness: 0.86,
    roughness: 0.245
  });
  const wire = (points: number[][], width: number) => {
    const curve = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)));
    group.add(new Mesh(new TubeGeometry(curve, 24, width, 8), frame));
  };
  if (id === "kai") {
    const lens = new MeshStandardMaterial({
      color: 0xb5c4db,
      transparent: true,
      opacity: 0.055,
      roughness: 0.08,
      depthWrite: false
    });
    wire(
      [
        [-10, 1, 39],
        [-5, 4, 40],
        [0, 4.6, 40.5],
        [5, 4, 40],
        [10, 1, 39]
      ],
      0.67
    );
    for (const side of [-1, 1]) {
      const rim = new Mesh(new TorusGeometry(24.1, 0.69, 9, 80), frame);
      rim.scale.y = 0.94;
      rim.position.set(33 * side, -3, 36);
      rim.rotation.y = side * 0.128;
      const glass = new Mesh(new CircleGeometry(24, 64), lens);
      glass.position.copy(rim.position);
      glass.scale.copy(rim.scale);
      glass.rotation.copy(rim.rotation);
      group.add(rim, glass);
      wire(
        [
          [56 * side, 1, 33],
          [64 * side, 1, 32],
          [72 * side, 1, -7],
          [76 * side, 0, -52],
          [77 * side, -14, -77]
        ],
        1.08
      );
      wire(
        [
          [10 * side, -8, 39],
          [8 * side, -8, 33],
          [8 * side, -10, 28]
        ],
        0.65
      );
    }
  } else {
    const radius = id === "jade" ? 13 : 8;
    for (const side of [-1, 1]) {
      const hoop = new Mesh(new TorusGeometry(radius, id === "jade" ? 1.05 : 1.55, 10, 52), frame);
      hoop.position.set(73 * side, -43 - radius, -63);
      hoop.rotation.y = side * 0.78;
      group.add(hoop);
    }
  }
  return () => {
    head.remove(group);
    const materials = new Set<MeshStandardMaterial>();
    group.children.forEach((child) => {
      const mesh = child as Mesh<TorusGeometry, MeshStandardMaterial>;
      mesh.geometry.dispose();
      materials.add(mesh.material);
    });
    materials.forEach((m) => m.dispose());
  };
}
