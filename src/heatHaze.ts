import * as T from "three";
import { heavyHeat } from "./heavyAttack";

const capacity = 8;

// The resolve pass samples the battlefield through these expanding rings.
// Both axes use drawing-buffer pixels, keeping the circle round in landscape.
export const pulseRefraction = `
  uniform int pulseCount;
  uniform vec4 pulseCenters[${capacity}];
  uniform vec3 pulseShapes[${capacity}];

  float radialBand(float radius, float age) {
    float t = age / 1.16;
    if (t < 0.0 || t >= 1.0) return 0.0;
    float crest = mix(.08, .96, t);
    float x = (radius - crest) / mix(.075, .105, t);
    float envelope = smoothstep(0.0, .12, t) * (1.0 - smoothstep(.76, 1.0, t));
    // Opposite refraction at the two edges stretches and compresses detail.
    return 3.3 * x * exp(-2.0*x*x) * envelope;
  }

  vec2 refractPulses(vec2 screen, vec2 pixel) {
    vec2 uv = screen;
    for (int i = 0; i < ${capacity}; i++) {
      if (i >= pulseCount) break;
      vec4 center = pulseCenters[i];
      vec2 delta = gl_FragCoord.xy - center.xy;
      float radius = length(delta) / center.z;
      if (radius >= 1.0) continue;
      vec3 shape = pulseShapes[i];
      float age = fract(shape.x);
      float bend = radialBand(radius, age);
      if (shape.x >= 1.0) bend += radialBand(radius, age + 1.0);
      if (abs(bend) < .005) continue;
      float front = center.w - shape.z * sqrt(max(0.0, 1.0 - radius*radius));
      float visible = smoothstep(-.04, .15, eyeDepth(uv) - front);
      vec2 outward = delta / max(length(delta), 1.0);
      float shift = min(center.z * .085, 14.0) * shape.y * visible * bend;
      vec2 warped = clamp(uv + outward * shift * pixel, .5*pixel, 1.0-.5*pixel);
      if (eyeDepth(warped) >= front - .04) uv = warped;
    }
    return uv;
  }`;

// The lip landmark is authored in the closed skull pose. Follow both sides
// of the opening as the lower jaw drops or snaps back up.
export class RoarMouth {
  private readonly jawLip = new T.Vector3();
  private readonly lower = new T.Vector3();

  constructor(private readonly skull:T.Object3D, private readonly lip:T.Vector3, private readonly jaw?:T.Object3D) {
    if (jaw) jaw.worldToLocal(skull.localToWorld(this.jawLip.copy(lip)));
  }

  localCenter(out:T.Vector3) {
    out.copy(this.lip);
    if (this.jaw) {
      this.jaw.updateMatrix();
      out.lerp(this.lower.copy(this.jawLip).applyMatrix4(this.jaw.matrix), .5);
    }
    return out;
  }

  worldCenter(out:T.Vector3) {
    return this.skull.localToWorld(this.localCenter(out));
  }
}

export class HeatHaze {
  private readonly origins = Array.from({ length: capacity }, () => new T.Vector3());
  private readonly lip = new T.Vector3();
  private readonly eye = new T.Vector3();
  private count = 0;
  readonly uniforms = {
    pulseCount: { value: 0 },
    pulseCenters: { value: Array.from({ length: capacity }, () => new T.Vector4()) },
    pulseShapes: { value: Array.from({ length: capacity }, () => new T.Vector3()) },
  };

  begin() { this.count = 0; }

  add(mouth: RoarMouth, radius: number, windup: number, release: number) {
    const strength = heavyHeat(windup, release);
    if (strength <= 0 || this.count === capacity) return;
    mouth.worldCenter(this.lip);
    // Attack-local time lets every windup start with a pulse at its source.
    const cycles = 1.85 * Math.min(windup, 1) + 1.05 * Math.max(release, 0);
    this.pulseAt(this.lip,radius,cycles,strength);
  }

  pulseAt(origin:T.Vector3,radius:number,cycles:number,strength:number){
    if(this.count===capacity)return;
    const i=this.count++;
    this.origins[i].copy(origin);
    this.uniforms.pulseShapes.value[i].set(cycles,strength,radius);
  }

  project(camera: T.PerspectiveCamera, size: T.Vector2) {
    this.uniforms.pulseCount.value = this.count;
    for (let i = 0; i < this.count; i++) {
      this.eye.copy(this.origins[i]).applyMatrix4(camera.matrixWorldInverse);
      const depth = -this.eye.z;
      const center = this.uniforms.pulseCenters.value[i];
      if (depth <= camera.near) {
        center.set(-size.x, -size.y, 1, depth);
        continue;
      }
      const worldRadius = this.uniforms.pulseShapes.value[i].z;
      const radius = worldRadius * camera.projectionMatrix.elements[5] * size.y / (2 * depth);
      this.eye.applyMatrix4(camera.projectionMatrix);
      center.set((.5 + .5*this.eye.x)*size.x, (.5 + .5*this.eye.y)*size.y, radius, depth);
    }
  }
}
