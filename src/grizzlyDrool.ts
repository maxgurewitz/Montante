import * as T from "three";
import { cloudShader, cloudUniforms } from "./cloudLight";
import { dayNight, daylightShader } from "./dayNight";

// Spit that hangs from the jaws of the grizzly. A thread grows out of the lip
// under the weight of the bead at its end, swings when the head moves, and gets
// thinner until it parts. What was at the end falls, and the rest draws back.
// Between the big teeth it is strung from jaw to jaw, until the mouth opens too
// far. All of it is measured in metres in the world. The rules never look at it.
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const joints = 7, gravity = 9.8, mostDrops = 24, stringRows = joints + 3, dropRows = 5;

// Where it runs over the lower lip, on the head as it was carved, and how freely.
const lip: readonly (readonly [x: number, y: number, z: number, flow: number])[] = [
  [.012, -.252, -.480, 1], [-.050, -.254, -.470, .55], [.062, -.256, -.462, .75], [-.104, -.258, -.430, 1], [.112, -.258, -.418, .6], [-.140, -.252, -.345, .5], [.143, -.250, -.330, .85],
];
const webs = [-1, 1].map(side => ({ upper: v(side * .098, -.135, -.462), lower: v(side * .080, -.232, -.446) }));

const chance = (from: number, to: number) => from + (to - from) * Math.random();

class Thread {
  readonly points = Array.from({ length: joints }, () => v());
  readonly speeds = Array.from({ length: joints }, () => v());
  length = chance(.02, .5);
  limit = chance(.6, 1.5);
  rest = chance(0, 1.5);
  live = true;
  constructor(readonly flow: number) {}
  gather(at: T.Vector3) {
    for (const [i, p] of this.points.entries()) p.copy(at).y -= this.length * i / (joints - 1);
    for (const speed of this.speeds) speed.set(0, 0, 0);
  }
  // Less and less is left of it as it gets longer.
  get radius() { return .024 * Math.sqrt(.35 / (.35 + this.length)); }
  get bead() { return Math.min(.055, .022 + .065 * this.length) * (.7 + .3 * this.flow); }
}
interface Drop { at: T.Vector3; speed: T.Vector3; size: number }

const before = Array.from({ length: joints }, () => v()), pull = v(), start = v(), end = v();
// Hold both ends of it, or only the first. Returns how far it is stretched.
function swing(thread: Thread, from: T.Vector3, to: T.Vector3 | undefined, h: number) {
  const { points, speeds } = thread, link = Math.max(.002, thread.length / (joints - 1)), last = joints - 1;
  for (let i = 0; i < joints; i++) {
    before[i].copy(points[i]);
    speeds[i].multiplyScalar(Math.exp(-1.5 * h)).y -= gravity * h;
    points[i].addScaledVector(speeds[i], h);
  }
  for (let round = 0; round < 8; round++) {
    points[0].copy(from);
    if (to) points[last].copy(to);
    for (let i = 1; i < joints; i++) {
      pull.subVectors(points[i], points[i - 1]);
      const d = pull.length();
      if (d <= link) continue;
      // The bead at the end is far heavier than the thread.
      const above = i === 1 ? 0 : 1, below = i === last ? (to ? 0 : .3) : 1;
      if (!above && !below) continue;
      pull.multiplyScalar((d - link) / d / (above + below));
      points[i - 1].addScaledVector(pull, above);
      points[i].addScaledVector(pull, -below);
    }
  }
  points[0].copy(from);
  if (to) points[last].copy(to);
  let long = 0;
  for (let i = 0; i < joints; i++) {
    speeds[i].subVectors(points[i], before[i]).divideScalar(h);
    if (i) long += points[i].distanceTo(points[i - 1]);
  }
  return long / Math.max(.05, thread.length);
}

export class GrizzlyDrool {
  readonly mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  readonly threads = lip.map(([, , , flow]) => new Thread(flow));
  readonly strung = webs.map(() => new Thread(.5));
  readonly drops: Drop[] = [];
  private readonly numbers: Float32Array;
  private readonly buffer: T.InterleavedBuffer;
  private fresh = true;
  private rows = 0;

