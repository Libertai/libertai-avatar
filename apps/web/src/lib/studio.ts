import type { PortraitId } from "./portraits";
import {
  Box3,
  Texture,
  SRGBColorSpace,
  DataTexture,
  DataUtils,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  MeshStandardMaterial,
  RGBAFormat,
  Vector3,
  RepeatWrapping,
  MirroredRepeatWrapping,
  LinearMipmapLinearFilter
} from "three";

// Linear HDR radiance for a broad mullioned window, ceiling bounce, warm
// practical and white reflector. Three prefilters this for each roughness.
export function studioEnvironment() {
  const width = 512,
    height = 256;
  const pixels = new Uint16Array(width * height * 4);
  const direction = new Vector3();
  const windowNormal = new Vector3(-0.82, 0.54, 0.72).normalize();
  const across = new Vector3(windowNormal.z, 0, -windowNormal.x).normalize();
  const up = windowNormal.clone().cross(across);
  for (let y = 0; y < height; y++) {
    const latitude = Math.PI * ((y + 0.5) / height - 0.5);
    for (let x = 0; x < width; x++) {
      const longitude = 2 * Math.PI * ((x + 0.5) / width - 0.5);
      direction.set(
        Math.cos(latitude) * Math.cos(longitude),
        Math.sin(latitude),
        Math.cos(latitude) * Math.sin(longitude)
      );
      const u = Math.abs(direction.dot(across)),
        v = Math.abs(direction.dot(up));
      const window =
        direction.dot(windowNormal) > 0.7 && u < 0.39 && u > 0.013 && v < 0.45 && v > 0.014 ? 3.45 : 0;
      const ceiling = 0.105 + 0.14 * (direction.y + 1) * 0.5;
      const lamp = Math.pow(Math.max(0, 0.68 * direction.x + 0.42 * direction.y - 0.6 * direction.z), 30) * 4;
      const reflector = direction.z > 0 && direction.x > 0.68 && Math.abs(direction.y) < 0.42 ? 0.34 : 0;
      const i = 4 * (y * width + x);
      pixels[i] = DataUtils.toHalfFloat(ceiling + window + lamp + reflector);
      pixels[i + 1] = DataUtils.toHalfFloat(ceiling * 0.91 + window * 0.99 + lamp * 0.61 + reflector);
      pixels[i + 2] = DataUtils.toHalfFloat(ceiling * 0.86 + window * 0.97 + lamp * 0.36 + reflector * 1.12);
      pixels[i + 3] = DataUtils.toHalfFloat(1);
    }
  }
  const texture = new DataTexture(pixels, width, height, RGBAFormat, HalfFloatType);
  texture.mapping = EquirectangularReflectionMapping;
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Tileable, mip-filtered micro-normal variation. Sampling in atlas space
// keeps fine skin detail attached to the cheeks and lips through expressions.
function skinDetail() {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  let seed = 147;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const heights = Float32Array.from({ length: size * size }, () => random() * 0.13);
  for (let n = 0; n < 3400; n++) {
    const x = random() * size,
      y = random() * size,
      r = 0.65 + random() * 1.25;
    for (let j = Math.floor(y) - 2; j <= y + 2; j++)
      for (let i = Math.floor(x) - 2; i <= x + 2; i++) {
        const d = ((i - x) ** 2 + (j - y) ** 2) / (r * r);
        heights[(j & 255) * size + (i & 255)] -= Math.exp(-2 * d) * 0.78;
      }
  }
  const h = (x: number, y: number) => heights[(y & 255) * size + (x & 255)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = 4 * (y * size + x);
      data[i] = 128 + 110 * (h(x + 1, y) - h(x - 1, y));
      data[i + 1] = 128 + 110 * (h(x, y + 1) - h(x, y - 1));
      data[i + 2] = Math.max(0, 128 + 120 * h(x, y));
      data[i + 3] = 255;
    }
  const texture = new DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function shadeSkin(
  material: MeshStandardMaterial,
  surface: Texture,
  profile: Texture,
  wool: Texture,
  id: PortraitId
) {
  wool.wrapS = wool.wrapT = MirroredRepeatWrapping;
  wool.colorSpace = SRGBColorSpace;
  material.defines = { ...material.defines, [id.toUpperCase()]: 1 };
  surface.colorSpace = SRGBColorSpace;
  surface.flipY = false;
  profile.colorSpace = SRGBColorSpace;
  profile.flipY = false;
  const detail = skinDetail();
  const expression = { value: 0 };
  material.normalScale.setScalar(0.78);
  material.roughness = 0.72;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.muscleTone = expression;
    shader.uniforms.woolMap = { value: wool };
    shader.uniforms.surfaceMap = { value: surface };
    shader.uniforms.profileMap = { value: profile };
    shader.uniforms.skinDetail = { value: detail };
    shader.vertexShader =
      "attribute vec4 _bounce, _surface, _profile; varying vec4 vBounce, vSurface, vProfile; varying vec3 vRest;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n vBounce=_bounce;vSurface=_surface;vProfile=_profile;vRest=position;"
      );
    shader.fragmentShader =
      "varying vec4 vBounce, vSurface, vProfile; varying vec3 vRest; uniform sampler2D skinDetail,surfaceMap,profileMap,woolMap; uniform float muscleTone;\n" +
      shader.fragmentShader
        .replace(
          "#include <roughnessmap_fragment>",
          `
        #include <roughnessmap_fragment>
        vec2 faceUV = vMapUv;
        // Fabric stays fixed in rest space across the neck and torso UV seam.
        float cloth=smoothstep(.625,.635,faceUV.x)*step(.46,faceUV.y);
        float neck=(1.-smoothstep(.525,.54,faceUV.x))*step(.42,faceUV.y)*step(faceUV.y,.54);
        float cool=1.-smoothstep(.024,.068,diffuseColor.r-diffuseColor.b);
        float knit=1.-smoothstep(.026,.06,diffuseColor.r);
        float fabric=max(cloth,neck)*max(cool,knit);
        vec2 weave=vRest.xy+vec2(.31,.18)*vRest.z;
        float rows=weave.y*1360.;
        float rib=weave.x*970.+1.8*sin(weave.x*170.+weave.y*37.);
        float thread=sin(rib)*.18+.1*sin(2.*rib+.52*sin(rows*2.));
        float fuzz=texture2D(skinDetail,weave*8.).x-.5;
        float fold=.11*sin(rows*.063+.6*sin(rib*.12))+.17*sin(rows*.029+1.6*sin(rib*.047));
        diffuseColor.rgb*=1.+fabric*(thread*(.22+.78*knit)+fuzz*.53+fold*.61-.28);
        roughnessFactor=mix(roughnessFactor,.88,fabric);
        #ifdef MIRA
          fabric=(1.-smoothstep(.735,.757,vRest.y))*(1.-smoothstep(.052,.15,diffuseColor.r));
          vec2 clothUV=vec2(vRest.x+.08*vRest.z,vRest.y-.19*vRest.z+vRest.x*vRest.x*.84)*8.;
          clothUV.x+=.014*sin(clothUV.x*14.+clothUV.y*2.);
          vec3 wool=texture2D(woolMap,clothUV).rgb;
          diffuseColor.rgb=mix(diffuseColor.rgb,wool*(.75+fold*.44+.09*sin(rows*.082)),fabric);
        #elif defined(ELIAS)
          float shirt=smoothstep(.001,.036,diffuseColor.b-diffuseColor.r)*(1.-smoothstep(.72,.74,vRest.y));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.69,.61,.53)*(.64+fold*.52+fuzz*.54+thread*.2),shirt);
        #elif defined(JADE)
          float collar=1.-smoothstep(.72,.75,vRest.y);
          float shirt=(1.-smoothstep(.0,.034,diffuseColor.r-diffuseColor.b))*collar;
          diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.bgr*vec3(1.53,.39,.2),shirt);
          vec2 throatUV=vec2(.51+vRest.x*3.1,.814+(.723-vRest.y)*.65);
          vec3 throat=texture2D(surfaceMap,throatUV).rgb;
          float throatWeight=collar*(1.-shirt)*(1.-smoothstep(.040,.069,abs(vRest.x)))*smoothstep(.56,.64,vRest.y);
          diffuseColor.rgb=mix(diffuseColor.rgb,throat,throatWeight*.63);
        #elif defined(KAI)
          diffuseColor.rgb*=1.-(1.-smoothstep(.036,.16,diffuseColor.r-diffuseColor.b))*(1.-smoothstep(.70,.73,vRest.y))*.68;
        #endif
        vec3 pigment = texture2D(surfaceMap,vSurface.xy).rgb;
        // Reduce the closed-lid reference near the outer canthus, where
        // the photographed lashes would otherwise stretch under the eye.
        vec2 corner=vec2(abs(faceUV.x-.3255)-.086,faceUV.y-.217);
        float lashes=1.-smoothstep(.24,1.,length(corner/vec2(.014,.012)));
        float faceWeight=smoothstep(.03,.91,vSurface.z)*(1.-.86*lashes);
        float sideWeight=smoothstep(.05,.87,vProfile.z)*(1.-faceWeight);
        float coverage=faceWeight+sideWeight;
        pigment=mix(pigment,texture2D(profileMap,vProfile.xy).rgb,sideWeight/max(coverage,.0001));
        // Divide out the broad window light of the reference pose before
        // applying the current studio illumination and dynamic shadows.
        float key=vSurface.w;
        vec3 albedo=pigment/(.55+.45*key);
        diffuseColor.rgb=mix(diffuseColor.rgb,albedo,coverage);
        // Preserve the short, directional fibers around the brows.
        float browX = (abs(faceUV.x-.325)-.029)/.078;
        float browY = faceUV.y-.177+.008*sin(3.35*browX);
        float browMask=smoothstep(.0,.13,browX)*(1.-smoothstep(.76,1.,browX))
          *(1.-smoothstep(.002,.011,abs(browY)))*(1.-smoothstep(.04,.31,diffuseColor.r));
        float strands=sin((browX+(browY*9.)*(.34+browX))*264.+.55*sin(browX*96.));
        diffuseColor.rgb*=1.+browMask*(.25*strands-.16);
        float skin = 1.0-smoothstep(0.8,1.04,length((faceUV-vec2(.325,.283))/vec2(.172,.19)));
        float lips = 1.0-smoothstep(.72,1.06,length((faceUV-vec2(.325,.357))/vec2(.064,.021)));
        float nose = 1.0-smoothstep(.38,1.0,length((faceUV-vec2(.325,.267))/vec2(.051,.076)));
        vec3 pores=texture2D(skinDetail,faceUV*21.0).rgb-.5;
        // Fine, shallow creases above raised brows. Their spacing follows
        // the curvature of the forehead in the shared UV layout.
        vec2 brow=faceUV-vec2(.325,.144);
        float mask=1.-smoothstep(.42,1.,length(brow/vec2(.103,.024)));
        float ridge=brow.y+brow.x*brow.x*.83+.00094*sin(brow.x*109.)+pores.z*.001;
        float crease=sin(ridge*605.);
        float furrow=pow(.5+.5*crease,7.)*mask*muscleTone;
        pores.y+=furrow*cos(ridge*605.)*.45;
        diffuseColor.rgb*=1.-.10*furrow;
        roughnessFactor=mix(roughnessFactor, .5-.08*nose-.14*lips+pores.z*.24, skin);
        diffuseColor.rgb *= 1.0+pores.z*skin*.14;
      `
        )
        .replace(
          "#include <normal_fragment_maps>",
          `
        #include <normal_fragment_maps>
        #ifdef USE_NORMALMAP_TANGENTSPACE
          normal=normalize(normal+tbn*vec3(pores.xy*skin*.28+vec2(cos(rib)*.24*knit+fuzz*.29,fold*.27)*fabric,0.0));
        #endif
      `
        )
        .replace(
          "#include <aomap_fragment>",
          `
        #include <aomap_fragment>
        float visibility = vBounce.a;
        vec3 base = material.diffuseColor;
        // Incoming radiance from the room and three local diffuse bounces.
        reflectedLight.indirectDiffuse *= visibility;
        reflectedLight.indirectDiffuse += base * (vBounce.rgb*.5);
        reflectedLight.indirectSpecular *= visibility*visibility*mix(.56,1.,skin);
        reflectedLight.directSpecular *= mix(.70,.40,skin)+.42*lips;
        // Approximate dermal scatter at the terminator, with greater red diffusion.
        #if NUM_DIR_LIGHTS > 0
          float d = dot(normal,directionalLights[0].direction);
          vec3 wrap = vec3(.32,.14,.08);
          vec3 spill=max(vec3(0.),(vec3(d)+wrap)/(1.+wrap))-max(d,0.);
          reflectedLight.directDiffuse += base * spill * skin * visibility * .60;
        #endif
        reflectedLight.directDiffuse *= mix(.4,1.0,visibility);
        reflectedLight.directDiffuse*=1.-coverage*.58;
        reflectedLight.indirectDiffuse=mix(reflectedLight.indirectDiffuse,
          pigment*(.63+.14*visibility-.20*key),coverage);
        reflectedLight.directSpecular*=1.-coverage*.54;
        reflectedLight.indirectSpecular*=1.-coverage*.65;
        float fresnel=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),4.);
        reflectedLight.indirectSpecular += vec3(.025,.018,.013)*fresnel*skin*visibility*(1.-nose);
        // Slightly raised, reflective tear film along the lower lid seam.
        vec2 lid=vec2(abs(faceUV.x*2048.-666.67),faceUV.y*2048.);
        float arc=clamp((lid.x-129.)/44.,-1.,1.);
        float margin=(lid.y-448.+7.*arc*arc);
        float tear=(1.-smoothstep(.65,1.,abs(arc)))*exp(-margin*margin*.34);
        reflectedLight.directSpecular+=tear*vec3(.075,.054,.047)*(.8+.55*sin(lid.x*.51));
        float foldShadow=1.-smoothstep(0.,3.8,abs(margin-3.));
        reflectedLight.indirectDiffuse*=1.-.24*foldShadow*(1.-abs(arc));
        float seal=1.-smoothstep(.0,.004,abs(faceUV.y-.37));
        reflectedLight.indirectDiffuse*=1.-.55*seal*lips;
      `
        );
  };
  return { expression, dispose: () => detail.dispose() };
}

