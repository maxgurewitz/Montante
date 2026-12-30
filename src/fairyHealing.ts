import * as T from "three";
import type { Fairy } from "./fairy";
import { fairyTint } from "./fairyLight";
import { fairyFlight } from "./fairyRefill";

type GlintAnchor = { joint: T.Object3D; offset: T.Vector3 };

// The first glint stays on her fingertips. The others travel from there to
// points on the animated fighter, catching on his armor before lifting away.
export class FairyHealing {
  readonly sparks: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>;
  private readonly light = { value: 0 };
  private readonly source: T.IUniform<T.Vector3>;
  private readonly wash: T.IUniform<T.Vector3>;
  private readonly anchors: GlintAnchor[] = [];
  private readonly centers: T.InstancedBufferAttribute;
  private readonly point = new T.Vector3();
  private readonly shoulders: T.Object3D[];
  private active = false;

  constructor(private readonly fairy: Fairy, fighter: T.Group) {
    const { wash, glint, core } = fairyTint(fairy.amber);
    this.source = { value: fairy.contactPoint };
    this.wash = { value: new T.Vector3(...wash) };
    this.shoulders = ["arm-left", "arm-right"].map(name => fighter.getObjectByName(name)!);
    const regions: [string, number, number, number][] = [
      ["head", .11, .12, .12], ["spine", .24, .35, .15], ["hip", .17, .01, .13],
      ["arm-left", .13, -.12, .11], ["arm-right", .13, -.12, .11],
      ["forearm-left", .085, -.13, .085], ["forearm-right", .085, -.13, .085],
      ["thigh-left", .13, -.18, .12], ["thigh-right", .13, -.18, .12],
      ["shin-left", .10, -.16, .10], ["shin-right", .10, -.16, .10],
    ];
    for (let pass = 0; pass < 3; pass++) {
      for (const [name, width, y, depth] of regions) {
        const angle = this.anchors.length * 2.39996;
        const offset = new T.Vector3(Math.cos(angle) * width, y + .07 * Math.sin(angle * 2), Math.sin(angle) * depth);
        this.anchors.push({ joint: fighter.getObjectByName(name)!, offset });
      }
    }

    const cape = fighter.getObjectByName("cape")!;
    for (let i = 0; i < 8; i++) {
      const row = (i + .5) / 8;
      this.anchors.push({ joint: cape, offset: new T.Vector3(.22 * Math.sin(i * 2.4), -.86 * row, .09 + .30 * row) });
    }

    const count = this.anchors.length + 1;
    const geometry = new T.InstancedBufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 2, 1, 3]);
    this.centers = new T.InstancedBufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage);
    geometry.setAttribute("center", this.centers);
    geometry.setAttribute("indexSeed", new T.InstancedBufferAttribute(Float32Array.from({ length: count }, (_, i) => i), 1));
    geometry.instanceCount = count;
    const material = new T.ShaderMaterial({
      uniforms: { light: this.light, phase: { value: 0 }, glint: { value: new T.Vector3(...glint) }, core: { value: new T.Vector3(...core) } }, transparent: true, blending: T.AdditiveBlending, depthWrite: false,
      vertexShader: `
        attribute vec3 center;
        attribute float indexSeed;
        uniform float phase;
        varying vec2 uvStar;
        varying float brightness;
        void main(){
          float seed=fract(indexSeed*.618034);
          float pulse=.5+.5*cos(6.283*(seed+phase*(2.+seed)));
          brightness=indexSeed==0.?1.:pow(pulse,2.)*smoothstep(.03+seed*.12,.19+seed*.17,phase);
          vec4 eye=viewMatrix*vec4(center,1.);
          eye.xy+=position.xy*(indexSeed==0.?.14:.090+.070*seed)*(.55+.45*brightness);
          uvStar=position.xy;
          gl_Position=projectionMatrix*eye;
        }`,
      fragmentShader: `
        uniform float light;
        uniform vec3 glint,core;
        varying vec2 uvStar;
        varying float brightness;
        void main(){
          vec2 p=abs(uvStar);
          float heart=exp(-19.*dot(p,p));
          float rays=exp(-15.*min(p.x,p.y)-3.6*max(p.x,p.y))*(1.-smoothstep(.75,1.,length(p)));
          float haze=exp(-4.8*dot(p,p))*(1.-smoothstep(.75,1.,length(p)));
          vec3 color=glint*(.34*haze+rays)+core*heart;
          gl_FragColor=vec4(color,light*brightness);
        }`,
    });
    this.sparks = new T.Mesh(geometry, material);
    this.sparks.name = "Fairy healing glints";
    this.sparks.frustumCulled = false;
    this.sparks.visible = false;
    this.sparks.renderOrder = 4;
  }

  bind(mesh: T.Mesh) {
    const mat = mesh.material as T.ShaderMaterial;
    mat.defines.FAIRY_HEAL = 1;
    mat.uniforms.fairyHealing = this.light;
    mat.uniforms.fairyContact = this.source;
    mat.uniforms.fairyWash = this.wash;
    mat.needsUpdate = true;
  }

  // Called each frame before she flies. She sets off when a refill begins.
  send(refilling: boolean) {
    if (refilling === this.active) return;
    if (!refilling) { this.finish(); return; }
    this.active = true;
    this.fairy.beginHealing(this.shoulders, fairyFlight);
  }
  // After she has flown. The glints spread once her hand has reached a shoulder.
  show(phase: number) {
    if (!phase) return;
    this.light.value = T.MathUtils.smoothstep(phase, 0, .12) * (1 - T.MathUtils.smoothstep(phase, .77, 1));
    this.sparks.material.uniforms.phase.value = phase;
    this.sparks.visible = true;
    const touch = this.fairy.contactPoint;
    this.centers.setXYZ(0, touch.x, touch.y + .015, touch.z);
    for (let i = 0; i < this.anchors.length; i++) {
      const { joint, offset } = this.anchors[i];
      joint.localToWorld(this.point.copy(offset));
      const seed = (i * .618034) % 1;
      const spread = T.MathUtils.smootherstep(phase, .02 + seed * .10, .31 + seed * .22);
      this.point.lerp(touch, 1 - spread);
      this.point.y += spread * (.06 + .22 * phase + .08 * Math.sin(phase * 8 + 6.28 * seed));
      this.centers.setXYZ(i + 1, this.point.x, this.point.y, this.point.z);
    }
    this.centers.needsUpdate = true;
  }

  finish() {
    this.active = false;
    this.light.value = 0;
    this.sparks.visible = false;
    this.fairy.endHealing();
  }
}
