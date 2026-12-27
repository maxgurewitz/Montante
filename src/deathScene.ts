import { Mesh, Vector3, type Camera, type Scene, type ShaderMaterial } from "three";
import { BloodFilm, BloodTrail, type BloodSpill } from "./blood";
import type { Figure } from "./figures";
import type { DeathDrag } from "./deathDrag";
import { groundY } from "./world";

export class DeathScene {
  private readonly film = new BloodFilm(1);
  private readonly anchor = new Vector3();
  private readonly tracked: Vector3;
  private readonly sword;
  private readonly grip;
  private readonly gripOffset;
  private readonly gripRotation;
  private readonly neck;
  private readonly face: Mesh;
  private readonly originalFace: ShaderMaterial;
  private readonly bleedingFace: ShaderMaterial;
  private poolYaw = 0;
  private bleedTime = 0;
  private readonly trail?:BloodTrail;
  private readonly chest=new Vector3();

  constructor(private readonly hero: Figure, scene: Scene, private readonly waterContact?:BloodSpill["waterContact"],
    private readonly drag?:DeathDrag) {
    this.tracked = hero.root.position.clone();
    this.neck = hero.root.getObjectByName("head")!;
    this.face = this.neck.children[0] as Mesh;
    this.originalFace = this.face.material as ShaderMaterial;
    this.bleedingFace = this.originalFace.clone();
    this.bleedingFace.defines.EYE_BLOOD = 1;
    this.bleedingFace.uniforms = {...this.originalFace.uniforms, eyeBleedTime: {value: 0}};
    this.face.traverse(n => { if (n instanceof Mesh) n.material = this.bleedingFace; });
    this.sword = hero.bladeTip.parent!;
    this.grip = this.sword.parent!;
    this.gripOffset = this.sword.position.clone();
    this.gripRotation = this.sword.quaternion.clone();
    this.film.name = "player-blood-pool";
    scene.add(this.film);
    if(drag){
      this.trail=new BloodTrail(waterContact);
      scene.add(this.trail);
    }
  }

  get procession(){return this.bleedTime>=.22 ? this.drag : undefined;}

  update(dt: number, resting: boolean) {
    if (this.bleedTime >= 18) return;
    if (!this.bleedTime) {
      if (!resting || dt <= 0) return;
      const hip = this.hero.root.position;
      this.neck.getWorldPosition(this.anchor);
      this.poolYaw = Math.atan2(this.anchor.x - hip.x, this.anchor.z - hip.z);
      this.anchor.lerp(hip, .42).y = groundY + .004;
      this.trail?.start(this.anchor);
    }
    if(this.waterContact && this.bleedTime<4 &&
      (this.bleedTime===0 || Math.floor(6*this.bleedTime)!==Math.floor(6*(this.bleedTime+dt))))
      this.film.visible=!this.waterContact(this.anchor,.055,.12);
    this.bleedTime = Math.min(18, this.bleedTime + dt);
    this.bleedingFace.uniforms.eyeBleedTime.value = this.bleedTime;
    const radius = Math.sqrt(-Math.expm1(-this.bleedTime / 2.2));
    this.film.spot(0, this.anchor, .99 * radius, 1.36 * radius, this.poolYaw);
    // The shared film shader fades temporary splashes after eleven seconds.
    this.film.material.uniforms.age.value = Math.min(8, this.bleedTime);
    if(this.trail && this.drag?.pulling && !this.drag.departed){
      this.neck.getWorldPosition(this.chest).lerp(this.hero.root.position,.42);
      this.trail.extend(this.chest);
    }
  }

  leaveBlade(scene:Scene) {
    if(this.bladeLeft)return;
    // The returning camera can see past the edge where the procession exited.
    scene.attach(this.sword);
    this.hero.root.visible=false;
  }

  fadeBlood(amount:number) {
    // Reuse the film's final drying interval without restarting its spread.
    this.film.material.uniforms.age.value=11+amount;
    if(this.trail)this.trail.material.uniforms.strength.value=1-amount;
  }

  get showReplay() { return this.drag ? this.drag.departed : this.bleedTime>=2; }

  follow(camera: Camera, target: Vector3, dt: number) {
    if(this.procession)return;
    // Translate the existing gameplay view along the ground. Its height,
    // distance, aim angle and sprint framing all survive the impact.
    const hero = this.hero.root.position;
    const gain = -Math.expm1(-7 * dt);
    const dx = (hero.x - this.tracked.x) * gain, dz = (hero.z - this.tracked.z) * gain;
    this.tracked.x += dx;
    this.tracked.z += dz;
    camera.position.x += dx;
    camera.position.z += dz;
    target.x += dx;
    target.z += dz;
  }

  // The blade lies in the grass by itself, and nobody poses it any more.
  get bladeLeft() { return this.sword.parent !== this.grip; }

  dispose() {
    this.face.traverse(n => { if (n instanceof Mesh) n.material = this.originalFace; });
    this.bleedingFace.dispose();
    this.hero.root.visible=true;
    this.grip.add(this.sword);
    this.sword.position.copy(this.gripOffset);
    this.sword.quaternion.copy(this.gripRotation);
    this.film.removeFromParent();
    this.film.dispose();
    this.film.geometry.dispose();
    this.film.material.dispose();
    this.trail?.dispose();
  }
}
