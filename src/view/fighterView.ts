import * as T from "three";
import { AirWake } from "../airWake";
import { Absence } from "../apparition";
import type { BossRewards } from "../bossRewards";
import type { BloodReceiver } from "../blood";
import type { Blast } from "../cinderBombs";
import type { BloodPigment } from "../enemyWounds";
import { Fairy } from "../fairy";
import { FairyHealing } from "../fairyHealing";
import { fairyLight } from "../fairyLight";
import type { Slide } from "../footprints";
import { Figure } from "../figures";
import { GroundDirt } from "../groundDirt";
import { dress, dressCape, type Livery } from "../livery";
import { sprintSpeed, wingedSprintSpeed } from "../motion";
import { RageSteam } from "../rageSteam";
import { RidingCape } from "../ridingCape";
import { Handover } from "../rewardFitting";
import { refillPhase } from "../fairyRefill";
import { liftGuiding } from "../keeperVisit";
import { blast, drawOf } from "../rules/arsenal";
import type { Entity } from "../rules/ecs";
import { gaitOf, healthOf, isHere, liftOf, maxHealth, owns } from "../rules/fighter";
import { arena, Study, Away, Belongings, Bomb, BombBelt, BombCast, Downed, Drawing, flying, Gait, GiftWalk, Hound, Knocked, Leaping, Lift, Position, Refill, Runner, type Seat, Shoved,
  Sliding, SlamWave as Wave, Staggered, Swinging, Sword, TurnPlant, Wheeling, Whirling } from "../rules/schema";
import { heave, shoveArrival } from "../rules/tether";
import { step as tickSeconds } from "../rules/time";
import { wood } from "../rules/wood";
import type { Blow } from "../sever";
import { SlamWave } from "../slamWave";
import { FighterBlood } from "../spatter";
import { groundY } from "../world";
import { fallRollProgress } from "../playerKnockdown";
import { wheelSlide } from "../wheelingStroke";
import { whirlWeight } from "../whirlwind";
import { Kit } from "./kit";
import { HoundTrack, isPetted } from "./houndView";
import { Petting } from "../petting";
import { StanceTrack } from "./poses";
import { snowLies } from "../season";
import { wading } from "../snow";
import { dragBoots } from "../snowWade";
import type { Stage } from "./stage";

export interface Moment {
  // How long since the last frame.
  dt: number;
  // The moment on show, on the game's clock, and how far it lies between the
  // last two ticks.
  now: number;
  between: number;
  // Nobody has begun yet. Everyone stands where they are, and breathes.
  idle?: boolean;
}
// What happened by the last tick is shown a little later. Add this to an age.
export const behind = ({ between }: Moment) => (between - 1) * tickSeconds;

const { clamp, damp, smoothstep, smootherstep } = T.MathUtils;
// A slam from the ground hops.
const rebounds = (f: Entity) => Swinging.has(f) && Swinging.rebound[f] === 1;
const below = new T.Vector3(0, -1000, 0), stillness = new T.Vector2();
// Where she puts her hands: on the forehead, clear of the arms and the sword.
// And how far she comes in from the side where the sword isn't.
const forehead = new T.Vector3(.018, .158, -.142), aslant = .3;
const scolding = new T.Vector3(), turned = new T.Quaternion();

