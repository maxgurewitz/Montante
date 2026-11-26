import * as T from "three";
import { Figure } from "./figures";
import { humanFit } from "./humanFit";

const ease = T.MathUtils.smootherstep;
const lerp = T.MathUtils.lerp;

export class DeathScene {
  private age = 0;
  private head: T.Object3D;
  private face: T.Mesh;
  private originalFace: T.ShaderMaterial;
  private bleedingFace: T.ShaderMaterial;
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
    this.head.rotation.set(-0.06, 0, 0.045);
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
    this.face = this.head.children[0] as T.Mesh;
    this.originalFace = this.face.material as T.ShaderMaterial;
    this.bleedingFace = this.originalFace.clone();
    this.bleedingFace.defines.EYE_BLOOD = 1;
    this.bleedingFace.uniforms = {
      ...this.originalFace.uniforms,
      eyeBleedTime: { value: 0 },
    };
    this.face.traverse(node => {
      if (node instanceof T.Mesh) node.material = this.bleedingFace;
    });
  }
  get showTitle() {
    return this.age >= 3.05;
  }
  update(dt: number) {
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
    const sag = ease(t, 1.05, 3.15);
    const release = ease(t, 2.85, 3.85);
    this.head.rotateX(-0.14 * impact - 0.36 * sag - 0.28 * release);
    this.head.rotateZ(0.12 * release);
    this.hero.cloth?.update(this.clock + t);
    this.hero.updateHair(this.clock + t);
    this.head.localToWorld(this.target.set(0, 0.122, -0.094));
    const root = this.hero.root.position;
    // Ease in from the knee impact, sweep past the shoulder, then spend the
    // last beat drifting into the portrait. Interpolate distance in log space
    // so the acceleration reads through the camera's change of magnification.
    const beat = .86 * ease(t, 1.05, 2.78) + .14 * ease(t, 2.0, 3.62);
    const startRadius = Math.hypot(this.from.x - root.x, this.from.z - root.z);
    const endRadius = 3.15;
    const radius = Math.exp(lerp(Math.log(Math.max(.001,startRadius)), Math.log(endRadius), beat));
    const zoom = Math.abs(startRadius-endRadius) > .001
      ? (startRadius-radius)/(startRadius-endRadius) : beat;
    const yaw0 = Math.atan2(this.from.x - root.x, this.from.z - root.z);
    const yaw1 = this.hero.root.rotation.y + Math.PI + 0.1;
    const yaw = yaw0 + Math.atan2(Math.sin(yaw1-yaw0), Math.cos(yaw1-yaw0))*beat;
    this.camera.position.set(
      lerp(root.x, this.target.x, zoom) + radius * Math.sin(yaw),
      lerp(this.from.y, this.target.y + 0.43, zoom),
      lerp(root.z, this.target.z, zoom) + radius * Math.cos(yaw),
    );
    this.target.y -= 0.38 * zoom;
    this.camera.lookAt(this.target.lerp(this.aim, 1 - zoom));
    this.bleedingFace.uniforms.eyeBleedTime.value = Math.max(0, t - 2.12);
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
    this.face.traverse(node => {
      if (node instanceof T.Mesh) node.material = this.originalFace;
    });
    this.bleedingFace.dispose();
  }
}
