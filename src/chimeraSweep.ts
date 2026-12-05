import * as T from "three";

const ease = T.MathUtils.smootherstep;
export const wideSweep = { wind: 1.14, rush: 1.02, rest: 1.18, speed: 1.45, damage: 26 };
export type LionMove = "bite" | "swipe" | "sweep";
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
export class LionContact {
  private readonly previous = [new T.Vector3(), new T.Vector3()];
  private readonly previousPlayer = new T.Vector3();
  private readonly start = new T.Vector3();
  private readonly motion = new T.Vector3();
  private readonly closest = new T.Vector3();
  private progress = -1;
  readonly direction = new T.Vector2();

  reset() {
    this.progress = -1;
    this.direction.set(0,0);
  }

  advance(move: LionMove, base: T.Vector3, tip: T.Vector3, player: T.Vector3, progress: number) {
    const [open, close] = contactWindows[move];
    const span = progress - this.progress;
    let hit = false;
    if (this.progress >= 0 && span > 0 && progress >= open && this.progress <= close) {
      const from = Math.max(0, (open-this.progress)/span);
      const to = Math.min(1, (close-this.progress)/span);
      for (let i = 0; i < 2; i++) {
        const point = i === 0 ? base : tip;
        this.start.subVectors(this.previous[i],this.previousPlayer);
        this.motion.subVectors(point,player).sub(this.start);
        // First minimize horizontal distance to the upright axis. If that
        // falls above or below the shaft, minimize distance to that end cap.
        const a=this.start, d=this.motion;
        const horizontal=d.x*d.x+d.z*d.z;
        let t=T.MathUtils.clamp(-(a.x*d.x+a.z*d.z)/Math.max(horizontal,1e-10),from,to);
        const y=a.y+t*d.y, cap=T.MathUtils.clamp(y,.35,1.54);
        if (y!==cap) t=T.MathUtils.clamp(-(a.dot(d)-cap*d.y)/Math.max(d.lengthSq(),1e-10),from,to);
        this.closest.copy(a).addScaledVector(d,t);
        this.closest.y-=T.MathUtils.clamp(this.closest.y,.35,1.54);
        const weaponRadius = move==="bite" ? (i===0 ? .39 : .32) : (i===0 ? .26 : .20);
        if (this.closest.lengthSq() <= (.34+weaponRadius)**2) {
          this.direction.set(point.x-this.previous[i].x,point.z-this.previous[i].z).normalize();
          hit=true;
          break;
        }
      }
    }
    this.previous[0].copy(base);
    this.previous[1].copy(tip);
    this.previousPlayer.copy(player);
    this.progress=progress;
    return hit;
  }
}
