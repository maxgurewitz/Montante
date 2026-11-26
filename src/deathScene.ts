import * as T from "three";
import { Figure } from "./figures";
import { humanFit } from "./humanFit";
import { cloud, type Splat } from "./splats";

const ease = T.MathUtils.smootherstep;
const lerp = T.MathUtils.lerp;

export class DeathScene {
  private age = 0;
  private head: T.Object3D;
  private blood: T.Mesh;
  private vapor: T.Points;
  private from: T.Vector3;
  private aim: T.Vector3;
  private target = new T.Vector3();
  private originY: number;
  private pose: {
    node: T.Object3D;
    from: T.Quaternion;
    to: T.Quaternion;
    start: T.Vector3;
    end: T.Vector3;
  }[];
  constructor(
    private hero: Figure,
    private camera: T.PerspectiveCamera,
    aim: T.Vector3,
    private clock: number,
  ) {
    this.originY = hero.root.position.y;
    this.from = camera.position.clone();
    this.aim = aim.clone();
    this.head = hero.root.getObjectByName("head")!;
    this.pose = hero.bones.map(({ node }) => ({
      node,
      from: node.quaternion.clone(),
      start: node.position.clone(),
      to: new T.Quaternion(),
      end: new T.Vector3(),
    }));
    hero.animate(clock, 0, -1, 1, 0);
    const joint = (name: string) => hero.root.getObjectByName(name)!;
    const hip = joint("hip");
    hip.rotation.set(0, 0, 0);
    hip.position.y = humanFit.thigh * 0.95 + 0.035;
    joint("spine").rotation.set(-0.22, 0.02, -0.04);
    this.head.rotation.set(0.12, 0, 0.045);
    for (const [i, side] of ["left", "right"].entries()) {
      joint("thigh-" + side).rotation.set(
        0.28 + i * 0.06,
        0,
        (i ? 1 : -1) * 0.1,
      );
      joint("shin-" + side).rotation.set(-1.95 - i * 0.06, 0, 0);
      joint("foot-" + side).rotation.set(0.66, 0, 0);
    }
    for (const b of this.pose) {
      b.to.copy(b.node.quaternion);
      b.end.copy(b.node.position);
      b.node.quaternion.copy(b.from);
      b.node.position.copy(b.start);
    }
    // Follow the contours of the scanned eyelids and upper cheeks.
    const drops: Splat[] = [];
    for (const side of [-1, 1])
      for (let i = 0; i < 8; i++) {
        const t = i / 7;
        drops.push({
          p: [
            side * (0.047 + 0.008 * t),
            0.145 - 0.064 * t,
            -0.123 - 0.013 * Math.sin(t * Math.PI),
          ],
          s: [0.006 - 0.002 * t, 0.008, 0.004],
          c: i % 3 ? 0x681120 : 0x891825,
          m: 0.12,
          rough: 0.15,
        });
      }
    this.blood = cloud(drops);
    this.head.add(this.blood);
    this.blood.visible = false;
    const geom = new T.BufferGeometry();
    geom.setAttribute(
      "position",
      new T.Float32BufferAttribute(new Float32Array(40 * 3), 3),
    );
    const mat = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time: { value: 0 }, height: { value: 400 } },
      vertexShader: `uniform float time,height;varying float fade;
      void main(){float id=float(gl_VertexID), side=mod(id,2.)*2.-1.;
        float age=fract(time*.59+floor(id*.5)/20.);
        float seed=id*2.39996;float drift=sin(age*6.+side+time*.8);
        vec3 p=vec3(side*.048+age*(side*.035+drift*.039+sin(seed)*.015),
          .145+age*.26,-.13-.035*age+cos(seed+age*5.)*age*.026);
        vec4 mv=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp((.009+.049*age)*height*projectionMatrix[1][1]/(-2.*mv.z),1.,72.);
        fade=(1.-smoothstep(.38,1.,age))*smoothstep(0.,.5,time)*.48;}`,
      fragmentShader: `varying float fade;void main(){float r=length(gl_PointCoord-.5)*2.;
        if(r>1.)discard;gl_FragColor=vec4(.30,.018,.04,fade*(1.-smoothstep(.08,1.,r)));
        #include <colorspace_fragment>
      }`,
    });
    this.vapor = new T.Points(geom, mat);
    this.vapor.frustumCulled = false;
    this.vapor.visible = false;
    this.head.add(this.vapor);
  }
  update(dt: number, height: number) {
    this.age += dt;
    const t = this.age,
      k = ease(t, 0, 1.05);
    const impact = Math.max(0, 1 - Math.abs((t - 0.92) / 0.19));
    this.hero.root.position.y = lerp(this.originY, 0, k);
    for (const b of this.pose) {
      b.node.position.lerpVectors(b.start, b.end, k);
      b.node.quaternion.slerpQuaternions(b.from, b.to, k);
    }
    this.hero.bones[0].node.position.y -= 0.024 * impact;
    this.head.rotateX(-0.23 * impact + 0.12 * ease(t, 1, 2.2));
    this.hero.cloth?.update(this.clock + t);
    this.head.localToWorld(this.target.set(0, 0.122, -0.094));
    const zoom = ease(t, 1.04, 3.15),
      root = this.hero.root.position;
    const yaw0 = Math.atan2(this.from.x - root.x, this.from.z - root.z);
    const yaw1 = this.hero.root.rotation.y + Math.PI + 0.1;
    const yaw =
      yaw0 + Math.atan2(Math.sin(yaw1 - yaw0), Math.cos(yaw1 - yaw0)) * zoom;
    const radius = lerp(
      Math.hypot(this.from.x - root.x, this.from.z - root.z),
      0.65,
      zoom,
    );
    this.camera.position.set(
      lerp(root.x, this.target.x, zoom) + radius * Math.sin(yaw),
      lerp(this.from.y, this.target.y + 0.04, zoom),
      lerp(root.z, this.target.z, zoom) + radius * Math.cos(yaw),
    );
    this.camera.lookAt(this.target.lerp(this.aim, 1 - zoom));
    this.vapor.visible = this.blood.visible = t > 2.12;
    const u = (this.vapor.material as T.ShaderMaterial).uniforms;
    u.time.value = Math.max(0, t - 2.12);
    u.height.value = height;
    return t >= 4.75;
  }
  occludesFace(position: T.Vector3, radius: number) {
    if (this.age < 1.4) return false;
    const dx = this.camera.position.x - this.target.x;
    const dz = this.camera.position.z - this.target.z;
    const x = position.x - this.target.x, z = position.z - this.target.z;
    const along = T.MathUtils.clamp((x * dx + z * dz) / Math.max(0.001, dx * dx + dz * dz), 0, 1);
    const sightHeight = lerp(this.target.y, this.camera.position.y, along);
    return sightHeight < position.y + radius * 3 && Math.hypot(x - dx * along, z - dz * along) < radius;
  }
  dispose() {
    for (const mesh of [this.vapor, this.blood]) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      (mesh.material as T.Material).dispose();
    }
  }
}
