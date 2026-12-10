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
const flashCooldown = 1.5;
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
  private age = 0;
  private readyAt = -Infinity;
  private blood?: KillPulse;
  private swing?: number;

  trigger(swing: number, now: number): KillPulse {
    if (now < this.readyAt) {
      // Victims of the same cleave can share its existing accent without replaying it.
      return this.swing === swing && this.blood ? this.blood : unaccented;
    }
    this.readyAt = now + flashCooldown;
    this.finishPulse();
    this.blood = { value: { x: 0, y: 0 } };
    this.swing = swing;
    this.age = 0;
    return this.blood;
  }

  update(dt: number) {
    if (!this.blood) return;
    // Even on a long first frame, render the peak before starting the decay.
    this.age += this.age === 0 ? Math.min(dt, riseTime) : dt;
    if (this.age >= fadeStart + fadeTime) {
      this.finishPulse();
      return;
    }
    const rise = smoothstep(this.age / riseTime);
    const fade = smoothstep((this.age - fadeStart) / fadeTime);
    this.uniform.value.x = rise * (1-fade);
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

  private finishPulse() {
    if (this.blood) this.blood.value.x = this.blood.value.y = 0;
    this.blood = undefined;
    this.swing = undefined;
    this.uniform.value.x = this.uniform.value.y = 0;
  }

  reset() {
    this.finishPulse();
    this.readyAt = -Infinity;
  }
}
export const killFlash = new KillFlash();
export const killGrade = /* glsl */`
uniform vec2 killPulse;
uniform vec3 killFrame;
vec2 killExposureChroma(float pulse){
  float radius=length(gl_FragCoord.xy-killFrame.xy)*killFrame.z;
  // Exposure and chroma are both neutral throughout the inner circle.
  vec2 grade=mix(vec2(1.),vec2(.3124,.2096),smoothstep(.33,.59,radius));
  grade=mix(grade,vec2(.12,.10),smoothstep(.64,.94,radius));
  return mix(vec2(1.),grade,pulse);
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
  if(grade.x==1.)return c;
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
