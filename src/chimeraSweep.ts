import * as T from "three";
import { type Columns, fixed, num, vec2, vec3 } from "./rules/columns";

const ease = T.MathUtils.smootherstep;
export const wideSweep = { wind: 1.14, rush: 1.02, rest: 1.18, speed: 1.45, damage: 26 };
export const lionMoves = ["bite", "swipe", "sweep"] as const;
export type LionMove = typeof lionMoves[number];
const contactWindows = {
  bite: [.43, .84],
  swipe: [.27, .75],
  sweep: [.15, .73],
} as const;

// Coordinates are mirrored for the two forelegs, in the frame the lion
// committed to at windup. The paw opens out first, then cuts across the chest.
export function sampleSweep(load: number, progress: number, reachAtContact: number) {
  const raised = ease(load,.08,.92) * (1-ease(progress,.73,1));
  const arc = ease(progress,.12,.76);
  const angle = T.MathUtils.lerp(1.65,-1.32,arc);
  const reach = reachAtContact*(.68+.32*ease(progress,.025,.25));
  return {
    raised, arc, angle,
    twist: raised*(-.58 + 1.43*arc),
    x: .08 + Math.sin(angle)*reach,
    y: .76 + .15*Math.sin(Math.PI*arc) - .25*arc,
    z: -.73 - Math.cos(angle)*reach,
  };
}

// Test both parts of the moving weapon (pad and claws, or upper and lower
// jaws) against the player's upright capsule in the player's moving frame.
// It remembers where both parts were at the last tick, to sweep from there.
const start = new T.Vector3(), motion = new T.Vector3(), closest = new T.Vector3();
export const lionContact = {
  previous: fixed(vec3(), 2), previousPlayer: vec3(), progress: num(-1), direction: vec2(),
};
export type LionContact = Columns<typeof lionContact>;

export function resetClaw(claw: LionContact, e: number) {
  claw.progress[e] = -1;
  claw.direction.at(e).set(0,0);
}

export function advanceClaw(claw: LionContact, e: number, move: LionMove, base: T.Vector3, tip: T.Vector3, player: T.Vector3, progress: number) {
  const [open, close] = contactWindows[move];
  const span = progress - claw.progress[e];
  let hit = false;
  if (claw.progress[e] >= 0 && span > 0 && progress >= open && claw.progress[e] <= close) {
    const from = Math.max(0, (open-claw.progress[e])/span);
    const to = Math.min(1, (close-claw.progress[e])/span);
    for (let i = 0; i < 2; i++) {
      const point = i === 0 ? base : tip;
      start.subVectors(claw.previous.at(e * 2 + i),claw.previousPlayer.at(e));
      motion.subVectors(point,player).sub(start);
      // First minimize horizontal distance to the upright axis. If that
      // falls above or below the shaft, minimize distance to that end cap.
      const a=start, d=motion;
      const horizontal=d.x*d.x+d.z*d.z;
      let t=T.MathUtils.clamp(-(a.x*d.x+a.z*d.z)/Math.max(horizontal,1e-10),from,to);
      const y=a.y+t*d.y, cap=T.MathUtils.clamp(y,.35,1.54);
      if (y!==cap) t=T.MathUtils.clamp(-(a.dot(d)-cap*d.y)/Math.max(d.lengthSq(),1e-10),from,to);
      closest.copy(a).addScaledVector(d,t);
      closest.y-=T.MathUtils.clamp(closest.y,.35,1.54);
      const weaponRadius = move==="bite" ? (i===0 ? .39 : .32) : (i===0 ? .26 : .20);
      if (closest.lengthSq() <= (.34+weaponRadius)**2) {
        claw.direction.at(e).set(point.x-claw.previous.x[e * 2 + i],point.z-claw.previous.z[e * 2 + i]).normalize();
        hit=true;
        break;
      }
    }
  }
  claw.previous.at(e * 2 + 0).copy(base);
  claw.previous.at(e * 2 + 1).copy(tip);
  claw.previousPlayer.at(e).copy(player);
  claw.progress[e] = progress;
  return hit;
}