// Everything on the screen that belongs to one fighter: their body and kit,
// their fairy, and the wind, dust and blood that follow them.
export class FighterView {
  readonly figure = new Figure(false, 0);
  readonly fairy: Fairy;
  readonly livery: Livery;
  readonly dirt: GroundDirt;
  readonly kit: Kit;
  // Only the armbands bring it on, and no build has them (see armbands.ts).
  readonly steam?: RageSteam;
  readonly blood: FighterBlood;
  readonly track = new StanceTrack();
  // Their dog, for as long as they own its collar.
  readonly houndTrack = new HoundTrack();
  // Where they are on the screen now.
  readonly at = this.figure.root.position;
  readonly torso: T.Object3D;
  private readonly head: T.Object3D;
  // Seconds since they woke from the grass, for the bend in the air around them.
  wokenFor = Infinity;
  readonly wokenAt = new T.Vector3();
  // The lift that comes up for this fighter.
  lift?: BossRewards;
  // The grass a skid tears through, for its sound.
  skidStalks = 0;
  readonly wakes: readonly AirWake[];
  private readonly wind = new AirWake([.56, .81, .98]);
  private readonly gale = new AirWake([.42, .68, .90, 1.04], 14, .46, 1);
  private readonly sprint = new AirWake([-.21, 1.21], sprintSpeed);
  private readonly bootWind = new AirWake([-.06, 1.06], wingedSprintSpeed * .87, .34);
  private readonly shoulders: T.Object3D[];
  private readonly healing: FairyHealing;
  private readonly slamWave = new SlamWave();
  private readonly absence = new Absence(() => [this.figure.root, this.fairy.root, ...this.kit.hound ? [this.kit.hound.root] : []]);
  private handover?: Handover;
  // Their hand on the dog: how far down they are, and for how long.
  private petting?: Petting;
  private fondness = 0;
  // How much of that is still seen in what they do next.
  private rising = 0;
  private petted = 0;
  // How much longer the fairy has something to say to their face.
  private scolds = 0;
  // In the picture, and in this run at all.
  private seen = false;
  present = false;
  private readonly slide: Slide;
  // How far the boots have to be dragged through the snow by now.
  private deepness = 0;
  private readonly ploughs = [new T.Vector3(), new T.Vector3()].map(at => ({ at, on: false, gone: 0, run: 0 }));
  private cape?: RidingCape;
  private nextSplash = 0;
  private nextRustle = 0;
  private nextSheet = 0;
  private readonly attacker = new T.Object3D();
  private readonly mark = new T.Vector3();
  // Where the tip was a moment ago.
  private readonly tip = new T.Vector3();
  private readonly left = new T.Vector3();
  private readonly right = new T.Vector3();

  constructor(private readonly stage: Stage, readonly seat: Seat) {
    const { figure } = this, { scene } = stage, joint = (name: string) => figure.root.getObjectByName(name)!;
    this.livery = seat ? "bone" : "midnight";
    this.slide = stage.footprints.slide();
    dress(figure, this.livery);
    this.fairy = new Fairy(!!seat);
    this.torso = joint("spine");
    this.head = joint("head");
    this.shoulders = [joint("arm-left"), joint("arm-right")];
    this.wakes = [this.wind, this.gale, this.sprint, this.bootWind];
    // The baked light of the land falls on the fighter as well.
    figure.root.traverse(part => {
      if (part instanceof T.Mesh && part.material instanceof T.ShaderMaterial && part.material.uniforms.weather) part.material.defines.BAKED_FIGHTER = 1;
    });
    if (import.meta.env.DEV) this.steam = new RageSteam(this.head);
    this.healing = new FairyHealing(this.fairy, figure.root);
    const bind = (mesh: T.Mesh) => this.healing.bind(mesh);
    for (const { node } of figure.bones) bind(node.children[0] as T.Mesh);
    for (const plate of figure.outfit!.plates) bind(plate);
    this.blood = new FighterBlood(figure);
    this.dirt = new GroundDirt(figure.root);
    this.dirt.stone = (x, z) => stage.wilds?.stone(x, z);
    this.kit = new Kit(figure, stage, this.livery, bind);
    // Cut it while the game loads, not in the first picture.
    this.wearCape(true);
    scene.add(figure.root, this.fairy.root, this.healing.sparks, this.slamWave.mesh, this.dirt.mesh, ...this.steam ? [this.steam.mesh] : []);
  }
  get clock() { return this.stage.clock; }
  // What flares up around them now and then, for the shader compiler.
  get effects() {
    const { slamWave, healing, steam, kit: { bombs: { burst } } } = this;
    return [slamWave.mesh, healing.sparks, burst.smoke, burst.shards, burst.nails, ...steam ? [steam.mesh] : []];
  }
  get visible() { return this.figure.root.visible; }

