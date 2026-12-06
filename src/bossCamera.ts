import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import type { Chimera } from "./chimera";

export const gameplayFar = 200;
const pitch = MathUtils.degToRad(49);

export class BossCamera {
  private readonly torso = new Vector3();
  private readonly heads = [new Vector3(), new Vector3(), new Vector3()];
  private readonly fighter = new Vector3();
  private readonly focus = new Vector3();
  private readonly offset = new Vector3();
  private readonly back = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();

  follow(camera: PerspectiveCamera, target: Vector3, player: Vector3, boss: Chimera,
    sprint: number, shakeX: number, shakeY: number, dt: number) {
    boss.cameraLandmarks(this.torso, this.heads);
    this.fighter.copy(player).y += 1;
    this.offset.subVectors(camera.position, target);
    const distance = this.offset.length();
    let yaw = Math.atan2(this.offset.x, this.offset.z);
    const dx = player.x-this.torso.x, dz = player.z-this.torso.z;
    const separation = Math.hypot(dx,dz);
    // Hold the orbit when the boss passes directly over the fighter. As it
    // clears them, turn around the short arc without whipping the view 180°.
    const turn = Math.atan2(dx,dz)-yaw;
    const step = Math.atan2(Math.sin(turn),Math.cos(turn)) * -Math.expm1(-6*dt);
    yaw += MathUtils.clamp(step,-3.1*dt,3.1*dt) * MathUtils.smoothstep(separation,.8,2.6);
    const tilt = MathUtils.damp(Math.atan2(this.offset.y,Math.hypot(this.offset.x,this.offset.z)),pitch,4,dt);
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    this.back.set(sin*Math.cos(tilt),Math.sin(tilt),cos*Math.cos(tilt));
    this.right.set(cos,0,-sin);
    this.up.crossVectors(this.back,this.right);

    this.focus.lerpVectors(this.fighter,this.torso,.54);
    this.focus.x += shakeX;
    this.focus.y += shakeY;
    target.lerp(this.focus,-Math.expm1(-7*dt));

    // Fit both actors inside the playable part of the screen. For each
    // frustum side, a sphere needs its radius in clearance along the normal.
    const tangent = Math.tan(MathUtils.degToRad(camera.fov/2))/camera.zoom;
    const horizontal = tangent*camera.aspect*.85, vertical = tangent*.76;
    const hPad = Math.hypot(1,horizontal), vPad = Math.hypot(1,vertical);
    const fit = (point: Vector3, radius: number) => {
      const offset = this.offset.subVectors(point,target);
      return offset.dot(this.back) + Math.max(
        (Math.abs(offset.dot(this.right))+radius*hPad)/horizontal,
        (Math.abs(offset.dot(this.up))+radius*vPad)/vertical,
      );
    };
    let wanted = Math.max(19.5+1.5*sprint, fit(this.fighter,1.18), fit(this.torso,1.35*boss.size));
    for (const head of this.heads) wanted = Math.max(wanted,fit(head,.68*boss.size));
    const range = MathUtils.damp(distance,wanted,wanted>distance ? 5.5 : 2.4,dt);
    camera.position.copy(target).addScaledVector(this.back,range);
    camera.lookAt(target);
    const far = Math.max(gameplayFar,50*Math.ceil((range+separation+12)/50));
    if (camera.far!==far) { camera.far=far; camera.updateProjectionMatrix(); }
    return yaw;
  }
}
