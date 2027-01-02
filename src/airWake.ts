import { amethystLight } from "./greatsword";
import { killFlash, killGrade } from "./killFlash";
import * as T from "three";

type Sample = {
  heel: T.Vector3;
  tip: T.Vector3;
  drift: T.Vector3;
  time: number;
  strength: number;
};
const limit = 48;
// Each lane samples a separate strand between or beyond the attachment points.

export class AirWake {
  readonly scene = new T.Scene();
  readonly material: T.ShaderMaterial;
  private geometry = new T.BufferGeometry();
  private samples: Sample[] = [];
  private time = 0;
  private readonly heelPos=new T.Vector3();
  private readonly tipPos=new T.Vector3();
  private cutting = false;
  private readonly point = new T.Vector3();
  private readonly next = new T.Vector3();
  private readonly tangent = new T.Vector3();
  private readonly position: T.BufferAttribute;
  private readonly axis: T.BufferAttribute;
  private readonly data: T.BufferAttribute;
  constructor(
    private lanes: readonly number[],
    private fullStrengthSpeed = 14,
    private readonly life = .19,
    private readonly billow = 0,
  ) {
    const count = lanes.length * limit * 2;
    const attr = (name: string, size: number) => {
      const a = new T.BufferAttribute(
        new Float32Array(count * size),
        size,
      ).setUsage(T.DynamicDrawUsage);
      this.geometry.setAttribute(name, a);
      return a;
    };
    this.position = attr("position", 3);
    this.axis = attr("axis", 3);
    this.data = attr("wake", 4);
    this.material = new T.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: T.DoubleSide,
      uniforms: {
        killPulse: killFlash.uniform,
        killFrame: killFlash.frame,
        sceneColor: { value: null },
        sceneDepth: { value: null },
        dimensions: { value: new T.Vector2() },
        billow: { value: billow },
        // The blade has drunk, and draws it through the air.
        drunk: { value: 0 },
      },
      vertexShader: `
        attribute vec3 axis;attribute vec4 wake;
        uniform vec2 dimensions;uniform float billow;
        varying float across,age,strength,phase;varying vec2 bend;
        void main(){
          vec4 eye=modelViewMatrix*vec4(position,1.);
          vec4 clip=projectionMatrix*eye;
          vec3 dir=mat3(modelViewMatrix)*axis;
          vec2 projected=(dir.xy*max(.01,-eye.z)+eye.xy*dir.z);
          bend=normalize(vec2(-projected.y,projected.x)+vec2(.00001));
          across=wake.x;age=wake.y;strength=wake.z;phase=wake.w;
          float width=clamp(dimensions.y*projectionMatrix[1][1]*.027/max(.2,-eye.z),1.1,5.5);
          width*=1.+billow*(1.2+.6*age);
          clip.xy+=bend*wake.x*width*(.68+.65*age)*clip.w*2./dimensions;
          gl_Position=clip;
        }`,
      fragmentShader: `
        ${killGrade}
        uniform sampler2D sceneColor,sceneDepth;uniform vec2 dimensions;uniform float billow,drunk;
        varying float across,age,strength,phase;varying vec2 bend;
        void main(){
          vec2 uv=gl_FragCoord.xy/dimensions;
          if(gl_FragCoord.z>texture2D(sceneDepth,uv).r+.00002)discard;
          float fade=smoothstep(0.,.12,age)*(1.-smoothstep(.28,1.,age));
          float wisps=smoothstep(-.58,.50,sin(phase+age*3.)+.40*sin(phase*1.73));
          float air=(1.-smoothstep(.08,1.,abs(across)))*fade*strength*mix(wisps,.25+.75*wisps,billow);
          if(air<.025)discard;
          vec2 warped=uv+bend*(.4+(2.1+3.4*billow)*air)*sin(across*2.9+phase*.32)/dimensions;
          if(texture2D(sceneDepth,warped).r+.00002<gl_FragCoord.z)warped=uv;
          vec3 c=texture2D(sceneColor,warped).rgb;
          float crest=exp(-22.*(across-.27)*(across-.27));
          c+=vec3(.14,.16,.17)*(crest+billow*(.16+.75*crest))*air;
          c=mix(c,c*.55+${amethystLight},.8*drunk*air);
          gl_FragColor=vec4(gradeScene(c),air*mix(.78,1.,drunk));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const indices = [];
    for (let j = 0; j < limit - 1; j++)
      for (let k = 0; k < lanes.length; k++) {
        const i = (j * lanes.length + k) * 2,
          next = i + 2 * lanes.length;
        indices.push(i, i + 1, next, next, i + 1, next + 1);
      }
    this.geometry.setIndex(indices);
    const mesh = new T.Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.reset();
  }
  reset() {
    this.samples.length = 0;
    this.cutting = false;
    this.geometry.setDrawRange(0, 0);
  }
  get visible() {
    return this.geometry.drawRange.count > 0;
  }
  private at(s: Sample, lane: number, out: T.Vector3) {
    const age = (this.time - s.time) / this.life;
    const flare = this.billow * age;
    out
      .lerpVectors(s.heel, s.tip, lane + flare * (.12 + .18 * lane))
      .addScaledVector(s.drift, 0.034 * age * (0.5 + lane));
    out.y += age * age * 0.1 + age * 0.025 * Math.sin(42 * s.time + lane * 15);
    if (this.billow) {
      const ripple = Math.sin(s.time * 18 + lane * 9);
      out.y += flare * (.18 * ripple + age * (.27 + .65 * lane));
    }
    return out;
  }
  update(
    dt: number,
    active: boolean,
    heel: T.Object3D,
    tip: T.Object3D,
    intensity = 1,
  ) {
    if(active){
      heel.getWorldPosition(this.heelPos);
      tip.getWorldPosition(this.tipPos);
    }
    this.updatePoints(dt,active,this.heelPos,this.tipPos,intensity);
  }
  updatePoints(dt:number,active:boolean,heel:T.Vector3,tip:T.Vector3,intensity=1){
    const lanes = this.lanes;
    this.time += dt;
    while (this.samples.length && this.time - this.samples[0].time > this.life)
      this.samples.shift();
    if (active) {
      if (!this.cutting) this.samples.length = 0;
      const h=heel.clone(),p=tip.clone();
      const last = this.samples[this.samples.length - 1];
      // Bound sampling by time even on high refresh-rate phones.
      if (!last || this.time - last.time >= Math.max(1 / 180, this.life / (limit - 1))) {
        const drift = last
          ? p
              .clone()
              .sub(last.tip)
              .multiplyScalar(1 / (this.time - last.time))
          : new T.Vector3();
        const speed = drift.length();
        drift.clampLength(0, 7);
        if (this.samples.length === limit) this.samples.shift();
        this.samples.push({
          heel: h,
          tip: p,
          drift,
          time: this.time,
          strength:
            intensity *
            T.MathUtils.smoothstep(speed, 2, this.fullStrengthSpeed),
        });
      }
    }
    this.cutting = active;
    const n = this.samples.length;
    if (n < 2) {
      this.geometry.setDrawRange(0, 0);
      return;
    }
    let index = 0;
    for (let j = 0; j < n; j++)
      for (let k = 0; k < lanes.length; k++) {
        const s = this.samples[j],
          lane = lanes[k],
          age = (this.time - s.time) / this.life;
        this.at(s, lane, this.point);
        this.at(this.samples[j < n - 1 ? j + 1 : j - 1], lane, this.next);
        this.tangent
          .subVectors(this.next, this.point)
          .multiplyScalar(j < n - 1 ? 1 : -1)
          .normalize();
        for (const side of [-1, 1]) {
          this.position.setXYZ(index, this.point.x, this.point.y, this.point.z);
          this.axis.setXYZ(
            index,
            this.tangent.x,
            this.tangent.y,
            this.tangent.z,
          );
          this.data.setXYZW(
            index++,
            side,
            age,
            s.strength * (0.65 + 0.35 * lane),
            s.time * 38 + k * 3.1,
          );
        }
      }
    this.geometry.setDrawRange(0, lanes.length * (n - 1) * 6);
    this.position.needsUpdate =
      this.axis.needsUpdate =
      this.data.needsUpdate =
        true;
  }
}