export function shadeEye(material: MeshStandardMaterial, iris: Texture, id: PortraitId) {
  iris.colorSpace = SRGBColorSpace;
  material.normalMap = null;
  material.roughness = 0.11;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.irisMap = { value: iris };
    shader.uniforms.irisTint = {
      value: id === "mira" ? [0.55, 0.69, 0.58] : id === "elias" ? [0.47, 0.54, 0.39] : [0.3, 0.26, 0.23]
    };
    shader.fragmentShader = "uniform sampler2D irisMap;uniform vec3 irisTint;\n" + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <map_fragment>",
        `
      #include <map_fragment>
      vec2 center=vec2(vMapUv.x<.3?.142:.5094,.0574);
      vec2 uv=(vMapUv-center)/.0169;
      float radius=length(uv);
      float iris=1.-smoothstep(.93,1.01,radius);
      // Shade the limbus and pupil independently of the wet corneal reflection.
      float rim=smoothstep(.73,.97,radius);
      float pupil=smoothstep(.345,.406,radius);
      vec3 pigment=texture2D(irisMap,vec2(.5)+uv*.466).rgb*irisTint;
      pigment=mix(vec3(.002,.001,.001),pigment*(1.-.86*rim),pupil);
      pigment*=.88+.67*uv.y;
      vec3 sclera=diffuseColor.rgb*vec3(.92,.98,1.04);
      // The diffuse atlas also contains photographed catchlights. Suppress
      // those in the iris so highlights can move with the lighting.
      sclera=mix(vec3(.51,.42,.365),sclera,smoothstep(.96,1.24,radius));
      diffuseColor.rgb=mix(sclera,pigment,iris);
      // Shade the sclera inside the socket, including the lateral corners.
      float socket=1.-smoothstep(.68,2.18,length(uv*vec2(.98,1.3)));
      float lidShadow=smoothstep(-.64,.18,uv.y-.16*uv.x*uv.x);
      diffuseColor.rgb*=mix(.54,.96,socket)*mix(.28,1.,lidShadow);
      diffuseColor.rgb+=vec3(.023,.011,.008)*(1.-socket);
    `
      )
      .replace(
        "#include <aomap_fragment>",
        `
      #include <aomap_fragment>
      reflectedLight.directSpecular *= .24;
      reflectedLight.indirectSpecular *= .78;
      vec2 glint=uv-vec2(-.36,-.19)-.27*normalize(vViewPosition).xy;
      float highlight=1.-smoothstep(.041,.15,length(glint));
      highlight+=.25*(1.-smoothstep(.018,.081,length(glint-vec2(.17,.01))));
      reflectedLight.directSpecular+=vec3(.91,.88,.81)*highlight;
      vec3 glintDir=normalize(mat3(viewMatrix)*vec3(-.54,.48,1.));
      vec3 halfV=normalize(glintDir+normalize(vViewPosition));
      reflectedLight.directSpecular+=vec3(.26,.24,.21)*pow(max(0.,dot(normal,halfV)),570.);
      reflectedLight.directSpecular+=vec3(.016,.012,.008)*smoothstep(.22,.6,uv.y)*iris;
      reflectedLight.indirectDiffuse *= .79;
    `
      );
  };
}

// Both dental meshes include soft tissue. The rear of the mouth gets only
// the small amount of light that can enter through the lips.
export function shadeMouth(material: MeshStandardMaterial, bounds: Box3) {
  material.roughness = 0.43;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.depthRange = { value: [bounds.min.z, bounds.max.z] };
    shader.vertexShader =
      "varying float vDepth; uniform vec2 depthRange;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n vDepth=(position.z-depthRange.x)/(depthRange.y-depthRange.x);"
      );
    shader.fragmentShader =
      "varying float vDepth;\n" +
      shader.fragmentShader.replace(
        "#include <aomap_fragment>",
        `
      #include <aomap_fragment>
      float exposure=smoothstep(.64,1.,vDepth);
      float light=.042+.56*pow(exposure,2.);
      reflectedLight.indirectDiffuse*=light;
      reflectedLight.directDiffuse*=light;
      reflectedLight.indirectSpecular*=light*.3;
      reflectedLight.directSpecular*=light*.45;
    `
      );
  };
}
