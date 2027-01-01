import * as T from "three";
import type { BloodPigment } from "../enemyWounds";

// Where blood has landed on the small things of the land. It is a map seen
// from above that repeats every `span` metres, so that it never has to be
// moved. It is drawn on only when blood lands. Red is how thickly red blood lies,
// green the same for ichor, blue when the last of it came, and alpha how much there is
// in all, which grows with every drop.
const span = 36, size = 1440, chunk = 3, chunks = span / chunk, most = 400;
const wrap = (n: number, by: number) => ((n % by) + by) % by;
export const goreShader = /* glsl */`
uniform sampler2D bloodMap;
uniform float bloodShow;
vec4 bloodAt(vec2 p){return bloodShow>0. ? texture2D(bloodMap,p/${span}.)*vec4(bloodShow,bloodShow,1.,bloodShow) : vec4(0.);}
float bloodWet(vec4 blood,float now){return 1.-smoothstep(1.5,16.,now-blood.b);}
vec3 bloodTone(vec4 blood,float wet){
  return blood.g>blood.r ? mix(vec3(.003,.050,.046),vec3(.006,.20,.18),.25+.75*wet) : mix(vec3(.020,.0030,.0026),vec3(.088,.0012,.0030),wet);
}
`;

export class Gore {
  readonly uniforms;
  private readonly target = new T.WebGLRenderTarget(size, size, { type: T.HalfFloatType, depthBuffer: false, wrapS: T.RepeatWrapping, wrapT: T.RepeatWrapping, magFilter: T.LinearFilter, minFilter: T.LinearFilter });
  private readonly scene = new T.Scene();
  private readonly camera = new T.Camera();
  private readonly spot = new T.InstancedBufferAttribute(new Float32Array(4 * most), 4).setUsage(T.DynamicDrawUsage);
  private readonly load = new T.InstancedBufferAttribute(new Float32Array(4 * most), 4).setUsage(T.DynamicDrawUsage);
  private readonly mesh: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
  // Which part of the world each square of the map shows, where there is blood.
  private readonly owner = new Map<number, readonly [number, number]>();
  private readonly gone = new Set<number>();
  private count = 0;
  private blank = true;
  constructor() {
    this.uniforms = { bloodMap: { value: this.target.texture }, bloodShow: { value: 1 } };
    const geometry = new T.InstancedBufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    geometry.setAttribute("spot", this.spot); geometry.setAttribute("load", this.load);
    // The thickest and the latest win, while the whole amount adds up.
    this.mesh = new T.Mesh(geometry, new T.ShaderMaterial({ name: "Blood on small things", depthTest: false, depthWrite: false, side: T.DoubleSide,
      blending: T.CustomBlending, blendEquation: T.MaxEquation, blendSrc: T.OneFactor, blendDst: T.OneFactor, blendEquationAlpha: T.AddEquation, blendSrcAlpha: T.OneFactor, blendDstAlpha: T.OneFactor,
      vertexShader: /* glsl */`
      attribute vec4 spot; // place on the map, width, and how much longer it is
      attribute vec4 load; // amount, ichor, time, direction
      varying vec2 at;
      varying vec3 what;
      void main(){
        at=position.xy;
        what=load.xyz;
        float c=cos(load.w), s=sin(load.w);
        vec2 q=position.xy*spot.z*vec2(1.,spot.w);
        gl_Position=vec4((spot.xy+vec2(c*q.x+s*q.y,-s*q.x+c*q.y))*${2 / span}-1.,0.,1.);
      }`,
      fragmentShader: /* glsl */`
      varying vec2 at;
      varying vec3 what;
      void main(){
        float thick=1.-dot(at,at);
        if(thick<=0.)discard;
        thick=what.x*min(1.,1.6*thick);
        gl_FragColor=vec4(thick*(1.-what.y),thick*what.y,what.z,.45*thick);
      }` }));
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }
  private slot(i: number, j: number) { return wrap(i, chunks) + chunks * wrap(j, chunks); }
  // `long` is how many times longer than wide it is, along `yaw`.
  add(x: number, z: number, radius: number, amount: number, pigment: BloodPigment = "red", now = 0, long = 1, yaw = 0) {
    // Nothing is finer than the map can show.
    radius = Math.max(.019, radius);
    const reach = radius * long;
    // It shows again on the other side where it crosses the edge of the map.
    const u = wrap(x, span), v = wrap(z, span);
    for (const du of [0, span, -span]) for (const dv of [0, span, -span]) {
      const a = u + du, b = v + dv;
      if (this.count === most || a < -reach || a > span + reach || b < -reach || b > span + reach) continue;
      this.spot.setXYZW(this.count, a, b, radius, long);
      this.load.setXYZW(this.count++, amount, Number(pigment === "teal"), now, yaw);
    }
    for (let j = Math.floor((z - reach) / chunk); j <= Math.floor((z + reach) / chunk); j++) for (let i = Math.floor((x - reach) / chunk); i <= Math.floor((x + reach) / chunk); i++) {
      const slot = this.slot(i, j), old = this.owner.get(slot);
      if (old && (old[0] !== i || old[1] !== j)) this.gone.add(slot);
      this.owner.set(slot, [i, j]);
    }
  }
  clear() { this.owner.clear(); this.gone.clear(); this.count = 0; this.blank = true; }
  fade(amount: number) {
    if (amount === 1 && this.uniforms.bloodShow.value > 0) this.clear();
    this.uniforms.bloodShow.value = 1 - amount;
  }
  // What is too far behind is forgotten, before it could turn up ahead.
  update(renderer: T.WebGLRenderer, x: number, z: number) {
    for (const [slot, [i, j]] of this.owner) {
      if (Math.max(Math.abs((i + .5) * chunk - x), Math.abs((j + .5) * chunk - z)) < span / 2 - chunk) continue;
      this.owner.delete(slot); this.gone.add(slot);
    }
    if (!this.count && !this.gone.size && !this.blank) return;
    const { target } = this, was = renderer.getRenderTarget(), color = renderer.getClearColor(paper), alpha = renderer.getClearAlpha(), auto = renderer.autoClear, square = size / chunks;
    renderer.setClearColor(0, 0);
    renderer.autoClear = false;
    if (this.blank) { target.scissorTest = false; renderer.setRenderTarget(target); renderer.clear(true, false, false); }
    else for (const slot of this.gone) {
      target.scissorTest = true;
      target.scissor.set(slot % chunks * square, Math.floor(slot / chunks) * square, square, square);
      renderer.setRenderTarget(target);
      renderer.clear(true, false, false);
    }
    target.scissorTest = false;
    // The first time nothing may have landed yet, but the shader gets ready.
    if (this.count || this.blank) {
      this.mesh.geometry.instanceCount = Math.max(1, this.count);
      if (!this.count) this.load.setXYZW(0, 0, 0, 0, 0);
      this.spot.needsUpdate = this.load.needsUpdate = true;
      renderer.setRenderTarget(target);
      renderer.render(this.scene, this.camera);
    }
    this.blank = false; this.count = 0; this.gone.clear();
    renderer.setRenderTarget(was);
    renderer.setClearColor(color, alpha);
    renderer.autoClear = auto;
  }
  dispose() { this.target.dispose(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
const paper = new T.Color();
