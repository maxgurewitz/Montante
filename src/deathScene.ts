import * as T from "three";
import { Figure } from "./figures";
import { humanFit } from "./humanFit";

import { cloud } from "./splats";
import { plantedHand } from "./heroSurface";
import { groundY } from "./world";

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
  private weapon: T.Object3D;
  private grip: T.Object3D;
  private gripOffset: T.Vector3;
  private gripRotation: T.Quaternion;
  private dropStart?: T.Vector3;
  private dropRotation = new T.Quaternion();
  private flat = new T.Quaternion().setFromEuler(new T.Euler(Math.PI/2, -.24, -Math.PI/2, "YXZ"));
  private hands: {mesh: T.Mesh; sleeve: T.Mesh; original: T.ShaderMaterial; cuff: T.ShaderMaterial}[] = [];
  private handRotation = new T.Quaternion();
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
    this.weapon = hero.bladeTip.parent!;
    this.grip = this.weapon.parent!;
    this.gripOffset = this.weapon.position.clone();
    this.gripRotation = this.weapon.quaternion.clone();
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
    joint("spine").rotation.set(-1.53, 0.02, -0.04);
    this.head.rotation.set(0.90, 0, 0.045);
    for (const [i, side] of ["left", "right"].entries()) {
      joint("thigh-" + side).rotation.set(
        0.28 + i * 0.06,
        0,
        (i ? 1 : -1) * 0.1,
      );
      joint("shin-" + side).rotation.set(-1.95 - i * 0.06, 0, 0);
      joint("foot-" + side).rotation.set(0.66, 0, 0);
    }
    hero.braceOnHands();
    for (const [i,side] of ["left","right"].entries()) {
      const fore = joint("forearm-"+side);
      const mesh = cloud(plantedHand(i ? 1 : -1));
      mesh.position.y = -humanFit.forearm;
      mesh.visible = false;
      fore.add(mesh);
      const sleeve = fore.children[0] as T.Mesh;
      const original = sleeve.material as T.ShaderMaterial;
      const cuff = original.clone();
      cuff.defines.CUT_SECTION = 1;
      cuff.uniforms = {...original.uniforms,cutPlane:{value:new T.Vector4(0,1,0,humanFit.forearm+.006)}};
      this.hands.push({mesh,sleeve,original,cuff});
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
      if (this.dropStart && b.node === this.weapon) continue;
      const reach = /^(spine|arm-|forearm-)/.test(b.node.name) ? ease(t,.53,1.63) : k;
      b.node.position.lerpVectors(b.start, b.end, reach);
      b.node.quaternion.slerpQuaternions(b.from, b.to, reach);
    }
    this.hero.bones[0].node.position.y -= 0.024 * impact;
    const sag = ease(t, 1.05, 3.15);
    const release = ease(t, 2.85, 3.85);
    this.head.rotateX(-0.14 * impact - 0.19 * sag - 0.13 * release);
    this.head.rotateY(0.46 * sag);
    this.head.rotateZ(0.17 * release);
    if (t >= .53) {
      if (!this.dropStart) {
        this.hero.root.attach(this.weapon);
        this.dropStart = this.weapon.position.clone();
        this.dropRotation.copy(this.weapon.quaternion);
        for (const {mesh,sleeve,cuff} of this.hands) {
          mesh.visible = true;
          sleeve.traverse(n => { if (n instanceof T.Mesh) n.material = cuff; });
        }
      }
      const fall = T.MathUtils.clamp((t-.53)/.67,0,1);
      const land = ease(t,1.20,1.38);
      this.weapon.position.set(lerp(this.dropStart.x,-.72,fall)-.055*land,
        lerp(this.dropStart.y,groundY+.057,fall*fall),
        lerp(this.dropStart.z,-.91,fall)-.065*land);
      this.weapon.quaternion.slerpQuaternions(this.dropRotation,this.flat,ease(fall,0,1));
      for (const {mesh} of this.hands) {
        mesh.parent!.getWorldQuaternion(this.handRotation).invert();
        mesh.quaternion.copy(this.handRotation).multiply(this.hero.root.quaternion);
      }
    }
    this.hero.cloth?.update(this.clock + t);
    this.hero.updateHair(this.clock + t);
    this.head.localToWorld(this.target.set(0, 0.122, -0.094));
    const root = this.hero.root.position;
    // Ease in from the knee impact, sweep past the shoulder, then spend the
    // last beat drifting into the portrait. Interpolate distance in log space
    // so the acceleration reads through the camera's change of magnification.
    const beat = .86 * ease(t, 1.05, 2.78) + .14 * ease(t, 2.0, 3.62);
    const lens = lerp(Math.max(1, this.camera.aspect), 1, beat);
    if (this.camera.zoom !== lens) {
      this.camera.zoom = lens;
      this.camera.updateProjectionMatrix();
    }
    const startRadius = Math.hypot(this.from.x - root.x, this.from.z - root.z);
    const endRadius = 3.15;
    const radius = Math.exp(lerp(Math.log(Math.max(.001,startRadius)), Math.log(endRadius), beat));
    const zoom = Math.abs(startRadius-endRadius) > .001
      ? (startRadius-radius)/(startRadius-endRadius) : beat;
    const yaw0 = Math.atan2(this.from.x - root.x, this.from.z - root.z);
    const yaw1 = this.hero.root.rotation.y + Math.PI + 0.67;
    const yaw = yaw0 + Math.atan2(Math.sin(yaw1-yaw0), Math.cos(yaw1-yaw0))*beat;
    this.camera.position.set(
      lerp(root.x, this.target.x, zoom) + radius * Math.sin(yaw),
      lerp(this.from.y, this.target.y + 0.47, zoom),
      lerp(root.z, this.target.z, zoom) + radius * Math.cos(yaw),
    );
    this.target.y -= 0.10 * zoom;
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
    this.grip.add(this.weapon);
    this.weapon.position.copy(this.gripOffset);
    this.weapon.quaternion.copy(this.gripRotation);
    for (const {mesh,sleeve,original,cuff} of this.hands) {
      sleeve.traverse(n => { if (n instanceof T.Mesh) n.material = original; });
      mesh.removeFromParent();
      mesh.geometry.dispose();
      (mesh.material as T.Material).dispose();
      cuff.dispose();
    }
    this.face.traverse(node => {
      if (node instanceof T.Mesh) node.material = this.originalFace;
    });
    this.bleedingFace.dispose();
  }
}