  // Another run, or another place: nothing that clings to them comes along.
  reset(at: T.Vector3, fairyToo = true) {
    this.track.forget();
    this.houndTrack.forget();
    this.handover = undefined;
    this.fondness = this.rising = this.scolds = 0;
    this.at.copy(at);
    this.blood.reset();
    this.dirt.reset();
    this.steam?.reset();
    this.slamWave.reset();
    this.healing.finish();
    this.kit.bombs.reset(blast());
    this.kit.sync({ has: () => false });
    this.kit.showDog(false);
    for (const wake of this.wakes) wake.reset();
    this.figure.injuries!.setHealth(maxHealth);
    this.wokenFor = Infinity;
    this.absence.clear();
    this.seen = this.present = true;
    this.figure.root.visible = this.fairy.root.visible = true;
    if (fairyToo) this.fairy.reset(at);
  }
  // Nobody plays this fighter any more.
  hide() {
    this.absence.clear();
    this.seen = this.present = this.figure.root.visible = this.fairy.root.visible = false;
    this.fairy.root.position.copy(below);
    this.healing.finish();
    this.slamWave.reset();
    this.kit.bombs.reset();
    this.kit.sync({ has: () => false });
    this.kit.showDog(false);
    for (const wake of this.wakes) wake.reset();
  }

