import * as THREE from "three";
import { cloud, setSplatBrazierLights, type Splat } from "./splats";

export const groundY = -0.035;

type Triple = [number, number, number];
type Obstacle = { x: number; z: number; radius: number };

function randomFor(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let v = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

const noise = `
float hash(vec2 p) {
  vec3 a = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973));
  a += dot(a,a.yzx+33.33);
  return fract((a.x+a.y)*a.z);
}
float n(vec2 p) {
  vec2 i=floor(p), f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
             mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);
}
float fb(vec2 p) {
  return n(p)*.55+n(p*2.06+4.)*.28+n(p*4.31+13.)*.13+n(p*8.73)*.04;
}
`;

const skyVertex = `
varying vec3 direction;
void main() {
  direction=position;
  vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
  gl_Position=clip.xyww;
}`;

function skyMaterial(seed: number) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { seedOffset: { value: (seed >>> 0) % 881 } },
    vertexShader: skyVertex,
    fragmentShader: `
      varying vec3 direction;
      uniform float seedOffset;
      ${noise}
      void main() {
        vec3 d=normalize(direction);
        vec3 sun=normalize(vec3(.30,.20,-1.));
        float dist=length(d-sun);
        vec2 dome=d.xz/(max(d.y,-.08)+.26);
        vec2 coord=dome*1.35+seedOffset*.067;
        float billow=fb(coord+vec2(fb(coord*.7),0.));
        float veil=smoothstep(.28,.74,billow);
        float glow=exp(-dist*4.);
        vec3 sky=mix(vec3(.042,.046,.064),vec3(.275,.147,.112),exp(-abs(d.y-.05)*4.));
        sky+=vec3(.79,.36,.135)*glow*.71;
        sky=mix(sky,vec3(.041,.032,.042)+glow*vec3(.26,.115,.063),veil*.89);
        vec3 delta=d-sun;
        float angle=atan(delta.y,delta.x);
        float loop=.056;
        float w=.0035+.003*n(vec2(angle*9.,12.));
        float outer=max(0.,dist-loop);
        float shafts=.61+.39*fb(vec2(12.*cos(angle),12.*sin(angle)));
        sky+=vec3(1.1,.54,.235)*(exp(-outer*85.)*.67+exp(-outer*24.)*.22)*shafts;
        sky=mix(vec3(.013,.012,.020),sky,smoothstep(loop-.003,loop+.001,dist));
        sky+=vec3(1.,.77,.50)*exp(-abs(dist-loop)/w)*1.10;
        sky*=1.-smoothstep(.51,.77,billow)*.44;
        gl_FragColor=vec4(sky,1.);
        #include <colorspace_fragment>
      }`,
  });
}

