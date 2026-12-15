import {
  BufferGeometry,
  CatmullRomCurve3,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
  Vector3
} from "three";
import type { PortraitId } from "./portraits";

// Curved locks give the groom its silhouette and density. The finer,
// translucent strands on the scalp are drawn over the denser locks.
export function createLocks(id: PortraitId) {
  let seed = 970;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const vertices: number[] = [],
    tangents: number[] = [],
    coords: number[] = [],
    indices: number[] = [];
  const pi = Math.PI;
  function lock(points: Vector3[], radius: number, light: number, fall = 0) {
    const start = vertices.length / 3;
    const shade = light * (0.6 + 0.6 * rand());
    const phase = rand() * 50;
    for (let j = 0; j < points.length; j++) {
      const t = j / (points.length - 1);
      const tangent = points[Math.min(points.length - 1, j + 1)]
        .clone()
        .sub(points[Math.max(0, j - 1)])
        .normalize();
      const width = radius * (1 - t ** 3.8) * (0.93 + 0.07 * Math.sin(t * 6 + phase));
      for (const sign of [-1, 1]) {
        vertices.push(...points[j].toArray());
        tangents.push(...tangent.toArray());
        coords.push(sign * width, shade, phase + t * 0.22, fall * t * t);
      }
      const a = start + 2 * j;
      if (j) indices.push(a - 2, a - 1, a, a, a - 1, a + 1);
    }
  }
  if (id === "jade") {
    // Several adjacent coils share a guide while each fiber has its own pitch.
    for (let i = 0; i < 820; i++) {
      const angle = i < 550 ? rand() * 2 * pi : pi * ((i % 2) + 0.5) + (rand() - 0.5) * 1.12;
      const top = rand() * (i < 550 ? 1.79 : 1.14) - 0.38;
      const normal = new Vector3(Math.sin(angle) * Math.cos(top), Math.sin(top), Math.cos(angle) * Math.cos(top));
      const a = new Vector3(Math.cos(angle), 0, -Math.sin(angle)),
        b = a.clone().cross(normal);
      const center = new Vector3(0, 0.048, -0.071);
      const start = center.clone().addScaledVector(normal, 0.075);
      const length = 0.028 + 0.012 * rand();
      const phase = rand() * pi * 2;
      const turns = 1.35 + rand() * 1.25;
      const radius = 0.0035 + rand() * 0.0045;
      for (let strand = 0; strand < 4; strand++) {
        const spread = rand() * 0.004;
        const points = [];
        for (let k = 0; k <= 26; k++) {
          const t = k / 26;
          const p = phase + t * 2 * pi * turns + spread * 90;
          const r = radius + spread;
          const point = start
            .clone()
            .addScaledVector(normal, t * length)
            .addScaledVector(a, r * Math.sin(p))
            .addScaledVector(b, r * Math.cos(p));
          point.y -= t * t * 0.012;
          point.x *= 0.95;
          point.y += 0.046 * Math.max(0, normal.z) ** 3;
          // Tuck low coils behind the temples without a hard edge.
          const front = Math.max(0, Math.min(1, (normal.z - 0.32) / 0.55));
          point.y += front * front * Math.max(0, 0.071 - (start.y + 0.046 * Math.max(0, normal.z) ** 3));
          point.z -= Math.max(0, 0.068 - point.y) * front;
          point.z -= 0.016 * Math.max(0, normal.z);
          points.push(point);
        }
        lock(points, strand === 0 ? 0.004 : 0.0005 + rand() * 0.00095, 1.1 + normal.y * 0.2, 0.0008);
      }
    }
    // Longer corkscrew curls at the sides and nape tuck behind the ears.
    for (let i = 0; i < 386; i++) {
      const side = i % 2 ? 1 : -1;
      const a = rand() * 2.73 - 0.47;
      const spread = 0.068 + rand() * 0.041;
      const length = 0.162 + rand() * 0.067;
      const phase = rand() * pi * 2;
      const radius = 0.005 + rand() * 0.007;
      const turns = 2.15 + rand() * 2.4;
      for (let j = 0; j < 3; j++) {
        const points = [];
        const bias = rand() * 0.005;
        for (let k = 0; k <= 59; k++) {
          const t = k / 59;
          const s = phase + turns * 2 * pi * t + bias * 85 + 0.37 * Math.sin(16 * t + phase);
          const rootEase = Math.min(1, t * 3.2);
          const volume = 0.068 + (spread - 0.068) * rootEase + 0.019 * Math.sin(pi * t) - 0.006 * t;
          const x = side * (volume * Math.cos(a) + radius * Math.sin(s) + bias + 0.004 * Math.cos(23 * t + phase));
          const z =
            -0.08 -
            volume * Math.sin(a) +
            radius * Math.cos(s) +
            bias +
            0.004 * Math.sin(27 * t + phase) +
            0.017 * t;
          points.push(new Vector3(x, 0.078 - length * t + radius * 0.24 * Math.cos(s), z));
        }
        lock(points, j === 0 ? 0.0045 : 0.00056 + rand() * 0.00121, 1.26, 0.009);
      }
    }
  } else if (id === "mira") {
    // An offset knot, with the ends twisting back into the crown.
    for (let i = 0; i < 290; i++) {
      const phi = rand() * 2 * pi;
      const radius = 0.029 + 0.024 * rand();
      const yaw = rand() * 2 * pi;
      const points = [];
      for (let j = 0; j <= 22; j++) {
        const t = j / 22;
        const a = phi + pi * 2 * t;
        const extent = radius * Math.cos(a) + 0.008 * Math.sin(3 * a + yaw);
        points.push(
          new Vector3(
            -0.011 + extent * Math.cos(yaw),
            0.111 + radius * Math.sin(a) * 0.8 + 0.006 * Math.sin(4 * a + phi),
            -0.104 + extent * Math.sin(yaw)
          )
        );
      }
      lock(points, i % 4 ? 0.0018 : 0.00052, 1.3);
    }
    for (const side of [-1, 1]) {
      for (let j = 0; j < 7; j++) {
        const x = side * (0.054 + j * 0.0025);
        const z = 0.007 - j * 0.007;
        const length = 0.108 + rand() * 0.084;
        const gap = 0.002 + rand() * 0.011;
        const bend = rand() * 0.017;
        const shift = rand() * 0.022;
        const curve = new CatmullRomCurve3([
          new Vector3(x * 0.29, 0.081, -0.014),
          new Vector3(x * 0.85, 0.08, z + 0.003),
          new Vector3(x + side * bend, 0.038 - shift, z + 0.011),
          new Vector3(x + side * gap, 0.003 - shift, z + 0.016),
          new Vector3(x + side * (0.006 + bend), 0.025 - length * 0.47, z + 0.012),
          new Vector3(x + side * (0.017 - bend), 0.061 - length, z + 0.023)
        ]);
        for (let k = 0; k < 5; k++) {
          const points = curve.getPoints(48);
          const offset = (rand() - 0.5) * 0.009;
          points.forEach((v, i) => {
            v.x += offset * Math.sin(i * 0.16 + j) + 0.001 * Math.sin(i * 0.35 + k);
            v.z += offset;
            v.y += (offset * i) / 19;
          });
          lock(points, k === 0 ? 0.00055 : 0.00013 + rand() * 0.00021, 1.7, 0.005);
        }
      }
    }
  } else {
    const side = id === "elias" ? -1 : 1;
    for (let j = 0; j < 88; j++) {
      const x = (rand() - 0.5) * 0.104;
      const y = 0.086 - 0.033 * (x / 0.07) ** 2;
      const z = 0.01 - 0.063 * (x / 0.07) ** 2;
      const h = 0.019 + rand() * 0.026;
      const curl = 0.006 + 0.013 * rand();
      const drop = j < 9 ? 0.017 * rand() : -0.006 + rand() * 0.008;
      const guide = new CatmullRomCurve3([
        new Vector3(x, y, -0.061),
        new Vector3(x - side * 0.007, y + h * 0.54, -0.035),
        new Vector3(x, y + h, z - 0.017),
        new Vector3(x + side * curl, y + h * 0.76, z + 0.008),
        new Vector3(x + side * curl * 1.25, y + 0.009 - drop, z + 0.014),
        new Vector3(x + side * curl * 0.44, y + 0.001 - drop, z - 0.018)
      ]);
      for (let s = 0; s < 8; s++) {
        const points = guide.getPoints(18);
        const offset = (rand() - 0.5) * 0.009;
        points.forEach((v, k) => {
          v.x += offset * Math.cos(k * 0.24);
          v.y += offset * Math.sin(k * 0.24);
          v.z += offset;
        });
        lock(points, s === 0 ? 0.002 : 0.00032 + rand() * 0.00063, 1.33);
      }
    }
  }
  if (id === "mira" || id === "elias") {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 85; i++) {
        const t = i / 85;
        const lift = 0.021 * rand();
        const randPhase = rand() * 2 * pi;
        const dx = 0.008 * rand();
        const guide = new CatmullRomCurve3([
          new Vector3(side * 0.005, 0.071 + 0.03 * t, -0.004 - 0.056 * t),
          new Vector3(side * 0.035, 0.085 + lift, 0.014 - 0.087 * t),
          new Vector3(side * (0.055 + dx), 0.069 + lift, 0.006 - 0.075 * t),
          new Vector3(side * (0.072 + dx), 0.044 + lift, -0.01 - 0.073 * t),
          new Vector3(side * 0.065, 0.012, -0.066 - 0.044 * t)
        ]);
        for (let j = 0; j < 5; j++) {
          const path = guide.getPoints(24);
          const variance = (rand() - 0.5) * 0.009;
          path.forEach((v, k) => {
            const wave = k * 0.53 + t * 9 + randPhase;
            v.x += variance + side * 0.003 * Math.cos(wave);
            v.y += 0.004 * Math.sin(wave) + variance;
            v.z += variance;
          });
          lock(path, j === 0 ? 0.0029 : 0.00026 + rand() * 0.00064, 1.28);
        }
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  geo.setAttribute("direction", new Float32BufferAttribute(tangents, 3));
  geo.setAttribute("lockInfo", new Float32BufferAttribute(coords, 4));
  geo.setIndex(indices);
  const material = new ShaderMaterial({
    side: DoubleSide,
    transparent: true,
    forceSinglePass: true,
    uniforms: {
      swing: { value: 0 },
      tint: {
        value:
          id === "mira" ? [0.029, 0.013, 0.006] : id === "elias" ? [0.042, 0.02, 0.008] : [0.009, 0.006, 0.005]
      }
    },
    vertexShader: `
    attribute vec3 direction;
    attribute vec4 lockInfo;
    uniform float swing;
    varying vec3 vFiber;
    varying vec3 vAxis;
    varying float vHeight;
    void main(){
      vec3 p=position;
      p.x+=swing*lockInfo.w;
      vec4 view=modelViewMatrix*vec4(p,1.);
      vAxis=normalize(mat3(modelViewMatrix)*direction);
      vec2 lateral=normalize(vec2(-vAxis.y,vAxis.x)+.0001);
      float width=max(abs(lockInfo.x),-view.z*.00093);
      view.xy+=lateral*sign(lockInfo.x)*width;
      gl_Position=projectionMatrix*view;
      vFiber=vec3(sign(lockInfo.x),lockInfo.y*min(1.,abs(lockInfo.x)/width),lockInfo.z);
      vHeight=position.y;
    }`,
    fragmentShader: `
    uniform vec3 tint;
    varying vec3 vFiber;
    varying vec3 vAxis;
    varying float vHeight;
    void main(){
      vec3 light=mat3(viewMatrix)*normalize(vec3(-.82,.54,.72));
      vec3 halfV=normalize(light+vec3(0.,0.,1.));
      float u=vFiber.x;
      float grain=sin(21.*u+vFiber.z*19.)*.1+sin(7.*u+vFiber.z*12.)*.15;
      float band=dot(normalize(vAxis),halfV)+.05*grain;
      float lightness=.34+.66*smoothstep(-.01,.14,vHeight);
      vec3 col=tint*(.85+grain)+vec3(.052,.047,.044)*exp(-45.*band*band)*(.8+grain);
      gl_FragColor=vec4(col*lightness*(1.-.59*u*u)*max(.55,vFiber.y),(.92-.68*abs(u))*min(1.,vFiber.y*1.6));
      #include <colorspace_fragment>
    }`
  });
  const locks = new Mesh(geo, material);
  locks.name = "Locks";
  return locks;
}
