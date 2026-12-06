// Three preserves a plain xy object when cloning uniforms. Each fatal strike
// owns one such object for its victims, while the blade and scene share another.
export const unaccented = { value: { x: 0, y: 0 } };
export type KillPulse = typeof unaccented;

const riseTime = .035;
const fadeStart = .12;
const fadeTime = .085;
function smoothstep(t: number) {
  const x = Math.min(1, Math.max(0, t));
  return x*x*(3-2*x);
}

export class KillFlash {
  readonly uniform: KillPulse = { value: { x: 0, y: 0 } };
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
    this.uniform.value.y = smoothstep(this.age / .19);
    Object.assign(this.blood.value, this.uniform.value);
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
  return (1.-.36*p)*gradeChroma(c,1.-.65*p);
}
// Reverse the resolve grade for the selected pigment, then lift its exposure.
vec3 gradeAccent(vec3 c){
  float p=killPulse.x;
  if(p<=.0001)return c;
  return ((1.+1.7*p)/(1.-.36*p))*gradeChroma(c,(1.+.72*p)/(1.-.65*p));
}
`;
