import { chance } from "./chance";
import { Frustum, MathUtils, PerspectiveCamera, Vector3 } from "three";
import type { BossRewards } from "./bossRewards";
import type { TreeSlot } from "./trees";

export const gameplayFar = 200;
const duelPitch = MathUtils.degToRad(49);
const approachPitch = MathUtils.degToRad(26);
const maxRange = 26;

export function bossZoom(gameplayZoom: number) {
  return Math.min(1.12, .86 * gameplayZoom);
}

export function placeBossOffscreen(entry: Vector3, player: Vector3, yaw: number, frustum: Frustum, radius: number,
  minDistance=12, trees:readonly TreeSlot[]=[]) {
  const flank = chance() < .5 ? 1 : -1;
  const bearings = [0, flank*Math.PI/4, -flank*Math.PI/4, flank*Math.PI/2, -flank*Math.PI/2];
  const origin = new Vector3(player.x, 0, player.z), direction = new Vector3();
  let nearest = Infinity, bestCost = Infinity, heading = yaw;
  // Find where the entire boss clears a frustum plane on each approach.
  // Sprinting or gliding can expose much more ground ahead than to the sides.
  for (const bearing of bearings) {
    const candidate = yaw + bearing;
    direction.set(-Math.sin(candidate), 0, -Math.cos(candidate));
    let distance=Infinity;
    for (const plane of frustum.planes) {
      const outward = -plane.normal.dot(direction);
      if (outward <= 0) continue;
      distance=Math.min(distance,Math.max(minDistance,(plane.distanceToPoint(origin)+radius+.25)/outward));
    }
    // Prefer an open lane so the approach and the lion's face stay visible
    // above the fighter when the camera swings behind them.
    let cost=distance;
    for(const {mesh,key,top} of trees) {
      if(!key || top)continue;
      const dx=mesh.position.x-player.x, dz=mesh.position.z-player.z;
      const along=MathUtils.clamp(dx*direction.x+dz*direction.z,-2,distance);
      const gap=Math.hypot(dx-along*direction.x,dz-along*direction.z);
      cost+=4*Math.max(0,3.5*mesh.scale.x-gap);
    }
    if(cost<bestCost){
      bestCost=cost;
      nearest=distance;
      heading=candidate;
    }
  }
  entry.set(player.x - Math.sin(heading)*nearest, 0, player.z - Math.cos(heading)*nearest);
  return heading + Math.PI;
}

interface CameraSubject {
  readonly size: number;
  cameraLandmarks(center: Vector3, points: Vector3[]): void;
}

export class BossCamera {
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
    return this.frame(camera,target,player,19.5+1.5*sprint,1.35*boss.size,.68*boss.size,shakeX,shakeY,dt);
  }

  followKeeper(camera: PerspectiveCamera, target: Vector3, player: Vector3, keeper: BossRewards,
    baseRange: number, dt: number) {
    keeper.cameraLandmarks(this.subject,this.landmarks);
    return this.frame(camera,target,player,baseRange,.85,.48,0,0,dt,.54+.32*keeper.groundFocus);
  }

  private frame(camera: PerspectiveCamera, target: Vector3, player: Vector3, baseRange: number,
    subjectRadius: number, landmarkRadius: number, shakeX: number, shakeY: number, dt: number, focusWeight=.54) {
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
    const pursuitPitch = MathUtils.clamp(Math.atan(tangent) + MathUtils.degToRad(4),approachPitch,duelPitch);
    const pitch = MathUtils.lerp(duelPitch,pursuitPitch,MathUtils.smoothstep(separation,8,23));
    const tilt = MathUtils.damp(Math.atan2(this.offset.y,Math.hypot(this.offset.x,this.offset.z)),pitch,4,dt);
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