function groundMaterial(seed: number, fires: THREE.Vector2[]) {
  return new THREE.ShaderMaterial({
    uniforms: {
      fireTime: { value: 0 },
      seedOffset: { value: (seed >>> 0) % 173 },
      fires: { value: fires.map((f) => f.clone()) },
      tileOffset: { value: new THREE.Vector2() },
      abbeyOffset: { value: new THREE.Vector2() },
    },
    vertexShader: `
      varying vec2 ground;
      void main() {
        ground=vec2(position.x,-position.y);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `
      uniform float seedOffset;
      uniform vec2 fires[4];
      uniform float fireTime;
      uniform vec2 tileOffset;
      uniform vec2 abbeyOffset;
      varying vec2 ground;
      ${noise}
      void main() {
        vec2 p=mod(ground+tileOffset+6144.,12288.)-6144.;
        vec2 offset=vec2(seedOffset*.17);
        float broad=fb(p*.19+offset);
        float chip=n(p*13.7+offset);
        float grit=hash(floor(p*46.));
        vec2 distorted=p+vec2(n(p*2.3),n(-p*2.1))*.061;
        vec2 course=distorted*vec2(.78,1.37);
        course.x+=hash(vec2(floor(course.y),3.))*.84;
        vec2 cell=floor(course), f=fract(course);
        float tile=hash(cell);
        float bevel=.030+chip*.029;
        float corner=min(min(f.x+f.y,2.-f.x-f.y),min(f.x+1.-f.y,1.-f.x+f.y));
        float seam=min(min(min(f.x,1.-f.x),min(f.y,1.-f.y)),corner-.071-.048*tile);
        float face=smoothstep(-.007,bevel,seam);
        float lip=(1.-smoothstep(0.,bevel*1.6,abs(seam-bevel)))*(.38+chip*.62);
        float split=abs(f.x-.15-tile*.35-f.y*(tile-.36)*1.4-(chip-.5)*.031);
        float crack=(1.-smoothstep(.001,.019,split))*smoothstep(.5,.81,tile)*smoothstep(.1,.45,f.y);
        float dust=smoothstep(.43,.73,broad+(chip-.5)*.12);
        float veins=n(vec2(p.x*1.4+p.y*6.7,p.y*.88)+tile*8.);
        vec3 slate=mix(vec3(.042,.042,.051),vec3(.139,.126,.119),.47*tile+.27*chip+.26*veins);
        slate*=.53+face*.47;
        slate+=vec3(.042,.037,.030)*lip*step(f.x+f.y,1.04);
        slate*=1.-crack*.57;
        vec3 earth=mix(vec3(.048,.036,.033),vec3(.13,.103,.076),.49*chip+.22*grit+.29*broad);
        vec3 shale=mix(slate,earth,dust);
        shale+=vec3(.061,.060,.060)*smoothstep(.92,.98,grit)*smoothstep(.5,.76,chip);
        float radius=length(ground+abbeyOffset);
        float rim=min(abs(radius-8.1),abs(radius-8.38));
        shale+=vec3(.062,.043,.025)*(1.-smoothstep(.010,.052,rim))*(1.-dust);
        for(int i=0;i<4;i++) {
          float dist=length(ground-fires[i]);
          float flicker=.96+.053*sin(fireTime*7.+float(i)*3.)+.025*sin(fireTime*16.2+float(i));
          float spill=exp(-dist*.42)*flicker;
          shale+=vec3(.72,.173,.026)*spill*(.44+.53*face+.24*chip);
          shale+=vec3(.28,.112,.035)*lip*spill*(1.-dust);
        }
        gl_FragColor=vec4(shale,1.);
        #include <colorspace_fragment>
      }`,
  });
}

function painter(fixed: Splat[], rng: () => number) {
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  function tint(base: string, by: number) {
    return color.set(base).multiplyScalar(by).getHex();
  }
  function splat(
    p: Triple,
    s: Triple,
    c: THREE.ColorRepresentation,
    q?: THREE.Quaternion,
  ) {
    fixed.push({ p, s, c, q });
  }
  function limb(
    start: THREE.Vector3,
    end: THREE.Vector3,
    w: number,
    depth: number,
    c: number,
  ) {
    const d = end.clone().sub(start);
    const q = new THREE.Quaternion().setFromUnitVectors(
      up,
      d.clone().normalize(),
    );
    const mid = start.clone().lerp(end, 0.5);
    splat([mid.x, mid.y, mid.z], [w, d.length() * 0.54, depth], c, q);
  }
  function stone(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw: number,
    shade = 1,
  ) {
    const q = new THREE.Quaternion().setFromAxisAngle(up, yaw);
    const brightness = (0.63 + 0.42 * rng()) * shade;
    const tone = rng() < 0.16 ? "#74665d" : "#666162";
    // Broken corners and overlapping stone faces give a course a squared profile.
    for (const side of [-1, 1])
      for (const end of [-1, 1]) {
        const dx = w * 0.43 * side,
          dz = d * 0.4 * end;
        const px = x + dx * Math.cos(yaw) + dz * Math.sin(yaw);
        const pz = z - dx * Math.sin(yaw) + dz * Math.cos(yaw);
        splat(
          [px, y, pz],
          [w * 0.64, h * (0.89 + 0.11 * rng()), d * 0.69],
          tint(tone, brightness * (0.91 + 0.16 * rng())),
          q,
        );
      }
  }
  function pier(x: number, z: number, height: number, w: number, yaw: number) {
    const courses = Math.max(3, Math.ceil(height / 0.44));
    for (let i = 0; i < courses; i++) {
      const h = height / courses;
      const trim = i === 0 || i === 1 || i === courses - 1 || i % 9 === 0;
      const width = w * (trim ? 1.22 : 1);
      stone(
        x + (rng() - 0.5) * 0.07,
        (i + 0.48) * h,
        z + (rng() - 0.5) * 0.07,
        width,
        h * 0.65,
        width * 0.74,
        yaw,
      );
    }
    for (const sign of [-1, 1]) {
      const dx = Math.cos(yaw) * sign * w * 0.59;
      const dz = -Math.sin(yaw) * sign * w * 0.59;
      splat(
        [x + dx, height * 0.49, z + dz],
        [w * 0.14, height * 0.48, w * 0.18],
        tint("#a29381", 0.5),
      );
    }
  }
  // A pointed arch uses two masonry ribs whose curvature changes at the crown.
  function arch(
    x: number,
    z: number,
    span: number,
    spring: number,
    rise: number,
    yaw: number,
    broken = false,
  ) {
    const axis = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const normal = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const loc = (u: number, y: number, off = 0) =>
      new THREE.Vector3(
        x + axis.x * u + normal.x * off,
        y,
        z + axis.z * u + normal.z * off,
      );
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 10; i++) {
        if (broken && sign === 1 && i > 3) break;
        const point = (k: number) => {
          const t = k / 10;
          return loc(
            sign * span * 0.5 * (1 - t * t),
            spring + rise * (1.26 * t - 0.26 * t * t),
          );
        };
        const a = point(i),
          b = point(i + 1);
        limb(a, b, 0.29, 0.36, tint("#827570", 0.72 + rng() * 0.36));
        a.addScaledVector(normal, 0.23);
        b.addScaledVector(normal, 0.23);
        limb(a, b, 0.095, 0.13, tint("#aa9988", 0.7 + rng() * 0.2));
      }
    }
  }

  function tree(x: number, z: number, h: number) {
    const trunk = new THREE.Vector3(x, 0, z);
    function branch(
      a: THREE.Vector3,
      dir: THREE.Vector3,
      len: number,
      w: number,
      level: number,
    ) {
      const b = a.clone().addScaledVector(dir, len);
      limb(a, b, w, w * 0.73, tint("#554344", 0.68 + 0.34 * rng()));
      if (level === 0) return;
      const angle = rng() * Math.PI * 2;
      for (const sign of [-1, 1]) {
        const turn = 0.45 + rng() * 0.65;
        const next = dir
          .clone()
          .multiplyScalar(0.4)
          .add(
            new THREE.Vector3(
              Math.cos(angle) * turn * sign,
              0.35 + rng() * 0.5,
              Math.sin(angle) * turn * sign,
            ),
          )
          .normalize();
        branch(b, next, len * (0.63 + 0.16 * rng()), w * 0.59, level - 1);
      }
    }
    branch(
      trunk,
      new THREE.Vector3(
        (rng() - 0.5) * 0.3,
        1,
        (rng() - 0.5) * 0.25,
      ).normalize(),
      h * 0.42,
      h * 0.068,
      4,
    );
  }
  return { tint, splat, limb, stone, pier, arch, tree };
}

const chunkSize = 48;
const chunkIndex = (v: number) => Math.floor(v / chunkSize + 0.5);
type Landmark = {
  kind: "tree" | "pier" | "grave" | "spire";
  x: number;
  z: number;
  h: number;
  w: number;
  yaw: number;
};
type Layout = {
  seed: number;
  props: Landmark[];
  arches: { x: number; z: number; span: number; h: number; yaw: number }[];
  obstacles: Obstacle[];
};

function layoutFor(seed: number, cx: number, cz: number): Layout {
  // Hash the complete signed indices, including bits beyond the 32-bit range.
  let hash = seed;
  for (const c of cx + "," + cz)
    hash = Math.imul(hash ^ c.charCodeAt(0), 16777619);
  const rng = randomFor(hash),
    props: Landmark[] = [],
    arches: Layout["arches"] = [];
  function add(
    kind: Landmark["kind"],
    x: number,
    z: number,
    h: number,
    w: number,
    yaw: number,
  ) {
    props.push({ kind, x, z, h, w, yaw });
  }
  const zone = Math.floor(rng() * 4);
  const yaw = rng() * Math.PI;
  const x = (rng() - 0.5) * 16,
    z = (rng() - 0.5) * 16;
  if (zone === 0) {
    // Isolated chapel windows, aligned on a ruined cloister.
    const span = 3.8 + rng() * 2,
      h = 3.8 + rng() * 2;
    for (let i = -1; i <= 1; i++) {
      add(
        "pier",
        x + Math.cos(yaw) * i * span,
        z - Math.sin(yaw) * i * span,
        h,
        0.67,
        yaw,
      );
      if (i < 1)
        arches.push({
          x: x + Math.cos(yaw) * (i + 0.5) * span,
          z: z - Math.sin(yaw) * (i + 0.5) * span,
          span,
          h,
          yaw,
        });
    }
  } else if (zone === 1) {
    // A broken burial ground, with a few readable rows left among the rubble.
    for (let i = 0; i < 14; i++) {
      if (rng() < 0.18) continue;
      const u = ((i % 5) - 2) * 2.15,
        v = (Math.floor(i / 5) - 1) * 2.8;
      add(
        "grave",
        x + u * Math.cos(yaw) + v * Math.sin(yaw),
        z - u * Math.sin(yaw) + v * Math.cos(yaw),
        0.6 + rng() * 0.57,
        0.35 + rng() * 0.2,
        yaw,
      );
    }
  } else if (zone === 2) {
    add("spire", x, z, 5 + rng() * 6, 1.18 + rng() * 0.62, yaw);
    for (let i = 0; i < 3; i++)
      add(
        "pier",
        x + (rng() - 0.5) * 12,
        z + (rng() - 0.5) * 12,
        1 + rng() * 3,
        0.44 + rng() * 0.36,
        yaw,
      );
  }
  const count = zone === 3 ? 17 : 6;
  for (let i = 0; i < count; i++) {
    const px = (rng() - 0.5) * 43,
      pz = (rng() - 0.5) * 43,
      h = 2.7 + rng() * 5;
    add("tree", px, pz, h, h * 0.065, 0);
  }
  for (let i = 0; i < 6; i++) {
    add(
      "pier",
      (rng() - 0.5) * 43,
      (rng() - 0.5) * 43,
      0.38 + rng() ** 2 * 2.2,
      0.26 + rng() * 0.34,
      rng() * Math.PI,
    );
  }
  return {
    seed: hash,
    props,
    arches,
    obstacles: props.map((p) => ({ x: p.x, z: p.z, radius: p.w * 1.05 })),
  };
}

// Bake static eclipse shadows from the same oriented ellipsoids used to draw
// the ruins. A projection onto the floor preserves arch openings and branches.
function masonry(splats: Splat[]) {
  const mesh = cloud(splats),
    resolution = 192,
    extent = 88;
  const pixels = new Uint8Array(resolution * resolution);
  const axes = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const scale = resolution / extent;
  for (const { p, s, q } of splats) {
    if (p[1] < 0.09 || Math.max(...s) < 0.08) continue;
    let xx = 0.03 + p[1] * 0.009,
      xz = 0,
      zz = xx;
    for (let k = 0; k < 3; k++) {
      const v = axes[k].set(0, 0, 0).setComponent(k, s[k]);
      if (q) v.applyQuaternion(q);
      const x = v.x - v.y * 0.75,
        z = v.z + v.y * 1.85;
      xx += x * x;
      xz += x * z;
      zz += z * z;
    }
    const det = xx * zz - xz * xz;
    const x = (p[0] - p[1] * 0.75) * scale + resolution * 0.5;
    const z = (p[2] + p[1] * 1.85) * scale + resolution * 0.5;
    const rx = Math.sqrt(xx) * scale * 1.4,
      rz = Math.sqrt(zz) * scale * 1.4;
    const weight = 1 / (det * scale * scale);
    for (
      let j = Math.max(0, Math.floor(z - rz));
      j <= Math.min(resolution - 1, Math.ceil(z + rz));
      j++
    ) {
      for (
        let i = Math.max(0, Math.floor(x - rx));
        i <= Math.min(resolution - 1, Math.ceil(x + rx));
        i++
      ) {
        const dx = i + 0.5 - x,
          dz = j + 0.5 - z;
        const rr = (zz * dx * dx - 2 * xz * dx * dz + xx * dz * dz) * weight;
        const darkness =
          Math.max(0, Math.min(1, (1.9 - rr) * 0.91)) *
          (0.86 + 0.14 / (1 + p[1])) *
          255;
        const index = j * resolution + i;
        if (darkness > pixels[index]) pixels[index] = darkness;
      }
    }
  }
  const texture = new THREE.DataTexture(
    pixels,
    resolution,
    resolution,
    THREE.RedFormat,
  );
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(extent, extent),
    new THREE.ShaderMaterial({
      uniforms: { mask: { value: texture } },
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 coord;void main(){coord=vec2(uv.x,1.-uv.y); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `uniform sampler2D mask;varying vec2 coord;void main(){
      float a=texture2D(mask,coord).r;
      if(a<.004) discard;
      gl_FragColor=vec4(.031,.026,.044,.55*a);
    }`,
    }),
  );
  shadow.material.addEventListener("dispose", () => texture.dispose());
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -0.027;
  shadow.renderOrder = -1;
  mesh.add(shadow);
  return mesh;
}

function release(root: THREE.Object3D) {
  root.traverse((object) => {
    if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
      object.geometry.dispose();
      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      for (const m of materials) m.dispose();
    }
  });
}

function firelight(phase: number) {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 }, phase: { value: phase * 6.13 } },
    vertexShader: `varying vec2 coord;void main(){
      coord=uv;vec4 view=modelViewMatrix*vec4(0.,0.,0.,1.);
      view.xy+=vec2(position.x*1.95,(position.y+.5)*1.85-.25);
      gl_Position=projectionMatrix*view;
    }`,
    fragmentShader: `
      uniform float time,phase;varying vec2 coord;
      ${noise}
      void main(){
        vec2 p=vec2((coord.x-.5)*2.,coord.y);
        float t=time*1.8+phase;
        float y=clamp((p.y-.12)/.76,0.,1.);
        float swirl=n(vec2(p.x*5.,p.y*5.-t*2.))-.5;
        float center=.12*sin(y*8.-t)*y+.15*y+swirl*(.08+.28*y);
        float width=.28*pow(1.-y,.62);
        float down=smoothstep(.04,.19,p.y);
        float fire=(1.-smoothstep(width*.42,width+.08,abs(p.x-center)))*down;
        fire*=1.-smoothstep(.64,.91+swirl*.15,p.y);
        float glow=exp(-length(vec2(p.x*2.4,(p.y-.25)*3.2))*4.);
        float spark=0.;
        for(int k=0;k<4;k++){
          float f=float(k),r=fract(time*(.53+f*.08)+f*.249+phase);
          vec2 pos=vec2(.19*sin(phase+f*42.+r*4.)+r*.23,.33+r*.62);
          spark+=exp(-length((p-pos)*vec2(135.,103.)))*(1.-r);
        }
        vec3 light=vec3(1.,.16,.015)*(.50*glow+fire*.84);
        light+=vec3(1.,.63,.18)*pow(fire,4.)*(1.-y*.68);
        light+=vec3(1.,.79,.36)*spark;
        gl_FragColor=vec4(light,1.);
        #include <colorspace_fragment>
      }`,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
}

function drawChunk(layout: Layout) {
  const fixed: Splat[] = [],
    rng = randomFor(layout.seed ^ 0x5131f9);
  const { tint, splat, stone, pier, arch, tree } = painter(fixed, rng);
  for (const p of layout.props) {
    if (p.kind === "tree") tree(p.x, p.z, p.h);
    else if (p.kind === "grave") {
      stone(p.x, p.h * 0.48, p.z, p.w, p.h * 0.56, 0.18, p.yaw);
      stone(p.x, 0.12, p.z, p.w * 1.2, 0.14, 0.38, p.yaw);
    } else if (p.kind === "spire") {
      pier(p.x, p.z, p.h * 0.56, p.w, p.yaw);
      for (let k = 0; k < 8; k++) {
        const width = p.w * (1 - k * 0.12);
        stone(
          p.x,
          p.h * (0.55 + k * 0.06),
          p.z,
          width,
          p.h * 0.049,
          width,
          p.yaw,
        );
      }
    } else pier(p.x, p.z, p.h, p.w, p.yaw);
  }
  for (const a of layout.arches)
    arch(a.x, a.z, a.span, a.h, a.span * 0.55, a.yaw, rng() < 0.4);
  return masonry(fixed);
}

export function createWorld(scene: THREE.Scene, seed: number) {
  const rng = randomFor(seed);
  const root = new THREE.Group();
  scene.add(root);
  const abbey = new THREE.Group();
  root.add(abbey);
  const fixed: Splat[] = [];
  const obstacles: Obstacle[] = [];
  const matSeed = skyMaterial(seed);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 14), matSeed);
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  root.add(sky);

  const fires = [
    new THREE.Vector2(-8, -7),
    new THREE.Vector2(8, -6),
    new THREE.Vector2(-11, 5),
    new THREE.Vector2(10, 8),
  ];
  setSplatBrazierLights(fires, 1.55);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(440, 440),
    groundMaterial(seed, fires),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = groundY;
  ground.renderOrder = -80;
  root.add(ground);

  const {
    tint,
    splat,
    limb,
    stone,
    pier: drawPier,
    arch,
    tree,
  } = painter(fixed, rng);
  function pier(x: number, z: number, h: number, w: number, yaw: number) {
    drawPier(x, z, h, w, yaw);
    obstacles.push({ x, z, radius: w * 1.05 });
  }
  // Beyond the ruined nave, layers of pinnacles break up the horizon.
  for (let i = 0; i < 128; i++) {
    const a = (i / 128) * Math.PI * 2;
    const dist = 36 + rng() * 18;
    const h = 1.4 + rng() ** 3 * 12;
    const x = Math.cos(a) * dist,
      z = Math.sin(a) * dist;
    const w = 0.8 + rng() * 1.7;
    splat(
      [x, h * 0.39, z],
      [w, h * 0.56, w * 0.8],
      tint("#514952", 0.62 + rng() * 0.34),
    );
    for (let k = 0; k < 4; k++)
      splat(
        [x, h * (0.72 + k * 0.09), z],
        [w * (0.55 - k * 0.13), h * 0.14, w * (0.55 - k * 0.13)],
        "#514751",
      );
  }

  // A distant silhouette follows the viewer like a cylindrical sky layer.
  const skyline = cloud(fixed.splice(0));
  skyline.scale.set(2.6, 2.15, 2.6);
  root.add(skyline);

  // The apse has a tall central lancet flanked by lower ruined windows.
  for (const sign of [-1, 1]) {
    pier(sign * 3.0, -19, 6.9, 0.83, 0);
    pier(sign * 7.4, -18.3, 5.3, 0.86, 0);
    arch(sign * 5.2, -18.65, 4.4, 4.95, 3.0, 0, sign === -1);
    for (let i = 0; i < 9; i++) {
      const y = 5.6 + i * 0.51;
      stone(sign * 7.4, y, -18.3, 0.71 - i * 0.067, 0.34, 0.64 - i * 0.055, 0);
    }
  }
  arch(0, -19, 6, 6.86, 4.25, 0);
  arch(0, -19.02, 5.35, 6.83, 3.7, 0);
  for (const x of [-1.6, 0, 1.6]) {
    const height = x === 0 ? 10.13 : 8.73;
    splat([x, height * 0.53, -19], [0.096, height * 0.46, 0.14], "#6a6062");
    obstacles.push({ x, z: -19, radius: 0.15 });
  }
  for (const side of [-1, 1]) {
    const x = side * (13.2 + rng());
    for (let i = 0; i < 7; i++) {
      const z = -15 + i * 5.1;
      const intact = rng() > 0.26;
      const h = intact ? 4.1 + rng() * 0.7 : 1.1 + rng() * 1.9;
      pier(x, z, h, 0.84, Math.PI * 0.5);
      if (i < 6 && intact)
        arch(x, z + 2.55, 5.1, h - 0.12, 2.7, Math.PI * 0.5, rng() < 0.57);
    }
  }
  for (let i = 0; i < 35; i++) {
    const a = rng() * Math.PI * 2;
    const dist = 17 + rng() * 5.2;
    const x = Math.cos(a) * dist,
      z = Math.sin(a) * dist,
      h = 2.8 + 4.8 * rng();
    tree(x, z, h);
    obstacles.push({ x, z, radius: h * 0.065 });
  }
  for (let i = 0; i < 10; i++) {
    const a = rng() * Math.PI * 2;
    const dist = 9 + rng() * 6;
    const x = Math.cos(a) * dist,
      z = Math.sin(a) * dist;
    const h = 0.5 + rng() ** 1.8 * 1.65;
    pier(x, z, h, 0.34 + rng() * 0.3, rng() * Math.PI);
    for (let k = 0; k < 5; k++) {
      const dx = (rng() - 0.5) * 2,
        dz = (rng() - 0.5) * 1.7;
      stone(
        x + dx,
        0.12,
        z + dz,
        0.19 + rng() * 0.27,
        0.1 + rng() * 0.11,
        0.2 + rng() * 0.12,
        rng() * Math.PI,
      );
    }
  }
  // Loose chips gather against standing masonry; the nave stays legible in combat.
  for (const o of obstacles) {
    for (let i = 0; i < 4; i++) {
      const a = rng() * Math.PI * 2,
        d = o.radius * (1 + rng() * 1.8);
      const size = 0.06 + rng() * 0.1;
      stone(
        o.x + Math.cos(a) * d,
        0.021,
        o.z + Math.sin(a) * d,
        size,
        0.035,
        size * (0.45 + rng() * 0.4),
        rng() * Math.PI,
        0.72,
      );
    }
  }
  for (let i = 0; i < 125; i++) {
    const a = rng() * Math.PI * 2,
      d = 7 + rng() * 15;
    const x = Math.cos(a) * d,
      z = Math.sin(a) * d;
    for (let k = 0; k < 5; k++) {
      const p = new THREE.Vector3(
        x + (rng() - 0.5) * 0.32,
        0.01,
        z + (rng() - 0.5) * 0.32,
      );
      limb(
        p,
        p
          .clone()
          .add(
            new THREE.Vector3(
              (rng() - 0.5) * 0.26,
              0.12 + rng() * 0.43,
              (rng() - 0.5) * 0.27,
            ),
          ),
        0.023,
        0.026,
        tint("#88735d", 0.52 + rng() * 0.35),
      );
    }
  }
  for (const fire of fires) {
    const { x, y: z } = fire;
    obstacles.push({ x, z, radius: 0.45 });
    pier(x, z, 1.1, 0.37, 0);
    stone(x, 1.04, z, 0.55, 0.19, 0.53, 0, 0.65);
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3;
      splat(
        [x + Math.cos(a) * 0.34, 1.3, z + Math.sin(a) * 0.34],
        [0.044, 0.24, 0.044],
        "#352f32",
      );
    }
  }
  const rock = masonry(fixed);
  abbey.add(rock);
  const fireParts = fires.map((p, i) => {
    const flame = firelight(i);
    flame.position.set(p.x, 1.3, p.y);
    abbey.add(flame);
    return flame;
  });
  const motes = new Float32Array(120 * 3);
  const velocities = new Float32Array(120);
  for (let i = 0; i < 120; i++) {
    motes[i * 3] = (rng() - 0.5) * 40;
    motes[i * 3 + 1] = rng() * 8;
    motes[i * 3 + 2] = (rng() - 0.5) * 40;
    velocities[i] = 0.11 + rng() * 0.18;
  }
  const ashGeometry = new THREE.BufferGeometry();
  ashGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(motes, 3).setUsage(THREE.DynamicDrawUsage),
  );
  const ash = new THREE.Points(
    ashGeometry,
    new THREE.PointsMaterial({
      color: 0xc7a08a,
      size: 0.026,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    }),
  );
  ash.frustumCulled = false;
  root.add(ash);
  const chunks = new Map<string, THREE.Mesh>();
  const layouts = new Map<string, Layout>();
  const key = (cx: number, cz: number) => cx + "," + cz;
  function lookup(cx: number, cz: number) {
    const name = key(cx, cz);
    let layout = layouts.get(name);
    if (!layout) {
      layout = layoutFor(seed, cx, cz);
      if (layouts.size >= 36) layouts.delete(layouts.keys().next().value!);
      layouts.set(name, layout);
    }
    return layout;
  }
  let centerX = NaN,
    centerZ = NaN;
  function stream(x: number, z: number) {
    const cx = chunkIndex(x),
      cz = chunkIndex(z);
    if (cx === centerX && cz === centerZ) return;
    centerX = cx;
    centerZ = cz;
    abbey.visible = Math.abs(cx) <= 1 && Math.abs(cz) <= 1;
    for (const [name, mesh] of chunks) {
      if (
        Math.abs(mesh.position.x / chunkSize - cx) <= 1 &&
        Math.abs(mesh.position.z / chunkSize - cz) <= 1
      )
        continue;
      root.remove(mesh);
      release(mesh);
      chunks.delete(name);
    }
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const xx = cx + dx,
          zz = cz + dz,
          name = key(xx, zz);
        if ((xx === 0 && zz === 0) || chunks.has(name)) continue;
        const mesh = drawChunk(lookup(xx, zz));
        mesh.position.set(xx * chunkSize, 0, zz * chunkSize);
        root.add(mesh);
        chunks.set(name, mesh);
      }
    const gx = cx * chunkSize,
      gz = cz * chunkSize;
    ground.position.set(gx, groundY, gz);
    const uniforms = ground.material.uniforms;
    uniforms.tileOffset.value.set(gx % 12288, gz % 12288);
    uniforms.abbeyOffset.value.set(gx, gz);
    for (let i = 0; i < fires.length; i++)
      uniforms.fires.value[i].set(fires[i].x - gx, fires[i].y - gz);
  }
  stream(0, 0);
  let age = 0;
  return {
    clear(x: number, z: number, r: number) {
      // Query nearby chunk layouts even if the renderer has not streamed them yet.
      for (let cz = chunkIndex(z - r); cz <= chunkIndex(z + r); cz++)
        for (let cx = chunkIndex(x - r); cx <= chunkIndex(x + r); cx++) {
          const localX = x - cx * chunkSize,
            localZ = z - cz * chunkSize;
          const items =
            cx === 0 && cz === 0 ? obstacles : lookup(cx, cz).obstacles;
          for (const o of items)
            if ((localX - o.x) ** 2 + (localZ - o.z) ** 2 < (o.radius + r) ** 2)
              return false;
        }
      return true;
    },
    update(dt: number, x: number, z: number) {
      stream(x, z);
      ash.position.set(x, 0, z);
      skyline.position.set(x, 0, z);
      age += dt;
      ground.material.uniforms.fireTime.value = age;
      for (const flame of fireParts) flame.material.uniforms.time.value = age;
      for (let i = 0; i < velocities.length; i++) {
        motes[i * 3] += dt * (velocities[i] + Math.sin(age + i) * 0.13);
        motes[i * 3 + 1] -= dt * velocities[i];
        if (motes[i * 3 + 1] < 0) motes[i * 3 + 1] = 8;
        if (motes[i * 3] > 20) motes[i * 3] = -20;
      }
      ashGeometry.attributes.position.needsUpdate = true;
    },
    dispose() {
      scene.remove(root);
      release(root);
    },
  };
}
