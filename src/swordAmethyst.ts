import * as T from "three";
import { greatsword } from "./greatsword";
import { cloud, type Splat } from "./splats";

// A through-set stone at the iron heel, clear of the two gripping hands.
export const amethystSeat = new T.Vector3(0, .286, 0);
export const amethystOnCloth = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2);
const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z);

// The blood that the stone has drunk, and how it climbs the sword: how far up it is,
// from the pommel to the point, and how much of it there is.
export type Drunk = { readonly value: T.Vector2 };
// The blade is a thread at the gameplay zoom. This is the light round it.
export function bladeGlow(drunk: Drunk, length: { value: number }) {
  const material = new T.ShaderMaterial({
    uniforms: { drunk, cuttingLength: length }, transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide,
    vertexShader: `
      uniform float cuttingLength;
      varying vec2 at;
      void main(){
        at=vec2(position.x*2.,position.y+.5);
        vec4 eye=modelViewMatrix*vec4(0.,mix(${greatsword.pommel},cuttingLength+${greatsword.heel},at.y),0.,1.);
        vec3 along=normalize(mat3(modelViewMatrix)*vec3(0.,1.,0.));
        eye.xyz+=normalize(cross(along,normalize(eye.xyz)))*at.x*.19;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: `
      uniform vec2 drunk;
      varying vec2 at;
      void main(){
        float there=smoothstep(drunk.x,drunk.x-.10,at.y)*smoothstep(0.,.03,at.y)*(1.-smoothstep(.93,1.,at.y));
        float crest=exp(-pow((at.y-drunk.x+.05)/.07,2.))*(1.-smoothstep(1.02,1.25,drunk.x));
        float glow=exp(-5.5*at.x*at.x)*(1.-smoothstep(.7,1.,abs(at.x)));
        gl_FragColor=vec4(.9,.008,.03,drunk.y*glow*(.50*there+.8*crest));
      }`,
  });
  const halo = new T.Mesh(new T.PlaneGeometry(1, 1, 1, 8), material);
  halo.renderOrder = 3;
  halo.frustumCulled = false;
  halo.name = "Blood in the blade";
  return halo;
}

function absorptionGlow(pulse:{value:number},blood:{value:number}) {
  // A soft, depth-tested glow keeps the small stone legible at the gameplay zoom.
  const material=new T.ShaderMaterial({
    uniforms:{pulse,blood}, transparent:true, depthWrite:false, blending:T.AdditiveBlending,
    vertexShader:`
      uniform float pulse,blood;
      varying vec2 offset;
      void main(){
        offset=position.xy*2.;
        vec4 eye=modelViewMatrix*vec4(0.,0.,0.,1.);
        eye.xy+=offset*mix(.40,.27,blood)*sqrt(pulse);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      uniform float pulse,blood;
      varying vec2 offset;
      void main(){
        float r2=dot(offset,offset);
        float glow=exp(-3.8*r2)*(1.-smoothstep(.65,1.,r2));
        gl_FragColor=vec4(mix(vec3(.49,.022,1.),vec3(.86,.006,.02),blood),pulse*glow);
      }`
  });
  const halo=new T.Mesh(new T.PlaneGeometry(),material);
  halo.renderOrder=3;
  return halo;
}

function amethystStone(pulse = { value: 0 }, gone = { value: 0 }, blood = { value: 0 }) {
  const samples: Splat[] = [];
  const sides = 8, axis = v(0, 1, 0);
  const colors = [0x7742ad, 0x43206b, 0x9455ca, 0x693296, 0xb680da, 0x512076, 0x8053b9, 0x4c296d];
  function ring(i: number, scale: number, depth: number, twist = 0) {
    const a = (i + twist) * 2 * Math.PI / sides;
    return v(.080 * scale * Math.cos(a), .105 * scale * Math.sin(a), depth);
  }
  function facet(a: T.Vector3, b: T.Vector3, c: T.Vector3, color: number) {
    // Each cut has one plane normal. Smaller, overlapping splats along the
    // rim keep its polygonal outline legible as the blade changes angle.
    const u = b.clone().sub(a).normalize();
    const n = u.clone().cross(c.clone().sub(a)).normalize();
    const tangent = n.clone().cross(u);
    const q = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(u, tangent, n));
    for (let row = 0; row < 6; row++) {
      const t = (row + .28) / 6, left = a.clone().lerp(c, t), right = b.clone().lerp(c, t);
      const columns = 6 - row;
      for (let j = 0; j < columns; j++) {
        const p = left.clone().lerp(right, (j + .5) / columns);
        samples.push({
          p: p.toArray(), q, s: [.80 * left.distanceTo(right) / columns,
          Math.max(.002, .14 * Math.abs(tangent.dot(c.clone().sub(a)))), .0018], c: color, rough: .14
        });
      }
    }
  }
  function silver(a: T.Vector3, b: T.Vector3, r: number) {
    const d = b.clone().sub(a);
    samples.push({
      p: a.clone().lerp(b, .5).toArray(), q: new T.Quaternion().setFromUnitVectors(axis, d.clone().normalize()),
      s: [r, .52 * d.length(), r], c: 0x887969, m: .73, rough: .36
    });
  }
  for (const side of [-1, 1]) for (let i = 0; i < sides; i++) {
    const j = (i + 1) % sides;
    const a = ring(i, 1, side * .021), b = ring(j, 1, side * .021);
    const crown = ring(i, .63, side * .065, .42), next = ring(j, .63, side * .065, .42);
    facet(a, b, crown, colors[i]); facet(b, next, crown, colors[(i + 3) % sides]);
    facet(crown, next, v(0, .009, side * .077), colors[(i + 5) % sides]);
    if (side === 1) {
      const lowerA = ring(i, 1, -.021), lowerB = ring(j, 1, -.021);
      facet(a, b, lowerA, 0x522969);
      facet(b, lowerB, lowerA, 0x633680);
    }
    silver(a, b, .005);
    if (i % 2 === 0) silver(ring(i, 1.045, side * .013), ring(i, .90, side * .037), .007);
  }
  const mesh = cloud(samples);
  mesh.name = "Sanguine amethyst";
  const mat = mesh.material as T.ShaderMaterial;
  mat.defines.SWORD_AMETHYST = 1;
  mat.uniforms.amethystPulse = pulse;
  mat.uniforms.amethystGone = gone;
  mat.uniforms.amethystBlood = blood;
  return mesh;
}

export function swordAmethyst(pulse: { value: number }, gone: { value: number }, blood: { value: number }) {
  const mount = new T.Group();
  const stone = amethystStone(pulse, gone, blood);
  stone.scale.setScalar(.5);
  mount.add(stone, absorptionGlow(pulse, blood));
  return mount;
}

export function displayAmethyst() {
  const group = new T.Group(), gem = amethystStone();
  gem.quaternion.copy(amethystOnCloth);
  group.add(gem);
  return group;
}
