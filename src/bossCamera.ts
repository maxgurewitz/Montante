import { MathUtils, PerspectiveCamera, Vector3 } from "three";
import type { BossRewards } from "./bossRewards";

export const gameplayFar = 200;
const duelPitch = MathUtils.degToRad(49);
// Where there is a far land, the view goes low enough to show it behind a boss
// that is some way off.
const outlookPitch = MathUtils.degToRad(11), skyShare = MathUtils.degToRad(8);
const approachPitch = MathUtils.degToRad(26);
const maxRange = 26;

export function bossZoom(gameplayZoom: number) {
  return Math.min(1.12, .86 * gameplayZoom);
}

interface CameraSubject {
  readonly size: number;
  cameraLandmarks(center: Vector3, points: Vector3[]): void;
}

export class BossCamera {
  outward = false;
  // A fixture may choose how steeply it looks down, in degrees. By itself it goes by how
  // far the two stand apart. Any flatter, and the grass would hide them.
  steady?: number;
  static readonly flattest = 5;
  private readonly subject = new Vector3();
  private readonly landmarks = [new Vector3(), new Vector3(), new Vector3()];
  private readonly fighter = new Vector3();
  private readonly focus = new Vector3();
  private readonly offset = new Vector3();
  private readonly back = new Vector3();
  private readonly right = new Vector3();
  private readonly up = new Vector3();

  follow(camera: PerspectiveCamera, target: Vector3, player: Vector3, boss: CameraSubject,
    sprint: number, shakeX: number, shakeY: number, dt: number) {
    boss.cameraLandmarks(this.subject, this.landmarks);
    return this.frame(camera,target,player,19.5+1.5*sprint,1.35*boss.size,.68*boss.size,shakeX,shakeY,dt,.54,this.steady);
  }

  followKeeper(camera: PerspectiveCamera, target: Vector3, player: Vector3, keeper: BossRewards,
    baseRange: number, dt: number, steady?: number) {
    keeper.cameraLandmarks(this.subject,this.landmarks);
    return this.frame(camera,target,player,baseRange,.85,.48,0,0,dt,.54+.32*keeper.groundFocus,steady);
  }

  private frame(camera: PerspectiveCamera, target: Vector3, player: Vector3, baseRange: number,
    subjectRadius: number, landmarkRadius: number, shakeX: number, shakeY: number, dt: number, focusWeight=.54, steady?: number) {
    this.fighter.copy(player).y += 1;
    this.offset.subVectors(camera.position, target);
    const distance = Math.min(this.offset.length(), maxRange);
    let yaw = Math.atan2(this.offset.x, this.offset.z);
    const dx = player.x-this.subject.x, dz = player.z-this.subject.z;
    const separation = Math.hypot(dx,dz);
    // Hold the orbit when the boss passes directly over the fighter. As it
    // clears them, turn around the short arc without whipping the view 180°.
    const turn = Math.atan2(dx,dz)-yaw;
    const step = Math.atan2(Math.sin(turn),Math.cos(turn)) * -Math.expm1(-6*dt);
    yaw += MathUtils.clamp(step,-3.1*dt,3.1*dt) * MathUtils.smoothstep(separation,.8,2.6);
    const tangent = Math.tan(MathUtils.degToRad(camera.fov/2))/camera.zoom;
    // Keep the upper edge of wide phone lenses on the ground during a chase.
    const pursuitPitch = this.outward ? Math.max(outlookPitch,Math.atan(tangent)-skyShare) : MathUtils.clamp(Math.atan(tangent) + MathUtils.degToRad(4),approachPitch,duelPitch);
    const pitch = MathUtils.lerp(duelPitch,pursuitPitch,this.outward ? MathUtils.smoothstep(separation,8,17) : MathUtils.smoothstep(separation,8,23));
    const chosen = steady === undefined ? pitch : MathUtils.degToRad(Math.max(BossCamera.flattest,steady));
    const tilt = MathUtils.damp(Math.atan2(this.offset.y,Math.hypot(this.offset.x,this.offset.z)),chosen,4,dt);
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    this.back.set(sin*Math.cos(tilt),Math.sin(tilt),cos*Math.cos(tilt));
    this.right.set(cos,0,-sin);
    this.up.crossVectors(this.back,this.right);

    // Frame both at fighting distance. At long range, look along the ground
    // toward the boss while keeping the action around the fighter readable.
    this.offset.subVectors(this.subject,this.fighter).multiplyScalar(focusWeight).clampLength(0,8);
    this.focus.copy(this.fighter).add(this.offset);
    this.focus.x += shakeX;
    this.focus.y += shakeY;
    target.lerp(this.focus,-Math.expm1(-7*dt));

    const horizontal = tangent*camera.aspect*.85, vertical = tangent*.76;
    // Limit the pan on the narrow screen axis even while the orbit is turning.
    // Depth to the fighter is range + offset·back. Solve for the range that
    // would put the fighter on the edge of the inner framing area.
    this.offset.subVectors(target,this.fighter);
    const playerFit = Math.max(Math.abs(this.offset.dot(this.right))/(horizontal*.76),
      Math.abs(this.offset.dot(this.up))/(vertical*.61)) - this.offset.dot(this.back);
    if (playerFit > distance) target.copy(this.fighter).addScaledVector(this.offset,distance/playerFit);
    // For each frustum side, a sphere needs its radius in clearance along the normal.
    const hPad = Math.hypot(1,horizontal), vPad = Math.hypot(1,vertical);
    const fit = (point: Vector3, radius: number) => {
      const offset = this.offset.subVectors(point,target);
      return offset.dot(this.back) + Math.max(
        (Math.abs(offset.dot(this.right))+radius*hPad)/horizontal,
        (Math.abs(offset.dot(this.up))+radius*vPad)/vertical,
      );
    };
    let wanted = Math.max(baseRange, fit(this.fighter,1.18), fit(this.subject,subjectRadius));
    for (const point of this.landmarks) wanted = Math.max(wanted,fit(point,landmarkRadius));
    wanted = Math.min(wanted,maxRange);
    const range = MathUtils.damp(distance,wanted,wanted>distance ? 5.5 : 2.4,dt);
    camera.position.copy(target).addScaledVector(this.back,range);
    camera.lookAt(target);
    return yaw;
  }
}