  // ---- The body
  draw(f: Entity, moment: Moment) {
    const { dt, between } = moment;
    this.attend(f, dt);
    if (!this.visible) {
      this.settle(f, dt);
      return;
    }
    this.track.update(dt);
    this.kit.sync({ has: gift => Belongings.gifts.has(f, gift) });
    this.kit.showDog(Hound.has(f));
    if (Hound.has(f)) {
      this.houndTrack.update(dt);
      this.kit.hound?.draw(f, this.houndTrack, moment, this.clock);
    }
    this.figure.injuries!.setHealth(healthOf(f));
    if (this.cape) this.cape.hang.reaching = Gait.grasp[f] > 0;
    // The Feather cloak needs both shoulders.
    this.wearCape(!owns(f, "feather-cloak") && GiftWalk.gift.of(f) !== "feather-cloak");
    if (!this.dressing(f, moment) && !this.pet(f, moment)) {
      this.track.lay(this.figure, between, hero => {
        dragBoots(hero, this.deepness);
        if (this.rising) this.petting!.leave(hero, smootherstep(this.rising, 0, 1));
      });
      if (moment.idle) this.figure.animate(this.clock, 0, -1, 1, 0);
      this.settleCloth(Runner.stride[f], Gait.glide[f], Knocked.has(f) ? fallRollProgress(Knocked, f) : undefined);
    }
    this.figure.root.updateMatrixWorld(true);
    this.blood.land();
    this.kit.calmGem(dt);
    this.wind.material.uniforms.drunk.value = Math.min(1, 1.3 * this.figure.drunk.value.y);
    this.carryArms(f, moment);
    this.stir(f, dt);
    this.wade(f, dt);
    this.wokenFor += dt;
  }
  private wearCape(on: boolean) {
    const { figure, healing } = this;
    if (on === !!figure.cape) return;
    if (on && !this.cape) {
      this.cape = new RidingCape(figure);
      const parts = [this.cape.mesh, ...this.cape.trimmings];
      dressCape(parts, this.livery);
      // The crest on the back tells the two apart: the sun on black and
      // crimson, and the moon on green and amber.
      this.cape.embroider(this.livery === "bone" ? "moon" : "sun");
      for (const part of parts) healing.bind(part);
    }
    figure.wearCape(on ? this.cape : undefined);
    if (on) figure.injuries!.cover(figure.root.getObjectByName("cape")!);
    this.blood.dress();
  }
  // The dog alone, where it is at this very moment. The rest of them lies still.
  drawHound(f: Entity, moment: Moment) {
    const { hound } = this.kit;
    if (!hound?.root.visible || !Hound.has(f)) return;
    this.houndTrack.take(f);
    hound.draw(f, this.houndTrack, moment, this.clock);
  }
  // The cloak and the hair have a life of their own. The rules know nothing of it.
  settleCloth(speed: number, glide?: number, roll?: number) {
    const { figure, clock } = this;
    if (roll === undefined) figure.cloth?.update(clock, speed, glide);
    else figure.cloth?.update(clock, 0, 0, roll);
    figure.updateHair(clock);
  }
  // A fighter whose player has lost the connection turns translucent, and
  // fades out if they stay away too long.
  private attend(f: Entity, dt: number) {
    const seen = this.absence.update(dt, !isHere(f) ? "gone" : Away.has(f) ? "away" : "here");
    if (seen !== this.seen) {
      this.seen = seen;
      this.figure.root.visible = this.fairy.root.visible = seen;
      if (this.kit.hound) this.kit.hound.root.visible = seen && Hound.has(f);
      if (seen) this.fairy.reset(Position.at(f));
    }
  }
  // A fighter at the keeper's cloth is posed here. The rules only count how
  // long they have been putting it on. Returns whether they are.
  private dressing(f: Entity, moment: Moment) {
    const { lift, figure, clock, handover } = this, gift = GiftWalk.has(f) ? GiftWalk.gift.of(f) : undefined;
    if (handover && gift !== handover.slot.id) {
      handover.finish(owns(f, handover.slot.id));
      this.handover = undefined;
    }
    const slot = gift && lift?.slots.find(({ id }) => id === gift);
    if (!slot) return false;
    this.handover ??= new Handover(lift!, slot, figure, this.kit.fitting(slot),
      (before, now) => this.stage.sound.fitItem(slot.id, before, now, slot.id === "grafted-point" ? slot.mark : this.at));
    if (GiftWalk.elapsed[f] < 0) return false;
    const elapsed = Math.max(0, GiftWalk.elapsed[f] + behind(moment));
    this.track.place(figure.root, moment.between);
    const pickup = this.handover.pose(elapsed);
    figure.animate(clock, Runner.stride[f], -1, Sword.side[f], Runner.hurt[f], { ...gaitOf(f, {}), pickup });
    figure.root.updateMatrixWorld(true);
    this.handover.carry(elapsed, GiftWalk.claimed[f] === 1);
    return true;
  }
  // Down on their haunches beside the dog, with a hand on its head. The rules
  // only say that they are at it. Returns whether they are.
  private pet(f: Entity, moment: Moment) {
    const { figure, kit: { hound } } = this, { dt } = moment, busy = Swinging.has(f) || Leaping.has(f) || Knocked.has(f) || Staggered.has(f) || Whirling.has(f) ||
      Drawing.has(f) || BombCast.has(f) || Downed.has(f) || GiftWalk.has(f) || !!Gait.special.of(f);
    if (!hound || busy || !isPetted(f)) {
      // Up again without a word, and quicker still with the sword.
      this.rising = this.fondness ? 1 : Math.max(0, this.rising - dt / (busy ? .12 : .30));
      this.fondness = this.petted = 0;
      return false;
    }
    this.rising = 0;
    this.fondness = Math.min(1, this.fondness + dt / .6);
    this.petting ??= new Petting(figure, hound.model);
    this.petted += dt;
    this.track.place(figure.root, moment.between);
    figure.root.updateMatrixWorld(true);
    figure.animate(this.clock, Runner.stride[f], -1, Sword.side[f], Runner.hurt[f], { ...gaitOf(f, {}), pickup: this.petting.sample(this.petted, this.fondness) });
    this.petting.remember();
    hound.bliss = this.petting.bliss();
    return true;
  }
  private carryArms(f: Entity, moment: Moment) {
    const { dt, now } = moment, { bombs: belt, pistol } = this.kit;
    belt.hold(this.figure, BombCast.has(f) && !BombCast.released[f] && BombBelt.has(f) && now >= BombBelt.readyAt[f]);
    belt.update(dt, now, flying.bombs.list().filter(e => Bomb.by[e] === f).map(e => ({ slot: Bomb.slot[e], from: Bomb.from.at(e),
      target: Bomb.target.at(e), thrownAt: Bomb.thrownAt[e], duration: Bomb.duration[e] })));
    pistol?.show(now, Drawing.has(f) ? drawOf(f) : undefined, wood.projectileContact, Gait.grasp[f],
      { knockedAt: Gait.knockedAt[f], knockOut: Gait.knockOut[f], slip: Gait.slip[f], sweep: Gait.sweep[f] });
    pistol?.update(now);
    const wave = Wave.has(f) ? { center: Wave.center.at(f), radius: Wave.radius[f], age: Wave.age[f], strike: Wave.strike[f] } : undefined;
    this.slamWave.show(wave, behind(moment), (center, distance, radius) => this.dirt.waveCrest(center, distance, radius));
  }