  // The skins of the skull and the lower jaw.
  constructor(private readonly skull: T.Object3D, private readonly jaw: T.Object3D) {
    const strings = lip.length + webs.length, index: number[] = [];
    const band = (first: number, rows: number) => { for (let i = first; i < first + rows - 1; i++) index.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2); };
    for (let i = 0; i < strings; i++) band(i * stringRows, stringRows);
    for (let i = 0; i < mostDrops; i++) band(strings * stringRows + i * dropRows, dropRows);
    const rows = strings * stringRows + mostDrops * dropRows, geometry = new T.BufferGeometry();
    this.numbers = new Float32Array(rows * 2 * 8);
    this.buffer = new T.InterleavedBuffer(this.numbers, 8).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute("position", new T.InterleavedBufferAttribute(this.buffer, 3, 0));
    geometry.setAttribute("along", new T.InterleavedBufferAttribute(this.buffer, 3, 3));
    geometry.setAttribute("shape", new T.InterleavedBufferAttribute(this.buffer, 2, 6));
    geometry.setIndex(index);
    const material = new T.ShaderMaterial({ uniforms: { ...T.UniformsUtils.clone(T.UniformsLib.fog), daylight: dayNight.uniform, ...cloudUniforms, viewportHeight: { value: 1 } },
      vertexShader, fragmentShader, transparent: true, depthWrite: false, fog: true, side: T.DoubleSide, forceSinglePass: true });
    this.mesh = new T.Mesh(geometry, material);
    this.mesh.name = "drool";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    const viewport = new T.Vector4();
    this.mesh.onBeforeRender = renderer => { material.uniforms.viewportHeight.value = renderer.getCurrentViewport(viewport).w; };
  }

  // Once the bones are in place.
  update(dt: number) {
    if (dt <= 0) return;
    const { skull, jaw, threads, strung, drops } = this, lost = dt > .2 || threads[0].points[0].distanceTo(start.fromArray(lip[0]).applyMatrix4(jaw.matrixWorld)) > 2;
    const steps = Math.max(1, Math.ceil(Math.min(dt, .2) * 120)), h = Math.min(dt, .2) / steps;
    threads.forEach((thread, i) => {
      start.fromArray(lip[i]).applyMatrix4(jaw.matrixWorld);
      if (this.fresh || lost) thread.gather(start);
      // It wells up for a while before it runs.
      if ((thread.rest -= dt) < 0) thread.length += dt * thread.flow * (.10 + .55 * thread.length);
      let stretch = 0;
      const from = before[0].copy(thread.points[0]).clone();
      for (let step = 1; step <= steps; step++) stretch = swing(thread, from.clone().lerp(start, step / steps), undefined, h);
      const tip = thread.points[joints - 1];
      if (thread.length > thread.limit || (stretch > 1.7 && thread.length > .12) || tip.y < .04) this.part(thread, start);
    });
    strung.forEach((thread, i) => {
      start.copy(webs[i].upper).applyMatrix4(skull.matrixWorld);
      end.copy(webs[i].lower).applyMatrix4(jaw.matrixWorld);
      const gap = start.distanceTo(end);
      if (thread.live && gap > thread.limit) {
        thread.live = false;
        this.spill(thread.points[3], thread.speeds[3], .016);
      } else if (!thread.live && gap < .36) {
        thread.live = true;
        thread.limit = chance(.62, 1);
        thread.points.forEach((p, j) => p.lerpVectors(start, end, j / (joints - 1)));
        for (const speed of thread.speeds) speed.set(0, 0, 0);
      }
      if (!thread.live) return;
      if (this.fresh || lost) thread.points.forEach((p, j) => p.lerpVectors(start, end, j / (joints - 1)));
      // It gives, so it is always a little longer than the gap.
      thread.length = gap * 1.06 + .02;
      const from = thread.points[0].clone(), to = thread.points[joints - 1].clone();
      for (let step = 1; step <= steps; step++) swing(thread, from.clone().lerp(start, step / steps), to.clone().lerp(end, step / steps), h);
    });
    for (let i = drops.length - 1; i >= 0; i--) {
      const { at, speed } = drops[i];
      speed.y -= gravity * dt;
      at.addScaledVector(speed, dt);
      if (at.y < .02) drops.splice(i, 1);
    }
    this.fresh = false;
    this.draw();
  }
  private part(thread: Thread, root: T.Vector3) {
    this.spill(thread.points[joints - 1], thread.speeds[joints - 1], thread.bead);
    this.spill(thread.points[joints - 3], thread.speeds[joints - 3], thread.bead * .5);
    // What is left springs back towards the lip.
    const left = chance(.10, .28);
    for (const [i, p] of thread.points.entries()) p.lerpVectors(root, p, left);
    thread.length *= left;
    thread.limit = chance(.6, 1.5);
    thread.rest = chance(.2, 1.4);
  }
  private spill(at: T.Vector3, speed: T.Vector3, size: number) {
    if (this.drops.length < mostDrops) this.drops.push({ at: at.clone(), speed: speed.clone().clampLength(0, 14), size });
  }

  private row(at: T.Vector3, along: T.Vector3, ahead: number, radius: number) {
    const { numbers } = this;
    for (const side of [-1, 1]) {
      const k = 8 * this.rows++;
      numbers[k] = at.x + along.x * ahead; numbers[k + 1] = at.y + along.y * ahead; numbers[k + 2] = at.z + along.z * ahead;
      numbers[k + 3] = along.x; numbers[k + 4] = along.y; numbers[k + 5] = along.z;
      numbers[k + 6] = radius; numbers[k + 7] = side;
    }
  }
  private draw() {
    this.rows = 0;
    this.numbers.fill(0);
    const along = v(), last = joints - 1;
    const string = ({ points, live, radius, bead }: Thread, hangs: boolean) => {
      if (!live) { this.rows += 2 * stringRows; return; }
      points.forEach((p, i) => {
        along.subVectors(points[Math.min(last, i + 1)], points[Math.max(0, i - 1)]).normalize();
        // It is wide where it leaves the lip.
        this.row(p, along, 0, i === last && hangs ? bead * .72 : radius * (1 + .9 * Math.exp(-1.6 * i) + (hangs ? 0 : .9 * Math.exp(-1.6 * (last - i)))));
      });
      const end = hangs ? bead : 0;
      this.row(points[last], along, end * .75, end);
      this.row(points[last], along, end * 1.4, end * .74);
      this.row(points[last], along, end * 1.75, 0);
    };
    for (const thread of this.threads) string(thread, true);
    for (const thread of this.strung) string(thread, false);
    for (const { at, speed, size } of this.drops) {
      along.copy(speed).normalize();
      const long = 1 + .18 * speed.length();
      for (const [ahead, wide] of [[-2.2 * long, 0], [-.9 * long, .5], [0, 1], [.6, .78], [1, 0]]) this.row(at, along, ahead * size, wide * size);
    }
    this.buffer.needsUpdate = true;
  }
  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

