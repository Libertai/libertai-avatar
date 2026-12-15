import { createLocks } from "./locks";
import {
  DoubleSide,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  Object3D,
  ShaderMaterial,
  SkinnedMesh,
  Texture,
  Vector3
} from "three";
import type { PortraitId } from "./portraits";

// Sample by surface area in the rig's neutral pose. Store only a root,
// normal, atlas coordinate and random seed per strand. The vertex shader
// grows and tapers the ribbons in the head's frame on the GPU.
export function createHair(body: SkinnedMesh, head: Object3D, atlas: Texture, id: PortraitId) {
  const geo = new InstancedBufferGeometry();
  const segments = id === "jade" ? 15 : id === "mira" ? 12 : 8;
  const vertices: number[] = [],
    indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    vertices.push(-1, i / segments, 0, 1, i / segments, 0);
    const k = i * 2;
    if (i > 0) indices.push(k - 2, k - 1, k, k, k - 1, k + 1);
  }
  geo.setAttribute("position", new Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);

  const { position, normal, uv } = body.geometry.attributes;
  const triangles = body.geometry.index!;
  const points: Vector3[] = [],
    normals: Vector3[] = [];
  const roots: number[] = [],
    directions: number[] = [],
    samples: number[] = [];
  let seed = 625;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < position.count; i++) {
    const p = new Vector3().fromBufferAttribute(position, i);
    const n = new Vector3().fromBufferAttribute(normal, i).add(p);
    body.localToWorld(body.applyBoneTransform(i, p));
    points.push(p);
    if (p.y > -0.11) normals[i] = body.localToWorld(body.applyBoneTransform(i, n)).sub(p).normalize();
  }
  const edge = new Vector3(),
    across = new Vector3(),
    point = new Vector3(),
    direction = new Vector3();
  for (let i = 0; i < triangles.count; i += 3) {
    const a = triangles.getX(i),
      b = triangles.getX(i + 1),
      c = triangles.getX(i + 2);
    if (!normals[a] || !normals[b] || !normals[c]) continue;
    const area =
      edge.subVectors(points[b], points[a]).cross(across.subVectors(points[c], points[a])).length() * 0.5;
    const count = Math.floor(area * 226000 + rand());
    for (let s = 0; s < count; s++) {
      const r = Math.sqrt(rand()),
        u = 1 - r,
        v = r * rand(),
        w = r - v;
      point.copy(points[a]).multiplyScalar(u).addScaledVector(points[b], v).addScaledVector(points[c], w);
      const { x, y, z } = point;
      const beard = id === "elias" && y < -0.039 && y > -0.078 && z > -0.024 && Math.abs(x) > 0.038;
      if (!beard && y < 0.038 && !(y > -0.013 && Math.abs(x) > 0.058) && !(z < -0.082 && y > -0.054)) continue;
      direction
        .copy(normals[a])
        .multiplyScalar(u)
        .addScaledVector(normals[b], v)
        .addScaledVector(normals[c], w)
        .normalize();
      roots.push(x, y, z);
      directions.push(direction.x, direction.y, direction.z);
      samples.push(
        uv.getX(a) * u + uv.getX(b) * v + uv.getX(c) * w,
        uv.getY(a) * u + uv.getY(b) * v + uv.getY(c) * w,
        rand(),
        beard ? 1 : 0
      );
    }
  }
  // Loose sections framing the temples of Mira's pulled-back style.
  if (id === "mira") {
    for (const sign of [-1, 1]) {
      for (let j = 0; j < 175; j++) {
        const lock = j % 3;
        const spread = (rand() - 0.5) * (j < 155 ? 0.003 : 0.012);
        roots.push(sign * (0.057 + spread), 0.06 + rand() * 0.007, -0.021 + 0.002 * lock + spread);
        directions.push(spread, (rand() - 0.5) * 0.004, rand());
        samples.push(lock, sign, rand(), 3);
      }
    }
  }

  // These points follow the upper lid seam in the shared VALID UV atlas.
  // Read the actual closed pose for each character, so the lash roots stay
  // attached even though the four faces have different eyelid geometry.
  const lid = [
    [763, 432],
    [773, 430],
    [784, 430],
    [795, 430],
    [806, 430],
    [817, 431],
    [826, 432],
    [839, 433]
  ];
  for (const sign of [-1, 1]) {
    for (const lower of [false, true]) {
      const edge = lid.map(([x, y]) => {
        if (lower) y = 454 - 6 * ((x - 800) / 40) ** 2;
        let nearest = Infinity,
          index = 0;
        for (let i = 0; i < uv.count; i++) {
          const d = (uv.getX(i) * 2048 - (sign < 0 ? 1333 - x : x)) ** 2 + (uv.getY(i) * 2048 - y) ** 2;
          if (d < nearest) {
            nearest = d;
            index = i;
          }
        }
        return index;
      });
      const target = body.morphTargetDictionary!["h_expressions." + (sign < 0 ? "R" : "L") + "eyeClose_h"];
      body.morphTargetInfluences![target] = 1;
      const offsets = edge.map((i) => body.localToWorld(body.getVertexPosition(i, new Vector3())).sub(points[i]));
      body.morphTargetInfluences![target] = 0;
      for (let i = 1; i < edge.length; i++) {
        const density = lower ? 6 : 12;
        for (let j = 0; j < density; j++) {
          const f = (j + rand()) / density;
          point.lerpVectors(points[edge[i - 1]], points[edge[i]], f);
          direction.lerpVectors(offsets[i - 1], offsets[i], f);
          roots.push(point.x, point.y - 0.00015, point.z + 0.00022);
          directions.push(direction.x, direction.y, direction.z);
          samples.push((i - 1 + f) / (edge.length - 1), sign, rand(), lower ? 1.75 : 2);
        }
      }
    }
  }
  geo.setAttribute("root", new InstancedBufferAttribute(new Float32Array(roots), 3));
  geo.setAttribute("surface", new InstancedBufferAttribute(new Float32Array(directions), 3));
  geo.setAttribute("sampleInfo", new InstancedBufferAttribute(new Float32Array(samples), 4));
  geo.instanceCount = roots.length / 3;
  const material = new ShaderMaterial({
    uniforms: { atlas: { value: atlas }, blink: { value: 0 }, swing: { value: 0 } },
    defines: { [id.toUpperCase()]: 1 },
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    forceSinglePass: true,
    vertexShader: `
      attribute vec3 root, surface;
      attribute vec4 sampleInfo;
      uniform sampler2D atlas;
      uniform float blink, swing;
      varying vec3 vFiber;
      varying vec2 vCoverage;

      void main(){
        float t=position.y;
        float seed=sampleInfo.z;
        float curl=fract(seed*35.39);
        #ifdef MIRA
        if(sampleInfo.w>2.5){
          float side=sampleInfo.y;
          float lock=sampleInfo.x;
          float a=t*(.84+.16*seed);
          float extent=(.14-.026*lock+side*.013)*a;
          vec3 p=root;
          p.x+=side*(.013*sin(a*2.7)+.008*sin(a*6.28)+.005*lock*a);
          p.y-=extent-.015*sin(a*3.14);
          p.z+=.027*sin(a*3.14)+.018*a-.009*a*lock;
          p.x+=surface.x*sin(12.*a)+swing*a*a;
          p.z+=surface.y*sin(6.*a);
          vec3 view=(modelViewMatrix*vec4(p,1.)).xyz;
          view.x+=position.x*.00054;
          gl_Position=projectionMatrix*vec4(view,1.);
          vCoverage=vec2(position.x,.24*(1.-t*t));
          vFiber=vec3(.039,.017,.007)*(.38+1.3*curl+.8*pow(abs(sin(6.*a+curl)),4.));
          return;
        }
        #endif
        if(sampleInfo.w>1.5){
          float arc=sampleInfo.x;
          float span=.0039+.0022*seed+.0012*arc;
          #if defined(ELIAS) || defined(KAI)
            span*=.72;
          #endif
          bool lower=sampleInfo.w<1.9;
          vec3 start=root+surface*blink-vec3(0.,lower?-.00035:.00072,0.);
          float fan=sampleInfo.y*(arc-.24+curl*.2);
          float rise=lower?-.5-.21*t:.61*t-.10-blink*.9;
          vec3 p=start+vec3(fan+curl*.14,rise,.88-.27*t)*span*t*(lower?.53:1.);
          vec3 view=(modelViewMatrix*vec4(p,1.)).xyz;
          view.x+=position.x*(.00036+.00016*(1.-t));
          vCoverage=vec2(position.x,(lower?.24:.54)*(1.-t*t));
          gl_Position=projectionMatrix*vec4(view,1.);
          vFiber=vec3(.012,.006,.003);
          return;
        }
        bool beard=sampleInfo.w>.5;
        vec3 pigment=texture2D(atlas,sampleInfo.xy).rgb;
        float threshold=beard?.135:.093;
        #ifdef JADE
          threshold=mix(.0,.034,smoothstep(.024,.071,root.y));
        #endif
        if(pigment.r>threshold){
          gl_Position=vec4(2.,2.,2.,1.);
          return;
        }
        vec3 n=normalize(surface);
        float side=smoothstep(.04,.087,abs(root.x));
        float crown=smoothstep(.045,.108,root.y);
        vec3 flow=vec3(-root.x*3.,.86-side*.84,-.74-crown*.38);
        float lengthM=.019+.011*seed;
        float lift=.0014+.0014*curl;
        float width=.00017+seed*.00024;
        vec3 tint=vec3(.023,.011,.006);
        #ifdef ELIAS
          flow=vec3(-.72,.88-side*1.7,-.94);
          lift*=1.+crown*1.65;
          tint=vec3(.009,.006,.005);
        #endif
        #ifdef KAI
          flow=vec3(.64,.99-side*1.55,-.77);
          lift*=1.+crown*2.15;
          tint=vec3(.006,.005,.005);
        #endif
        #ifdef JADE
          tint=vec3(.008,.004,.003);
          lengthM*=.74;
          width*=1.3;
        #endif
        if(beard){
          flow=vec3(root.x*3.,-1.,-.12);
          lengthM=.002+.003*seed;
          lift=.0004;
          width*=.64;
        }
        vec3 tangent=normalize(flow-n*dot(flow,n));
        vec3 across=normalize(cross(n,tangent));
        float wild=step(.987,curl);
        float wave=sin(root.x*340.+root.z*135.)*.24;
        float variation=(seed-.5)*(.21+.92*wild);
        float phase=t*3.141593;
        float offset=lift*sin(phase)+(.0003+wild*lift*2.)*t-.00026;
        offset-=lengthM*lengthM*5.2*t*t;
        float bend=lengthM*t*(wave+variation);
        #ifdef JADE
          float ring=phase*3.6+root.x*390.+root.z*290.+seed;
          offset+=.0048*(1.-cos(ring))*t;
          bend+=.0036*sin(ring)*t;
        #else
          bend+=lift*sin(phase*1.56+seed*1.4)*t;
        #endif
        vec3 p=root+tangent*t*lengthM+across*bend+n*offset;
        vec3 view=(modelViewMatrix*vec4(p,1.)).xyz;
        vec3 strand=normalize(mat3(modelViewMatrix)*(tangent+across*(variation+wave)+n*(.28*cos(phase)-.26*t)));
        vec2 lateral=normalize(vec2(-strand.y,strand.x)+vec2(.0001));
        float radius=width*(1.-.91*t)*(.95-.47*wild);
        float filterRadius=max(radius,-view.z*.00098);
        view.xy+=lateral*position.x*filterRadius;
        vCoverage=vec2(position.x,min(1.,1.6*radius/filterRadius));
        gl_Position=projectionMatrix*vec4(view,1.);
        vec3 normalView=normalize(normalMatrix*n);
        vec3 light=mat3(viewMatrix)*normalize(vec3(-.82,.54,.72));
        vec3 halfVector=normalize(light-normalize(view));
        float band=dot(strand,halfVector);
        float spec=exp(-40.*band*band)*max(.0,dot(normalView,light));
        float edge=pow(1.-abs(dot(normalView,normalize(view))),3.);
        vec3 color=mix(tint,min(pigment,.08),.28);
        vFiber=(color*(.74+.43*dot(normalView,light))+.038*spec+vec3(.028,.018,.012)*edge)*(.55+.84*fract(seed*13.));

      }`,
    fragmentShader: `
      varying vec3 vFiber;
      varying vec2 vCoverage;

      void main(){
        gl_FragColor=vec4(vFiber,vCoverage.y*(1.-smoothstep(.15,1.,abs(vCoverage.x))));
        #include <colorspace_fragment>
      }`
  });
  const hair = new Mesh(geo, material);
  hair.name = "Hair";
  hair.frustumCulled = false;
  hair.matrixAutoUpdate = false;
  hair.matrix.copy(head.matrixWorld).invert();
  head.add(hair);
  const locks = createLocks(id);
  hair.add(locks);
  return {
    update(blink: number, tilt: number) {
      material.uniforms.blink.value = blink;
      material.uniforms.swing.value = -0.105 * tilt;
      locks.material.uniforms.swing.value = -4 * tilt;
    },
    dispose() {
      geo.dispose();
      locks.geometry.dispose();
      locks.material.dispose();
      material.dispose();
    }
  };
}