  // ---- Wind and dust
  private stir(f: Entity, dt: number) {
    const { figure, at, shoulders } = this, gait = gaitOf(f, {}), velocity = Runner.velocity.at(f), live = Sword.live[f] === 1;
    const winged = owns(f, "feathered-moccasins"), speed = velocity.length(), falling = Knocked.has(f), leaping = Leaping.has(f);
    const spin = Whirling.has(f) ? Whirling.direction[f] * whirlWeight(Whirling, f) : 0;
    this.dirt.update(dt, velocity, Runner.motion.at(f), gait, !leaping && !rebounds(f) && !falling, winged);
    this.steam?.update(dt, this.clock);
    this.wind.update(dt, live && !spin, figure.bladeHeel, figure.bladeTip);
    this.gale.update(dt, live && spin !== 0, figure.bladeHeel, figure.bladeTip, 1.42 * Math.abs(spin));
    const breeze = falling ? 0 : smoothstep(Runner.stride[f], .76, 1);
    const boost = winged && !leaping && !gait.plant && !falling ? smootherstep(speed, sprintSpeed * 1.06, wingedSprintSpeed) : 0;
    if (boost) {
      const dx = velocity.x / speed, dz = velocity.y / speed, sway = .035 * Math.sin(gait.phase);
      this.left.set(at.x - .23 * dz - .16 * dx, groundY + .30 + sway, at.z + .23 * dx - .16 * dz);
      this.right.set(at.x + .23 * dz - .16 * dx, groundY + .30 - sway, at.z - .23 * dx - .16 * dz);
    }
    this.bootWind.updatePoints(dt, boost > 0, this.left, this.right, boost * 1.32);
    this.sprint.update(dt, breeze > 0, shoulders[0], shoulders[1], (.78 + .45 * boost) * breeze);
  }
  // How hard he scrapes over the ground, sliding past somebody or planting a boot to turn.
  private scrapes(f: Entity) {
    return Sliding.has(f) ? .9 * wheelSlide(Wheeling, f) * Math.min(1, Runner.velocity.at(f).length() / 4) : Gait.skid[f];
  }
  // Grass bends, water parts and the ground tears under them.
  private wade(f: Entity, dt: number) {
    const { stage, at, dirt, clock } = this, { ponds, sound } = stage, velocity = Runner.velocity.at(f), leaping = Leaping.has(f);
    const speed = velocity.length(), effort = Math.min(1, speed / sprintSpeed), aloft = leaping || rebounds(f), skid = this.scrapes(f), sliding = Sliding.has(f) && skid > .25;
    this.skidStalks = 0;
    this.plough(f, dt, !aloft && !Knocked.has(f) && isHere(f));
    if (Knocked.has(f) || !isHere(f)) { this.slide.end(); return; }
    if (ponds && !aloft && speed > 2.1 && ponds.wet(at.x, at.z)) ponds.field.disturb(at.x, at.z, .27, Math.min(.32, dt * speed * .72));
    if (!leaping && at.y < .2)
      this.skidStalks = stage.press(at, velocity.x, velocity.y, .60 + .23 * effort + .29 * skid, .75 + .22 * effort + .3 * skid);
    if (aloft || Staggered.has(f) || !sliding && (!TurnPlant.has(f) || TurnPlant.elapsed[f] >= .96 * TurnPlant.duration[f])) { this.slide.end(); return; }
    if (ponds?.wet(at.x, at.z)) {
      this.slide.end();
      if (clock < this.nextSplash) return;
      ponds.impact(at, .42 + .5 * effort, .48, velocity.x, velocity.y);
      sound.splash(at, .25 + .36 * effort, true);
      this.nextSplash = clock + .16;
      return;
    }
    const boot = dirt.boots[sliding ? this.leads(f) : TurnPlant.foot[f]];
    this.slide.drag(boot, clock, skid, stage.wilds?.liftOf(at));
  }
  // The boot that goes first as he slides.
  private leads(f: Entity) {
    return Sliding.side[f] < 0 ? 0 : 1;
  }
  // Boots leave a trail between their prints wherever they don't clear the snow.
  private plough(f: Entity, dt: number, walking: boolean) {
    const { stage: { snow }, at, dirt, ploughs, mark } = this, velocity = Runner.velocity.at(f), speed = velocity.length();
    this.deepness = damp(this.deepness, snow && walking ? wading(snow.depthAt(at.x, at.z)) : 0, 9, dt);
    if (!snow) return;
    for (const [i, boot] of dirt.boots.entries()) {
      const last = ploughs[i], sole = boot.localToWorld(mark.set(0, -.07, -.05)), depth = walking && speed > .4 ? snow.depthAt(sole.x, sole.z) : 0;
      const sunk = depth < .055 ? 0 : clamp((depth - (sole.y - groundY)) / depth, 0, 1);
      if (sunk < .06) { last.on = false; last.run = 0; continue; }
      const moved = Math.hypot(sole.x - last.at.x, sole.z - last.at.z);
      if (last.on && moved < .05) continue;
      if (last.on && moved < .8) {
        snow.push(last.at, sole, .055 + .03 * sunk, .16 + .38 * sunk, last.run += moved);
        if ((last.gone += moved) > .17) {
          last.gone = 0;
          dirt.powder(sole.x, sole.z, velocity.x / speed, velocity.y / speed, .45 * wading(depth) * Math.min(1, speed / sprintSpeed), 3);
        }
      }
      last.at.copy(sole);
      last.on = true;
    }
  }
  // What only the player who is here hears of their own feet.
  hearFeet(f: Entity, playing: boolean) {
    const { stage: { sound, ponds }, at, dirt } = this, leaping = Leaping.has(f), upright = playing && !Knocked.has(f), { arc } = Leaping;
    const skid = upright && !leaping ? this.scrapes(f) : 0, pace = Runner.velocity.at(f).length() / sprintSpeed;
    sound.hearIce(ponds?.nearIce(at.x, at.z, this.mark) ? this.mark : undefined, this.clock);
    sound.glide(upright && leaping && arc.glideSeconds[f] && arc.height[f] > 0 ? arc.glide[f] : 0, pace);
    sound.skid(skid && ponds?.wet(at.x, at.z) ? 0 : skid, pace,
      skid > .025 && (Sliding.has(f) || Gait.plant.on[f]) ? dirt.bootContact(Sliding.has(f) ? this.leads(f) : Gait.plant.foot[f]) : undefined, this.skidStalks);
  }

