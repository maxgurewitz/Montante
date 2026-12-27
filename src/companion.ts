import type { Vector2 } from "three";
import { chance } from "./chance";

// Plays the second fighter with the same controls as a person: a direction to
// walk, a direction to swing, and a leap. It sees only what is on the field.
export type Spot = { x: number; z: number };
export type Foe = Spot & {
  // Identifies the same enemy from one look to the next.
  id: object;
  radius: number;
  // Seconds until its current attack lands. Undefined while it isn't attacking.
  landsIn?: number;
  ranged: boolean;
  huntsMe: boolean;
};
export type Sight = {
  me: Spot & { swinging: boolean; airborne: boolean; helpless: boolean; canLeap: boolean; reach: number };
  partner: Spot & { down: boolean; swinging: boolean };
  foes: Foe[];
  // A shot in the air that will pass close by.
  incoming?: { dx: number; dz: number };
  // A place to be when there is nothing to fight.
  post?: Spot;
};
export type Orders = { strike?: number; leap?: boolean };

const heading = (dx: number, dz: number) => Math.atan2(-dx, -dz);

export class Companion {
  readonly world = true;
  readonly jumpHeld = false;
  heading = 0;
  private x = 0;
  private z = 0;
  private flank = 1;
  private flankFor = 0;
  private rest = 0;
  private judged?: object;
  private dodges = false;
  private evading = 0;

  movement(out: Vector2) { return out.set(this.x, this.z); }
  sighting() { return undefined; }

  private toward(dx: number, dz: number, pace = 1) {
    const length = Math.hypot(dx, dz) || 1;
    this.x = dx / length * pace;
    this.z = dz / length * pace;
  }
  stop() { this.x = this.z = 0; }

  think(sight: Sight, dt: number): Orders {
    const { me, partner, foes } = sight;
    this.rest = Math.max(0, this.rest - dt);
    this.evading = Math.max(0, this.evading - dt);
    if ((this.flankFor -= dt) <= 0) {
      this.flank = chance() < .5 ? -1 : 1;
      this.flankFor = 1.6 + 2.4 * chance();
    }
    if (me.helpless) { this.stop(); return {}; }
    const from = (p: Spot) => Math.hypot(p.x - me.x, p.z - me.z);
    const apart = from(partner);

    // Get out of the way of a blow it has noticed. It misreads about one in
    // three, so it takes hits like anyone else.
    const danger = foes.find(f => f.huntsMe && f.landsIn !== undefined && f.landsIn < .30 && from(f) < f.radius + 2.2);
    if (danger && this.judged !== danger.id) {
      this.judged = danger.id;
      this.dodges = chance() < .68;
    } else if (!danger) this.judged = undefined;
    if (danger && this.dodges && !me.airborne && !me.swinging) {
      const dx = me.x - danger.x, dz = me.z - danger.z;
      this.toward(dx * .35 - dz * this.flank, dz * .35 + dx * this.flank);
      if (this.evading === 0 && me.canLeap) { this.evading = .7; return { leap: true }; }
      return {};
    }
    if (this.evading > .35) return {};
    if (sight.incoming && !me.airborne) {
      this.toward(-sight.incoming.dz * this.flank, sight.incoming.dx * this.flank);
      return {};
    }

    const foe = foes.map(f => {
      // Finish what is close, share out the pack, and guard a fallen partner.
      const near = Math.hypot(f.x - partner.x, f.z - partner.z);
      return { f, d: from(f), cost: from(f) + (f.huntsMe ? -1.2 : 0) + (partner.down ? .8 * near : apart > 13 ? near : 0) };
    }).sort((a, b) => a.cost - b.cost)[0];

    // Standing beside a fallen partner revives them. Swing at whatever
    // comes near without walking away from the body.
    if (partner.down) {
      if (apart > 1.15) this.toward(partner.x - me.x, partner.z - me.z);
      else this.stop();
      if (foe && !me.swinging && foe.d < foe.f.radius + me.reach) return this.swing(foe.f, me);
      return {};
    }
    if (foe && (foe.d < 15 || !sight.post)) {
      const { f, d } = foe, dx = f.x - me.x, dz = f.z - me.z;
      const range = f.radius + me.reach;
      if (d > range) {
        // Curve in rather than running straight down the line of its attack.
        const curve = d < 7 ? .34 * this.flank : 0;
        this.toward(dx - dz * curve, dz + dx * curve);
      } else if (me.swinging) this.toward(-dz * this.flank, dx * this.flank, .45);
      else if (this.rest > 0) this.toward(-dx * .55 - dz * this.flank, -dz * .55 + dx * this.flank, .8);
      if (d < range + .55 && !me.swinging && this.rest === 0) return this.swing(f, me);
      return {};
    }
    const post = sight.post;
    if (post && from(post) > .55) this.toward(post.x - me.x, post.z - me.z, Math.min(1, .28 + from(post) * .16));
    else this.stop();
    return {};
  }
  private swing(f: Foe, me: Spot): Orders {
    this.heading = heading(f.x - me.x, f.z - me.z);
    this.rest = .16 + .42 * chance();
    return { strike: this.heading };
  }
}