// A round, clear thread: what is behind it shows through the middle, and the
// sky and the sun shine on its rim. One thinner than a pixel is drawn a pixel
// wide and fades instead.
const vertexShader = /* glsl */`
${daylightShader}
${cloudShader}
#include <fog_pars_vertex>
attribute vec3 along;
attribute vec2 shape;      // its radius, and which side of it this is
uniform float viewportHeight;
varying vec3 sideways, towards;
varying float across, cover, sun;
void main() {
  vec4 mvPosition=viewMatrix*vec4(position,1.);
  towards=normalize(cameraPosition-position);
  vec3 width=cross(along,towards);
  sideways=width/max(.05,length(width));
  float pixel=-2.*mvPosition.z/(projectionMatrix[1][1]*viewportHeight);
  float drawn=shape.x>0. ? max(shape.x,.7*pixel) : 0.;
  cover=shape.x>0. ? min(1.,shape.x/drawn) : 1.;
  across=shape.y;
  sun=cloudSun(position);
  mvPosition=viewMatrix*vec4(position+sideways*shape.y*drawn,1.);
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
}`;
const fragmentShader = /* glsl */`
${daylightShader}
#include <fog_pars_fragment>
varying vec3 sideways, towards;
varying float across, cover, sun;
void main() {
  float facing=sqrt(max(0.,1.-across*across));
  vec3 n=normalize(sideways*across+towards*facing);
  float rim=pow(1.-facing,1.6);
  vec3 halfway=normalize(towards+daylight.direction);
  float glint=pow(max(0.,dot(n,halfway)),60.);
  // The sun also shines through it from behind, and gathers on the far side.
  float through=pow(max(0.,dot(-towards,daylight.direction)),3.)*(.3+.7*facing);
  vec3 sky=daylight.ambient*(.75+.6*max(0.,n.y));
  float body=.17, edge=.58*rim, shine=min(1.,glint*.9*sun);
  float alpha=min(.92,body+edge+shine);
  vec3 light=body*vec3(.86,.88,.80)*(sky+.35*sun*daylight.direct)+edge*sky*1.15+shine*daylight.direct*.9+.10*through*sun*daylight.direct;
  gl_FragColor=vec4(light/alpha,alpha*cover);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