  // ---- The fairy
  // `around` is what she keeps to when it isn't her fighter.
  fly(f: Entity, dt: number, around: T.Vector3 = this.at) {
    const { fairy } = this, visit = liftOf(f), lift = Lift.has(visit) && liftGuiding(Lift, visit) ? this.lift : undefined;
    const downed = Downed.has(f), refill = Refill.has(f);
    // She stays with the sword when its fighter has been taken away.
    if (!this.seen) { fairy.root.position.y = -1000; return; }
    this.healing.send(refill);
    // She waits over a fallen fighter and shines brighter as help arrives.
    fairy.glow = damp(fairy.glow, downed ? 1 + .35 * Downed.revival[f] : 1, 4, dt);
    if (Shoved.has(f)) { this.pushBack(f, dt); return; }
    // She has her say beside their face before she goes back to her rounds, and
    // doesn't stand in the way if they walk on.
    this.scolds = Math.max(0, this.scolds - dt);
    if (this.scolds && !downed && !refill && !lift) {
      this.head.localToWorld(this.mark.copy(forehead));
      scolding.set(-.65 * Sword.side[f], .38, -.60).applyQuaternion(this.figure.root.getWorldQuaternion(turned)).add(this.mark);
      fairy.update(dt, around, Runner.velocity.at(f), false, this.mark, scolding);
      this.healing.show(0);
      return;
    }
    const watch = downed ? this.mark.copy(this.at).setY(1.05) : undefined;
    fairy.update(dt, around, Runner.velocity.at(f), healthOf(f) <= 0, lift?.itemMark, watch ?? lift?.fairyMark);
    // The glints pour from where her hand is now.
    this.healing.show(refill ? refillPhase(Refill, f) : 0);
  }
  // Off with them, back to where they belong.
  private pushBack(f: Entity, dt: number) {
    const age = Shoved.age[f], pushing = Math.max(0, age - shoveArrival), free = -Sword.side[f];
    this.head.updateWorldMatrix(true, false);
    this.mark.copy(forehead).x *= free;
    this.head.localToWorld(this.mark);
    this.fairy.push(dt, this.mark, this.at, Shoved.facing[f] - aslant * free, Math.min(1, age / shoveArrival), pushing ? heave(pushing) : 0);
    if (pushing) this.scolds = 1.5;
    this.healing.show(0);
  }
  shoved() {
    this.stage.sound.bump(false, .16, this.at);
    this.dirt.pawContact(this.at, "push", this.figure.root.rotation.y, 4);
  }
  // A new tick, the same one again, and what came of it.
  turn() { this.track.turn(); this.houndTrack.turn(); }
  again() { this.track.again(); this.houndTrack.again(); }
  take(f: Entity) {
    this.track.take(f);
    if (Hound.has(f)) this.houndTrack.take(f);
    else this.houndTrack.forget();
  }

