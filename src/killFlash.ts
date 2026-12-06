import { Vector3, type Camera, type Object3D, type Vector2 } from "three";

// Three preserves a plain xy object when cloning uniforms. Each fatal strike
// owns one such object for its victims, while the blade and scene share another.
export const unaccented = { value: { x: 0, y: 0 } };
export type KillPulse = typeof unaccented;

// Timings in seconds. Split three extra 60 Hz frames between the two transitions.
const riseTime = .060;
const fadeStart = riseTime + .085;
const fadeTime = .110;
const sheenTime = .240;
function smoothstep(t: number) {
  const x = Math.min(1, Math.max(0, t));
  return x*x*(3-2*x);
}

export class KillFlash {
  readonly uniform: KillPulse = { value: { x: 0, y: 0 } };
  // All materials, including cloned wound materials, need the same screen-space
  // framing to undo the local grade on fresh blood and the sword.
  readonly frame = { value: { x: 0, y: 0, z: 0 } };
  private readonly projected = new Vector3();
  private age = Infinity;
  private onset = 0;
  private blood?: KillPulse;
  private swing?: number;

  trigger(swing?: number): KillPulse {
    if (this.blood && this.swing === swing) return this.blood;

    this.releaseBlood();
    this.blood = { value: { ...this.uniform.value } };
    this.swing = swing;
    this.onset = this.uniform.value.x;
    this.age = 0;
    return this.blood;
  }

  update(dt: number) {
    if (!this.blood) return;
    // Even on a long first frame, render the peak before starting the decay.
    this.age += this.age === 0 ? Math.min(dt, riseTime) : dt;
    if (this.age >= fadeStart + fadeTime) {
      this.reset();
      return;
    }
    const rise = smoothstep(this.age / riseTime);
    const fade = smoothstep((this.age - fadeStart) / fadeTime);
    this.uniform.value.x = (this.onset + (1-this.onset)*rise) * (1-fade);
    this.uniform.value.y = smoothstep(this.age / sheenTime);
    Object.assign(this.blood.value, this.uniform.value);
  }

  project(fighter: Object3D, camera: Camera, size: Vector2) {
    if (this.uniform.value.x <= 0) return;
    camera.updateWorldMatrix(true, false);
    fighter.getWorldPosition(this.projected).project(camera);
    const frame = this.frame.value;
    frame.x = (.5 + .5 * this.projected.x) * size.x;
    frame.y = (.5 + .5 * this.projected.y) * size.y;
    frame.z = 1 / Math.max(1, Math.min(size.x, size.y));
  }

  private releaseBlood() {
    if (this.blood) this.blood.value.x = this.blood.value.y = 0;
    this.blood = undefined;
  }

  reset() {
    this.releaseBlood();
    this.age = Infinity;
    this.swing = undefined;
    this.uniform.value.x = this.uniform.value.y = 0;
  }
}
export const killFlash = new KillFlash();
export const killGrade = /* glsl */`
uniform vec2 killPulse;
uniform vec3 killFrame;
vec2 killExposureChroma(float pulse){
  float radius=length(gl_FragCoord.xy-killFrame.xy)*killFrame.z;
  // Soft shoulders between three concentric fields keep the center readable.
  float rings=.35*smoothstep(.16,.33,radius)+.43*smoothstep(.36,.59,radius)
    +.22*smoothstep(.64,.94,radius);
  return vec2(1.)-pulse*(vec2(.36,.65)+rings*vec2(.42,.18));
}
vec3 gradeChroma(vec3 c,float exponent){
  const vec3 luma=vec3(.2126,.7152,.0722);
  float peak=max(c.r,max(c.g,c.b));
  if(peak<.00001)return c;
  vec3 hue=pow(clamp(c/peak,0.,1.),vec3(exponent));
  return hue*(dot(c,luma)/max(.00001,dot(hue,luma)));
}
vec3 gradeScene(vec3 c){
  float p=killPulse.x;
  if(p<=.0001)return c;
  vec2 grade=killExposureChroma(p);
  return grade.x*gradeChroma(c,grade.y);
}
// Reverse the resolve grade for the selected pigment, then lift its exposure.
vec3 gradeAccent(vec3 c){
  float p=killPulse.x;
  if(p<=.0001)return c;
  vec2 grade=killExposureChroma(p);
  return ((1.+1.7*p)/grade.x)*gradeChroma(c,(1.+.72*p)/grade.y);
}
`;