  // Copied each frame, because the land holds on to these vectors.
  light() {
    const { value } = fairyLight, { root } = this.fairy;
    (this.seat ? value.amber : value.position).copy(this.seen ? root.position : below);
  }

  // Nobody moves them just now, but the dust still settles.
  settle(f: Entity, dt: number) { this.dirt.update(dt, stillness, stillness, gaitOf(f, {}), false); }

  // ---- What the rules just told
  step(foot: number, load: number, at: T.Vector3, velocity: T.Vector2) {
    const { stage, dirt, clock } = this, { ponds, sound, footprints } = stage;
    sound.brushGrass(at, stage.press(at, velocity.x, velocity.y, .32, .99), load);
    if (ponds?.impact(at, .35 + .49 * load, .22 + .12 * load, -velocity.x, -velocity.y)) { sound.splash(at, .2 + .5 * load); stage.wilds?.soak(dirt.boots[foot]); return; }
    sound.step(load, foot, at);
    footprints.plant(dirt.boots[foot], foot === 1, clock, load, stage.wilds?.liftOf(this.at));
  }
  rollPlant(at: T.Vector3) { this.dirt.pawContact(at, "step", this.figure.root.rotation.y, 4); }
  takeoff(foot: number, forward: boolean, travel: T.Vector2) {
    const { ponds, sound } = this.stage, contact = this.dirt.pushOff(foot, travel.x, travel.y);
    if (ponds?.impact(contact, .76, .48)) sound.splash(contact, .86);
    sound.takeoff(forward, travel.length(), contact);
  }
  landed(travel: T.Vector2) {
    const { stage, dirt, clock, at } = this, { ponds, sound, footprints } = stage;
    for (const [i, boot] of dirt.boots.entries()) footprints.plant(boot, i === 1, clock, 1, stage.wilds?.liftOf(at));
    stage.press(at, 0, 0, 1.28, 1.14, 1);
    const contact = dirt.land(travel.x, travel.y);
    if (ponds?.impact(contact, 1.24, .73)) sound.splash(contact, 1.23);
    else sound.landed(contact, Math.min(1, travel.length() / 12));
  }
  thrown(at: T.Vector3, direction: T.Vector2) {
    const { ponds, sound } = this.stage;
    this.dirt.pawContact(at, "land", Math.atan2(-direction.x, -direction.y), 5);
    if (ponds?.impact(at, 1.34, .88)) sound.splash(at, 1.25);
    else sound.landed(at, 1);
  }
  blade(heel: T.Vector3, tip: T.Vector3, nextHeel: T.Vector3, nextTip: T.Vector3, spin: number, dt: number) {
    const { stage: { meadow, ponds, snow, sound, wilds }, clock } = this;
    if (meadow?.root.visible) {
      const severed = meadow.grid.cut(heel, tip, nextHeel, nextTip, clock, meadow.heads) + (wilds?.cut(heel, tip, nextHeel, nextTip, clock) ?? 0);
      if (severed && clock >= this.nextRustle) {
        sound.cutGrass(nextTip, severed);
        this.nextRustle = clock + .17;
      }
    }
    this.tip.copy(nextTip);
    ponds?.sweep(tip, nextTip);
    snow?.sweep(tip, nextTip, (at, force) => {
      const x = nextTip.x - tip.x, z = nextTip.z - tip.z, run = Math.hypot(x, z) || 1;
      this.dirt.powder(at.x, at.z, x / run, z / run, force, 4 + Math.round(6 * force));
      if (clock < this.nextSheet) return;
      sound.sweepSnow(at, force);
      this.nextSheet = clock + .19;
    });
    this.dirt.bladeSweep(heel, tip, nextHeel, nextTip, dt, spin);
  }
  slam(at: T.Vector3, tip: T.Vector3, radius: number, reach: number) {
    const { stage, clock } = this, { ponds, sound, footprints } = stage;
    footprints.slam(tip, this.tip, clock, radius);
    stage.shed(at, Math.max(1.6, radius), 1);
    stage.press(at, 0, 0, Math.max(1.6, radius), 1.24, 1.6);
    if (ponds?.impact(at, 1.78, .85 + .12 * reach)) sound.splash(at, 1.6);
    this.dirt.slam(at, reach);
    sound.slam(at, radius);
  }
  hurt(f: Entity, lost: number, from: T.Vector3, travel: T.Vector3) {
    const { stage, at, clock } = this;
    this.attacker.position.copy(from);
    this.attacker.updateMatrixWorld();
    this.figure.injuries!.setHealth(healthOf(f), this.attacker);
    if (!lost) return;
    const { ponds, lawn, snow, wilds } = stage;
    if (ponds && at.y < .3) ponds.bleed(at, .046, .032);
    stage.spatter(this.mark.copy(at).setY(at.y + 1), travel, healthOf(f) === 0);
    // The fighter's own wounds throw no drops that the lawn or the snow could catch.
    if (lawn) for (let i = 0; i < 9; i++) {
      const reach = .2 + 1.1 * Math.random(), side = .7 * (Math.random() - .5);
      lawn.grid.bleed(this.mark.set(at.x + travel.x * reach - travel.z * side, 0, at.z + travel.z * reach + travel.x * side), .02 + .02 * Math.random(), 0, clock);
      if (snow && snowLies(at.x, at.z)) snow.bleed(this.mark, .012 + .016 * Math.random(), 0);
      wilds?.bleed(this.mark, .012 + .016 * Math.random(), 0);
    }
  }
  woke() { this.wokenFor = 0; this.wokenAt.copy(this.at).y = .35; }
  // The blade met flesh or shell, and its blood stays on the steel.
  stain(blow: Blow, lethal: boolean, pigment?: BloodPigment) { this.blood.hitSoon(blow, lethal, pigment); }
  burst(slot: number, at: T.Vector3, { radius, staggerRadius }: Blast, time: number) {
    const { ponds, sound } = this.stage;
    if (ponds?.impact(at, 1.35, 1.05)) sound.splash(at, 1.4);
    this.kit.bombs.explode(slot, at, time);
    this.dirt.bombBurst(at, radius, staggerRadius);
    this.stage.dent(at, .45 * radius, 1);
    this.stage.shed(at, .7 * radius, 1.2);
    sound.burstBomb(at);
  }
  // Where returning blood flies, and what it does there. The rules count what
  // it heals on their own.
  receiver(alive: () => boolean, flashes: boolean, hammered: boolean): BloodReceiver {
    // In the fixture of the gifts the stone drinks, and the whole sword shows it.
    let first = true;
    if (Study.relics[arena]) return { torso: this.torso, alive, sword: this.figure.weapon!.node, winds: hammered, absorb: () => { this.kit.drink(hammered ? .2 : .14, hammered ? 1 : .42, first); first = false; } };
    return { torso: this.torso, alive, absorb: () => { if (flashes) this.kit.gemFlash.value = 1; } };
  }
}
