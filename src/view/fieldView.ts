import { lookCues, trying } from "../looks";
import * as T from "three";
import type { BloodReceiver, IchorEvent } from "../blood";
import { apeFolk, bestiary, crocForm, greatbow, ramFolk, vultureForm, vultureSpit, wolfFolk, type BossKind } from "../bestiary";
import { forgetPose, poseBeast } from "../beastPose";
import { Centipede } from "../centipede";
import { Cyclops as Giant } from "../cyclops";
import { BrokenGround } from "../brokenGround";
import { snowTop } from "../season";
import { LooseEarth } from "../looseEarth";
import { ScreamWind } from "../screamWind";
import { FallingShadow } from "../fallingShadow";
import { SlamWave } from "../slamWave";
import { cyclopsShadow, cyclopsWithered, type CyclopsOutcome, type CyclopsVoice, type CyclopsWound } from "../rules/cyclops";
import { Chimera } from "../chimera";
import { Grizzly } from "../grizzly";
import { ChimeraWake } from "../chimeraWake";
import type { Undo } from "../cueLog";
import { beastHeat, darkness, drawOf, emberOf, EyeFire, EyeHalos, giantEmber, giantHeat, headEmber, headHeat } from "../eyeGlow";
import { EnemyProjectiles } from "../enemyProjectiles";
import { DeathFX, Figure } from "../figures";
import type { GroundDirt, PawContact } from "../groundDirt";
import type { HeatHaze } from "../heatHaze";
import type { Wounder } from "../rules/hits";
import { killFlash, unaccented, type KillPulse } from "../killFlash";
import { sprintSpeed } from "../motion";
import { acidViews } from "../rules/acid";
import { isHeavy, momentOf, poseTime } from "../rules/bodies";
import type { CentipedeCue, CentipedeOutcome, CentipedeWound } from "../rules/centipede";
import type { ChimeraAttack } from "../rules/chimera";
import type { ChimeraWound } from "../rules/chimeraWounds";
import { breathSheltered, type GrizzlyAttack, grizzlyBreath, grizzlySlamGround, type MaulStage } from "../rules/grizzly";
import type { GrizzlyWound } from "../rules/grizzlyWounds";
import { readRow } from "../rules/columns";
import { serial, type Entity } from "../rules/ecs";
import type { Struck } from "../rules/enemies";
import { isStanding, owns } from "../rules/fighter";
import { Archer, arena, Attacking, Cyclops, cyclops, Tremor, Beast as Stride, BossStory, Bow, centipede, chimera, Enemy, Facing, grizzly, GrizzlyMind, Health, living, Melee, Mind, Pack,
  Position, Reeling, scarred, Scarred, seatOf, Spit, Stomp, Study, Velocity, type ActKind, type AttackKind } from "../rules/schema";
import { shotViews, type ShotKind } from "../rules/shots";
import { actSeconds } from "../rules/temper";
import type { Blow } from "../sever";
import type { Bones } from "../skeleton";
import type { Scar } from "../trees";
import { VultureAcid } from "../vultureAcid";
import { behind, type FighterView, type Moment } from "./fighterView";
import { PoseTrack, upright } from "./poses";
import type { Remains, Sweeps } from "./remains";
import type { Stage } from "./stage";

// One ordinary enemy on the screen.
interface Beast {
  readonly id: Entity; readonly serial: number; readonly fig: Figure; readonly track: PoseTrack;
  readonly velocity: T.Vector3;
  readonly fire: EyeFire;
  // Where a cut into its attack lets it go on to.
  onward?: T.Vector3;
  // And stays in one piece.
  whole?: boolean;
  // Seconds until it calls again while it stalks.
  voiceIn: number;
  spitting: boolean; reeling: boolean;
}
export interface Bosses { chimera: Chimera; centipede: Centipede; cyclops: Giant; grizzly: Grizzly }
interface Actor<Rig> { readonly rig: Rig; readonly serial: number; readonly track: PoseTrack; pulse?: KillPulse }

// Everything that is out to get the fighters: how it looks and sounds, and
// what it does to the ground. A body here takes the pose that the rules gave
// it, and adds what only a player can notice.
// How firmly the Cyclops holds his trunk. He strikes with it, lifts it to cry,
// and otherwise lets it swing.
const trunkStrain = () => {
  const state = Cyclops.state.of(cyclops);
  return state === "attack" ? Cyclops.move.of(cyclops) === "sweep" ? 1 : .12 : state === "rise" ? .35 : 0;
};
// Head over heels about the point that lifts it, the way that it flies.
const over = new T.Vector3(), arm = new T.Vector3();
const tumbling = (flies: T.Vector3, point: T.Vector3, about: T.Vector3) =>
  over.set(flies.z, 0, -flies.x).normalize().multiplyScalar(4.5).cross(arm.subVectors(point, about)).clone().add(flies);
export class FieldView {
  readonly shots: EnemyProjectiles;
  readonly acid: VultureAcid;
  private readonly beasts = new Map<number, Beast>();
  private lion?: Actor<Chimera>;
  private elder?: Actor<Centipede>;
  private grizzly?: Actor<Grizzly>;
  private giant?: Actor<Giant>;
  private readonly tremor = new SlamWave();
  private readonly shadow = new FallingShadow();
  private readonly halos = new EyeHalos();
  private readonly headFires = [new EyeFire(), new EyeFire(), new EyeFire()];
  private readonly giantFire = new EyeFire();
  private readonly broken: BrokenGround;
  private readonly earth = new LooseEarth(snowTop);
  private readonly end = new T.Vector3();
  private readonly wind = new ScreamWind();
  // Built before they are needed, because each takes a moment. One that is never
  // on the field still holds on to every program that its kind needs.
  private readonly spare: { -readonly [Kind in BossKind]?: Bosses[Kind] } = {};
  readonly lionWake = new ChimeraWake();
  private readonly cry = new T.Vector3();
  private readonly point = new T.Vector3();

  constructor(private readonly stage: Stage, private readonly views: readonly FighterView[], private readonly dirt: GroundDirt,
    private readonly remains: Remains, private readonly sweeps: Sweeps, private readonly isMine: (who: Entity) => boolean) {
    this.shots = new EnemyProjectiles(dirt);
    this.acid = new VultureAcid((at, first) => stage.sound.acidSplash(at, first), (x, z, radius) => stage.melt(x, z, radius));
    this.broken = new BrokenGround(stage.ground.material, (x, z) => !!stage.ponds?.wet(x, z));
    stage.scene.add(this.shots.root, this.acid.mesh, this.tremor.mesh, this.shadow.mesh, this.broken.mesh, this.earth.mesh, this.wind.mesh, this.halos.mesh);
  }
  // Whoever has to be seen by the shadows, the camera and the shader compiler.
  get figures(): readonly { readonly fig: Figure }[] { return [...this.beasts.values()]; }
  // Where all that walk on their own feet stand.
  footing() { return Array.from(this.beasts.values(), ({ fig }) => fig.root.position); }
  get bear() { return this.grizzly?.rig; }
  get cyclopsRig() { return this.giant?.rig; }
  get boss(): Chimera | Centipede | Giant | Grizzly | undefined { return this.elder?.rig ?? this.giant?.rig ?? this.lion?.rig ?? this.grizzly?.rig; }
  // Another boss of this kind. Whoever has drawn it once hands it back to `keep`.
  build<Kind extends BossKind>(kind: Kind): Bosses[Kind] {
    const how: { [K in BossKind]: () => Bosses[K] } = { chimera: () => new Chimera(), centipede: () => new Centipede(),
      cyclops: () => new Giant(this.remains.store.skeletons), grizzly: () => new Grizzly() };
    return how[kind]();
  }
  keep<Kind extends BossKind>(kind: Kind, body: Bosses[Kind]) { (this.spare as Partial<Record<BossKind, unknown>>)[kind] = body; }

  // ---- Taking poses from the rules
  turn() { for (const track of this.tracks()) track.turn(); }
  again() { for (const track of this.tracks()) track.again(); }
  private *tracks() {
    for (const { track } of this.beasts.values()) yield track;
    if (this.lion) yield this.lion.track;
    if (this.elder) yield this.elder.track;
    if (this.grizzly) yield this.grizzly.track;
    if (this.giant) yield this.giant.track;
  }
  posed(e: Entity, bones: Bones) {
    if (e === chimera) this.chimera().track.take(bones);
    else if (e === grizzly) this.keening().track.take(bones);
    else if (e === centipede) this.centipede().track.take(bones);
    else if (e === cyclops) this.cyclops().track.take(bones);
    else this.beast(e).track.take(bones);
  }
  // The tick is over. Those too far away for the rules to pose still walk.
  shown() {
    for (const e of living.enemies) {
      const { fig, track } = this.beast(e);
      if (!track.moved) track.take(poseFar(fig, e));
    }
  }
  private beast(e: Entity): Beast {
    const known = this.beasts.get(serial(e));
    if (known) return known;
    const form = Enemy.form[e], fig = new Figure(true, Enemy.variant[e]);
    this.stage.scene.add(fig.root);
    const beast: Beast = { id: e, serial: serial(e), fig, track: new PoseTrack(fig.nodes.length), velocity: new T.Vector3(), fire: new EyeFire(),
      voiceIn: form === vultureForm ? .42 : form === 0 ? .65 + Math.random() * .65 : .75 + Math.random() * 3.1, spitting: false, reeling: false };
    this.beasts.set(beast.serial, beast);
    return beast;
  }
  private chimera() {
    if (this.lion?.serial === serial(chimera)) return this.lion;
    this.dropLion();
    const rig = this.spare.chimera ?? this.build("chimera");
    this.spare.chimera = undefined;
    this.stage.scene.add(rig.root);
    return this.lion = { rig, serial: serial(chimera), track: new PoseTrack(rig.nodes.length) };
  }
  private centipede() {
    if (this.elder?.serial === serial(centipede)) return this.elder;
    this.dropElder();
    const rig = this.spare.centipede ?? this.build("centipede");
    this.spare.centipede = undefined;
    // It bursts in many places at once.
    this.remains.reserve(16);
    this.stage.scene.add(rig.root);
    return this.elder = { rig, serial: serial(centipede), track: new PoseTrack(rig.nodes.length) };
  }
  private keening() {
    if (this.grizzly?.serial === serial(grizzly)) return this.grizzly;
    this.dropGrizzly();
    const rig = this.build("grizzly");
    this.stage.sound.prepareGrizzly();
    this.stage.scene.add(rig.root);
    return this.grizzly = { rig, serial: serial(grizzly), track: new PoseTrack(rig.nodes.length) };
  }
  private dropGrizzly() {
    if (!this.grizzly) return;
    this.grizzly.rig.dispose();
    this.grizzly = undefined;
  }
  private cyclops() {
    if (this.giant?.serial === serial(cyclops)) return this.giant;
    this.dropGiant();
    const rig = this.build("cyclops");
    this.stage.scene.add(rig.root);
    return this.giant = { rig, serial: serial(cyclops), track: new PoseTrack(rig.nodes.length) };
  }
  private dropGiant() {
    this.tremor.reset();
    this.shadow.hide();
    if (!this.giant) return;
    this.giant.rig.root.removeFromParent();
    this.giant.rig.dispose();
    this.giant = undefined;
  }
  private dropLion() {
    if (!this.lion) return;
    this.lion.rig.root.removeFromParent();
    this.lion.rig.dispose();
    this.lion = undefined;
  }
  private dropElder() {
    if (!this.elder) return;
    this.elder.rig.root.removeFromParent();
    this.elder.rig.dispose();
    this.elder = undefined;
  }
  private dropBeast({ fig, serial }: Beast) {
    this.stage.sound.endEnemyWindup(fig.root.position);
    fig.gaze?.stop();
    fig.root.removeFromParent();
    fig.dispose();
    this.beasts.delete(serial);
  }
  // Nobody threatens anyone any more.
  hush() { for (const { fig } of this.beasts.values()) this.stage.sound.endEnemyWindup(fig.root.position); }
  clear() {
    for (const beast of this.beasts.values()) this.dropBeast(beast);
    this.dropLion();
    this.dropElder();
    this.dropGrizzly();
    this.dropGiant();
    this.broken.reset();
    this.earth.reset();
    this.wind.reset();
    this.shots.clear();
    this.acid.clear();
    this.lionWake.reset();
  }

  // ---- A frame
  // `calls` is false while nobody is left to be stalked.
  draw(moment: Moment, calls: boolean) {
    const { dt, between } = moment, late = behind(moment), { stage, dirt } = this;
    for (const beast of this.beasts.values()) {
      if (Enemy.has(beast.id) && serial(beast.id) === beast.serial) this.drawBeast(beast, moment, calls);
      else this.dropBeast(beast);
    }
    const watched = BossStory.prey[arena], prey = watched && isStanding(watched) ? this.views[seatOf(watched)].at : undefined;
    if (this.lion && (!Mind.has(chimera) || serial(chimera) !== this.lion.serial)) this.dropLion();
    if (this.elder && (!Pack.has(centipede) || serial(centipede) !== this.elder.serial)) this.dropElder();
    if (this.giant && (!Cyclops.has(cyclops) || serial(cyclops) !== this.giant.serial)) this.dropGiant();
    if (this.grizzly && (!GrizzlyMind.has(grizzly) || serial(grizzly) !== this.grizzly.serial)) this.dropGrizzly();
    if (this.grizzly) {
      const { rig, track } = this.grizzly;
      track.update(dt);
      this.layGrizzly(between);
      // Its eyes stay on them after they have fallen, too.
      rig.dress(dt, watched ? this.views[seatOf(watched)]?.at : undefined);
      this.remains.history.sample(rig, dt);
    }
    // The ground trembles where its hands will come down, and breaks when they do.
    this.broken.show(grizzlySlamGround(), dt, {
      pebble: (x, z, force) => {
        if (stage.ponds?.wet(x, z)) stage.ponds.field.disturb(x, z, .16, .10 * force);
        else this.earth.pebble(x, z, force, snowTop(x, z) > 0);
      },
      clod: (x, z, dx, dz, force) => { if (!stage.ponds?.wet(x, z)) this.earth.clod(x, z, dx, dz, force, snowTop(x, z) > 0 && Math.random() < .5); },
      dust: (x, z, dx, dz, force) => { if (!stage.ponds?.wet(x, z)) dirt.puff(x, z, dx, dz, force); },
      sway: (x, z, dx, dz, weight) => { stage.press(this.point.set(x, 0, z), 3 * dx, 3 * dz, .95, weight); },
      part: (from, to, width) => { stage.cleave(this.point.set(from.x, 0, from.z), this.end.set(to.x, 0, to.z), width); },
      rumble: strength => { stage.shakeBy(.045 * strength * (1 - T.MathUtils.smoothstep(this.point.copy(GrizzlyMind.aim.at(grizzly)).distanceTo(stage.ears), 6, 24))); },
    });
    this.earth.update(dt);
    // Whatever is light goes into its mouth, and then flies from it.
    this.wind.blow(grizzlyBreath(), dt, {
      wet: (x, z) => !!stage.ponds?.wet(x, z),
      sheltered: (x, z) => breathSheltered(this.point.set(x, 0, z)),
      waft: (x, z, vx, vz, force) => {
        if (stage.ponds?.wet(x, z)) stage.ponds.field.disturb(x, z, .22, .07 * force);
        else dirt.waft(x, z, vx, vz, force);
      },
      bend: (x, z, dx, dz, weight) => { stage.press(this.point.set(x, 0, z), 4 * dx, 4 * dz, .95, weight); },
    });
    if (this.lion) {
      const { rig, track } = this.lion;
      track.update(dt);
      this.layLion(between);
      rig.dress(dt, prey, (head, at, skin) => stage.sound.bossBreath(head, at, rig.meshAt(skin)!));
      this.remains.history.sample(rig, dt);
    }
    this.lionWake.update(dt, this.lion?.rig, dirt);
    if (this.elder) {
      const { rig, track } = this.elder;
      track.update(dt);
      this.layElder(between);
      rig.dress(dt, prey);
    }
    if (this.giant) {
      const { rig, track } = this.giant, alive = Cyclops.left[cyclops] > 0;
      track.update(dt);
      this.layGiant(between);
      rig.dress(dt, { watch: prey, blind: Cyclops.blind[cyclops] === 1, alive, withered: cyclopsWithered(late), dead: alive ? 0 : Cyclops.age[cyclops] + late, strain: trunkStrain() });
      if (rig.thud) {
        const at = rig.skullAt!.clone().setY(0);
        dirt.bodyImpact(at, new T.Vector3(0, -rig.thud, 0), .55);
        stage.sound.bodyImpact(at, .6);
      }
      this.shadow.show(cyclopsShadow(), dt);
      this.tremor.show(Tremor.has(cyclops) ? { center: Tremor.center.at(cyclops), radius: Tremor.radius[cyclops], age: Tremor.age[cyclops], strike: Tremor.strike[cyclops] } : undefined,
        late, (center, distance, radius) => dirt.waveCrest(center, distance, radius));
    }
    this.kindle(dt);
    this.shots.draw(dt, flown(shotViews(), late));
    this.acid.draw(dt, flown(acidViews(bird => this.beasts.get(serial(bird))?.fig.acidMouth), late));
    stage.trees.show(scarred.list().map(e => readRow(Scarred, e) as Scar));
    stage.trees.tick(moment.now, dt);
  }
  // Golden eyes light up before a blow (see eyeGlow.ts).
  private kindle(dt: number) {
    const { halos, stage: { camera: { position: eye } } } = this;
    halos.begin();
    for (const { id, fig, fire } of this.beasts.values()) {
      const ember = emberOf(fig.form), { gaze } = fig;
      fig.strainBow(drawOf(id), darkness());
      if (!ember || !gaze) continue;
      const heat = fire.update(beastHeat(id), dt);
      gaze.glow.value.copy(ember.tint).multiplyScalar(heat);
      if (fig.form === ramFolk) gaze.hornHeat.value = Math.max(0, heat - ember.calm);
      gaze.each((at, way, radius) => halos.add(at, way, ember.halo * radius, ember.tint, heat, eye));
    }
    this.lion?.rig.eyes.forEach((gaze, head) => {
      const ember = headEmber(head);
      if (!ember) return;
      const heat = this.headFires[head].update(headHeat(head), dt);
      gaze.glow.value.copy(ember.tint).multiplyScalar(heat);
      if (heat) gaze.each((at, way, radius) => halos.add(at, way, ember.halo * radius, ember.tint, heat, eye));
    });
    if (this.giant) {
      const { rig } = this.giant, heat = this.giantFire.update(giantHeat(), dt);
      rig.glow.copy(giantEmber.tint).multiplyScalar(heat);
      halos.add(rig.eyeAt(this.point), rig.eyeWay(this.end), .3 * giantEmber.halo, giantEmber.tint, heat, eye);
    }
    halos.end();
  }
  private layLion(t: number) {
    const { rig, track } = this.lion!, pose = track.lay(t);
    if (pose) rig.show(pose);
    upright(rig.root);
  }
  private layGrizzly(t: number) {
    const { rig, track } = this.grizzly!, pose = track.lay(t);
    if (pose) rig.show(pose);
  }
  private layElder(t: number) {
    const { rig, track } = this.elder!, pose = track.lay(t);
    if (pose) rig.show(pose);
  }
  private layGiant(t: number) {
    const { rig, track } = this.giant!, pose = track.lay(t);
    if (pose) rig.show(pose);
  }
  // An animal keeps time by its own clock, for its fur. While it lives, what it
  // is doing says how far a cry can part its jaws.
  private layBeast({ id, fig, track }: Beast, t: number, alive: boolean) {
    const pose = track.lay(t);
    if (pose) fig.show(pose, this.stage.clock + 1.7 * id, alive ? momentOf(id) : undefined);
    upright(fig.root);
    fig.root.updateMatrixWorld(true);
  }

  private drawBeast(beast: Beast, { dt, between, idle }: Moment, calls: boolean) {
    const { id, fig, track } = beast, { stage, remains } = this, { sound } = stage, at = fig.root.position;
    const form = Enemy.form[id], timer = Enemy.timer[id], { archer, acidMouth: beak } = fig, bull = form === 0;
    const prey = (this.views[seatOf(Enemy.prey[id])] ?? this.views[0]).at, reeling = Reeling.has(id), spitting = Spit.has(id);
    track.update(dt);
    if (beak || bull || archer) fig.callGape = T.MathUtils.damp(fig.callGape, sound.callGape(at), 24, dt);
    this.layBeast(beast, between, true);
    if (idle) {
      fig.animate(stage.clock + 1.7 * id, 0, -1, 1, 0);
      fig.root.updateMatrixWorld(true);
    }
    beast.velocity.copy(Velocity.at(id));

    // A cry or a drawn bow ends with whatever it belonged to.
    if ((beast.spitting && !spitting) || (reeling && !beast.reeling)) sound.endEnemyWindup(at);
    beast.spitting = spitting;
    beast.reeling = reeling;
    beast.voiceIn -= dt;
    // Leave room for each stalking call before the next attack cue.
    const d = Math.hypot(prey.x - at.x, prey.z - at.z);
    const near = beak ? d < 13 && (timer > 1 || d > vultureSpit.range + 2.5) : archer ? d < 17 && (timer > 1 || d > greatbow.range)
      : d < (bull ? 12 : 17);
    if (beast.voiceIn <= 0 && !Attacking.has(id) && !reeling && near && calls) {
      if (!this.call(beast, "Stalk")) sound.beast(form, false, at);
      beast.voiceIn = 3.6 + Math.random() * 4.8;
    }
    if (archer) sound.updateBowDraw(at, fig.voiceHead, Bow.has(id) ? Attacking.cycle[id] : -1);
    fig.gaze?.track(prey, dt);
    remains.history.sample(fig, dt);
    // The leapers have all four feet off the ground.
    if (!Melee.has(id) || ![ramFolk, wolfFolk, apeFolk].includes(form)) this.wade(beast);
  }
  private wade({ fig, velocity }: Beast) {
    const size = fig.root.scale.x;
    return this.stage.press(fig.root.position, velocity.x, velocity.z, .38 + .44 * size, .77 + .18 * size);
  }
  // Only some of them have a voice of their own for this.
  private call({ fig }: Beast, call: "Stalk" | "Hurt" | "Death") {
    const { sound } = this.stage, at = fig.root.position;
    if (fig.acidMouth) sound.vultureCall(at, fig.acidMouth, call);
    else if (fig.form === 0) sound.bullCall(at, fig.voiceHead, call);
    else if (fig.archer) sound.jackalCall(at, fig.voiceHead, call);
    else return false;
    return true;
  }

  // Hot breath, before the heaviest attacks.
  heat(heat: HeatHaze) {
    this.lion?.rig.emitHeat(heat);
    this.elder?.rig.emitHeat(heat);
    this.grizzly?.rig.emitHeat(heat);
    for (const { id, fig } of this.beasts.values()) {
      if (!Attacking.has(id) || !fig.roarMouth) continue;
      const cycle = Attacking.cycle[id];
      if (Stomp.has(id)) heat.add(fig.roarMouth, .92, cycle / .49, (cycle - .49) / .17);
      if (!isHeavy(id)) continue;
      const { releaseAt, contactAt, size } = bestiary[fig.form];
      heat.add(fig.roarMouth, .84 * size, cycle / releaseAt, (cycle - releaseAt) / (contactAt - releaseAt));
    }
  }

  // ---- What the rules just told
  private stain(blow: Blow, lethal: boolean, pigment?: "red" | "teal") {
    this.stage.spatter(blow.point, blow.travel, lethal, pigment);
  }
  private view(who: Entity) { return this.views[seatOf(who)]; }
  // Whoever carries the amethyst draws the blood of their kills to them. The
  // stone lights up for an ordinary enemy only.
  private drinker(who: Entity, flashes: boolean, hammered = false): BloodReceiver | undefined {
    if (!owns(who, "sanguine-amethyst")) return;
    return this.view(who).receiver(() => Health.has(who) && Health.left[who] > 0, flashes, hammered);
  }
  // The whole picture flares for the player's own kills, and never for a partner's.
  // Not for what their dog does.
  private flare(by: Entity, strike: number, source?: Wounder) { return this.isMine(by) && source !== "bite" ? killFlash.trigger(strike, this.stage.clock) : unaccented; }
  private find(e: Entity) { return Enemy.has(e) ? this.beasts.get(serial(e)) : undefined; }

  enemyActs(e: Entity, act: ActKind) {
    const beast = this.find(e);
    if (!beast) return;
    this.stage.sound.temper(beast.fig.root.position, beast.fig.voiceHead, act);
    // Nothing else is said until it is over.
    beast.voiceIn = Math.max(beast.voiceIn, actSeconds[act] + 1 + Math.random() * 2);
  }
  enemyWarns(e: Entity, choice: AttackKind, heavy: boolean) {
    const beast = this.find(e), { sound } = this.stage;
    if (!beast) return;
    const { fig } = beast, at = fig.root.position;
    if (heavy && fig.form === 0) sound.bullCall(at, fig.voiceHead, "Warning");
    if (heavy && fig.form === crocForm) sound.crocRoar(at, fig.voiceHead, "Warning");
    if (choice === "spit" && fig.acidMouth) sound.vultureCall(at, fig.acidMouth, "Attack");
  }
  enemyStrikes(e: Entity, choice: AttackKind, heavy: boolean) {
    const beast = this.find(e), { sound } = this.stage;
    if (!beast) return;
    const { fig } = beast, at = fig.root.position;
    if (fig.archer) { sound.jackalCall(at, fig.voiceHead, choice === "stomp" ? "Stomp" : "Attack"); return; }
    if (fig.form === 0) sound.bullCall(at, fig.voiceHead, heavy ? "Charge" : "Attack");
    else if (heavy && fig.form === crocForm) sound.crocRoar(at, fig.voiceHead, "Attack");
    else sound.beast(fig.form, true, at, heavy);
    beast.voiceIn = 3.2 + Math.random() * 3;
  }
  enemyLooses(e: Entity, kind: ShotKind) {
    const beast = this.find(e), { sound } = this.stage;
    if (!beast) return;
    if (kind === "greatarrow") sound.bowLoose(beast.fig.root.position);
    else sound.stoneThrow(beast.fig.root.position);
  }
  enemyStep(e: Entity, at: T.Vector3, speed: number, cycle: number) {
    const beast = this.find(e), { sound, ponds, meadow, ears } = this.stage;
    if (!beast) return;
    const { fig, velocity } = beast, size = fig.root.scale.x, d = at.distanceTo(ears);
    if (d < 15) this.stage.dent(at, .105 * size, .85);
    if (meadow?.root.visible && d < 15) {
      if (ponds?.impact(at, .39 * size, .31 * size, -velocity.x, -velocity.z)) {
        this.dirt.pawContact(at, "step", fig.root.rotation.y, speed);
        sound.splash(at, .26 * size);
      } else sound.brushGrass(at, this.wade(beast), speed / sprintSpeed, true);
    }
    if (fig.form === 0 && d < 17 && cycle < bestiary[0].contactAt) sound.bullHoof(fig.root.position, cycle < 0 ? .18 : .83);
  }
  enemyBrakes(e: Entity, at: T.Vector3, last: boolean) {
    const beast = this.find(e);
    if (beast) this.stage.dent(at, .22 * beast.fig.root.scale.x, .8, beast.velocity.x, beast.velocity.z, .14 * Math.hypot(beast.velocity.x, beast.velocity.z));
    if (beast && at.distanceTo(this.stage.ears) < 17) this.stage.sound.bullHoof(beast.fig.root.position, last ? .58 : 1);
  }
  enemyLands(e: Entity, at: T.Vector3) {
    const beast = this.find(e), { ponds, sound } = this.stage;
    if (!beast) return;
    const { size } = bestiary[beast.fig.form];
    this.stage.dent(at, .34 * size, 1, beast.velocity.x, beast.velocity.z, .10 * Math.hypot(beast.velocity.x, beast.velocity.z));
    if (!ponds?.impact(at, .82 * size, .5 * size)) return;
    this.dirt.pawContact(at, "land", beast.fig.root.rotation.y, 5);
    sound.splash(at, .74 * size);
  }
  enemyStomps(_e: Entity, at: T.Vector3, radius: number) {
    const { ponds, sound } = this.stage;
    sound.stomp(at);
    this.stage.dent(at, .6, 1);
    if (ponds?.impact(at, 1.4, .94)) sound.splash(at, 1.15);
    this.dirt.slam(at, radius);
  }
  enemyHit(e: Entity, by: Entity, blow: Blow, { skin, a, b, depth = 1, ranged, source }: Struck): Undo | undefined {
    const beast = this.find(e);
    if (!beast) return;
    beast.onward = undefined;
    beast.whole = false;
    if (trying) lookCues.hit?.(Position.at(e));
    const { fig } = beast, mesh = fig.nodes[skin]?.children[0] as T.Mesh | undefined, blunt = source === "pommel";
    if (!blunt) this.stain(blow, false);
    if (!ranged && !blunt) this.view(by).stain(blow, false);
    if (a && b && mesh) {
      // The blade met the body where this tick has put it.
      this.layBeast(beast, 1, true);
      fig.wounds.slash(mesh, blow, a, b, depth);
    }
    // A bite doesn't stop it, so the sound of an attack goes on.
    if (source === "bite") {
      if (!Attacking.has(e)) this.call(beast, "Hurt");
      return this.remains.spray(blow, false, fig.wounds);
    }
    this.stage.sound.endEnemyWindup(fig.root.position);
    this.call(beast, "Hurt");
    if (fig.archer) beast.voiceIn = Math.max(beast.voiceIn, 1.5);
    beast.reeling = true;
    // The stone only glints. It drinks nothing from somebody who lives.
    if (blunt && Study.relics[arena] && owns(by, "sanguine-amethyst")) this.view(by).kit.gemFlash.value = 1;
    if (!blunt) return this.remains.spray(blow, false, fig.wounds);
  }
  // It was on its way to him, and doesn't stop for dying.
  carried(e: Entity, past: T.Vector2, pace = 5.5) {
    const beast = this.find(e);
    if (beast) beast.onward = new T.Vector3(pace * past.x, .6, pace * past.y);
  }
  // Whoever dies on the brace goes over his shoulder, all in one piece. By now they
  // may have died already, so this goes by their number.
  heaved(number: number, past: T.Vector2, large: boolean) {
    const beast = this.beasts.get(number);
    if (!beast) return;
    beast.whole = true;
    beast.onward = new T.Vector3((large ? 8 : 12) * past.x, large ? 3 : 5.5, (large ? 8 : 12) * past.y);
  }
  enemyWounded(e: Entity, by: Entity) { return this.sweeps.begin(e, by); }
  enemyKilled(e: Entity, number: number, by: Entity, struck: Blow, { ranged, strike, source }: Struck): Undo | undefined {
    const beast = this.beasts.get(number), blunt = source === "pommel", blow = { ...this.sweeps.finish(e, struck), blunt, whole: beast?.whole }, { stage, remains } = this;
    this.stain(blow, !blunt);
    if (!ranged && !blunt) this.view(by).stain(blow, true);
    if (!beast) return;
    const { fig } = beast, velocity = beast.onward ?? beast.velocity;
    stage.sound.endEnemyWindup(fig.root.position);
    this.call(beast, "Death");
    fig.gaze?.stop();
    this.beasts.delete(number);
    this.layBeast(beast, 1, false);
    const fall = remains.fall(fig, by);
    // Thrown over his shoulder it doesn't fall away from him, and every limb comes along.
    if (beast.whole) { fall.away.set(0, 0, 0); fall.history = { velocity: (_node, point, all) => tumbling(all, point, blow.point) }; }
    const body = new DeathFX(fig, stage.scene, blow, velocity, undefined, this.flare(by, strike, source), fall, remains.store);
    return remains.add(body, this.drinker(by, true, blunt));
  }
  shotLanded(_shot: Entity, kind: ShotKind, surface: "fighter" | "tree" | "ground", at: T.Vector3, travel: T.Vector3) {
    const { ponds, sound, footprints, clock } = this.stage, arrow = kind === "greatarrow";
    if (surface === "fighter") return;
    if (surface === "ground") {
      this.dirt.projectileImpact(at, travel, arrow);
      if (ponds?.impact(at, arrow ? 1.15 : .5, arrow ? .72 : .29)) sound.splash(at, arrow ? 1 : .42);
    }
    if (!arrow) sound.stoneImpact(at, surface === "tree");
    else if (surface === "tree") sound.arrowHit(at);
    else {
      footprints.divot(at, clock, .58);
      sound.slam(at);
    }
  }
  acidEmitted(stream: number, from: T.Vector3, velocity: T.Vector3, index: number) {
    this.acid.emitted(from, velocity, index);
    for (const { id, fig } of this.beasts.values()) {
      const from = Spit.has(id) && Spit.stream[id];
      if (from && serial(from) === stream && fig.acidMouth)
        this.stage.sound.updateAcidSpray(fig.root.position, fig.acidMouth, index * vultureSpit.interval);
    }
  }
  acidSplashed(stream: number, at: T.Vector3, velocity: T.Vector3, ground: boolean) { this.acid.splashed(stream, at, velocity, ground); }

  // The Chimera
  chimeraPaw(at: T.Vector3, kind: PawContact, yaw: number, pace: number) {
    this.stage.sound.chimeraPaw(at, kind, pace, this.stage.bossFootfall(this.dirt, at, kind, yaw, pace));
  }
  chimeraAttack(move: ChimeraAttack, stage: "windup" | "release", at: T.Vector3, skin: number) {
    const head = this.lion?.rig.meshAt(skin);
    if (head) this.stage.sound.boss(move, stage, at, head);
  }
  chimeraRoar(at: T.Vector3, skin: number) {
    const head = this.lion?.rig.meshAt(skin);
    if (head) this.stage.sound.chimeraRoar(at, head);
  }
  chimeraWound(by: Entity, { skin, cut, blow, damage, strike, source, fallen, dead }: ChimeraWound): Undo | undefined {
    const { lion, remains } = this, lethal = dead || fallen !== undefined;
    this.stain(blow, lethal);
    if (!lion) return;
    lion.rig.slash(skin, cut, blow, damage);
    if (!dead) return remains.spray(blow, lethal, lion.rig.wounds, lethal ? this.drinker(by, false) : undefined);
    lion.pulse = this.flare(by, strike, source);
    lion.rig.wounds.highlight(lion.pulse);
    return this.sweeps.begin(chimera, by);
  }
  chimeraFell(by: Entity, struck: Blow, skin: number, velocity: T.Vector3, strike: number): Undo | undefined {
    const { lion, stage, remains } = this, blow = this.sweeps.finish(chimera, struck);
    if (!lion) return;
    this.layLion(1);
    this.lion = undefined;
    const { rig, pulse = this.flare(by, strike) } = lion;
    return remains.add(rig.createCorpse(stage.scene, blow, velocity, rig.meshAt(skin), pulse, remains.fall(rig, by), remains.store),
      this.drinker(by, false));
  }

  // The grizzly
  grizzlyPaw(at: T.Vector3, kind: PawContact, yaw: number, pace: number) {
    this.grizzly?.rig.footfall(at, kind === "land" ? 2.6 : .35 + .07 * pace);
    this.stage.sound.chimeraPaw(at, kind, pace, this.stage.bossFootfall(this.dirt, at, kind, yaw, pace));
  }
  private get throat() { return this.grizzly?.rig.parts.head; }
  grizzlyAttack(move: GrizzlyAttack, stage: "windup" | "release", at: T.Vector3) {
    if (this.throat) this.stage.sound.grizzly(move, stage, at, this.throat);
  }
  grizzlyScream(at: T.Vector3) {
    if (this.throat) this.stage.sound.grizzlyScream(at, this.throat);
    this.stage.shakeBy(.12);
  }
  grizzlyMaul(who: Entity, stage: MaulStage, at: T.Vector3) {
    this.stage.sound.grizzlyMaul(stage, at);
    if (stage === "slam") {
      if (!this.stage.ponds?.impact(at, 1.4, .8)) this.dirt.slam(at, 1.8);
      this.stage.press(at, 0, 0, 1.9, 1.2, 1.6);
      this.stage.dent(at, .8, 1);
    } else if (stage !== "escaped") this.stage.spatter(at, this.point.set(Math.sin(at.x * 9), .2, Math.cos(at.z * 7)).normalize(), false);
    if (stage === "whip" && this.isMine(who)) this.stage.flash = .3;
  }
  grizzlyQuake(at: T.Vector3, radius: number) {
    const { stage } = this;
    this.broken.burst();
    stage.press(at, 0, 0, 2.6, 1.24, 1.6);
    stage.dent(at, 1.5, 1);
    stage.quakeBy(1 - .65 * T.MathUtils.smoothstep(at.distanceTo(stage.ears), 5, 26));
    if (stage.ponds?.impact(at, 1.9, 1.5)) stage.sound.splash(at, 1.6);
    this.dirt.slam(at, radius * .6);
    stage.sound.slam(at, radius);
  }
  grizzlyOak(at: T.Vector3) {
    this.stage.sound.wood(at, true);
    this.stage.sound.bump(true, 1, at);
  }
  grizzlyWound(by: Entity, { skin, cut, blow, damage, strike, source, dead }: GrizzlyWound): Undo | undefined {
    const { grizzly: bear, remains } = this;
    this.stain(blow, dead);
    if (!bear) return;
    bear.rig.slash(skin, cut, blow, damage);
    if (!dead) return remains.spray(blow, false, bear.rig.wounds);
    bear.pulse = this.flare(by, strike, source);
    bear.rig.wounds.highlight(bear.pulse);
    return this.sweeps.begin(grizzly, by);
  }
  grizzlyFell(by: Entity, struck: Blow, skin: number, velocity: T.Vector3, strike: number): Undo | undefined {
    const { grizzly: bear, stage, remains } = this, blow = this.sweeps.finish(grizzly, struck);
    if (!bear) return;
    this.layGrizzly(1);
    this.grizzly = undefined;
    const { rig, pulse = this.flare(by, strike) } = bear;
    return remains.add(rig.createCorpse(stage.scene, blow, velocity, rig.meshAt(skin), pulse, remains.fall(rig, by), remains.store), this.drinker(by, false));
  }

  // The centipede
  centipedeSound(cue: CentipedeCue, at: T.Vector3) { this.stage.sound.centipede(cue, at); }
  centipedeCry(mouth: T.Vector3, elapsed: number) { this.stage.sound.updateCentipedeDeath(this.cry.copy(mouth), elapsed); }
  centipedeDirt(at: T.Vector3, kind: PawContact, yaw: number, pace: number) { this.stage.bossFootfall(this.dirt, at, kind, yaw, pace); }
  centipedeCrawl(at: T.Vector3, direction: T.Vector3, pace: number, scale: number, hand: boolean) {
    const { ponds } = this.stage;
    this.dirt.crawl(at, direction, pace, scale, hand);
    // Many hands touch down together. Disturb the shared water grid for each
    // one and reserve the large spray sheets for attacks and charges.
    if (ponds?.wet(at.x, at.z)) {
      if (!hand && pace > 7) ponds.impact(at, .67, .42, -direction.x, -direction.z);
      else ponds.field.disturb(at.x, at.z, (hand ? .2 : .42) * scale, hand ? .17 : .33);
    }
    this.stage.press(at, direction.x * pace, direction.z * pace, (hand ? .4 : .89) * scale, hand ? .84 : 1.25);
  }
  centipedeStep(at: T.Vector3, pace: number, scale: number) { this.stage.sound.centipedeStep(at, pace, scale); }
  centipedeSpill(event: IchorEvent, at: T.Vector3, yaw: number, returns: boolean) {
    const drinkers = returns ? living.standing.list().map(who => this.drinker(who, false)) : [];
    if (event === "burst") this.stage.shakeBy(.29);
    return this.remains.ichor(event, at, yaw, this.elder?.rig.wounds, drinkers.find(Boolean));
  }
  centipedeSevered(ring: Entity, side: number, joints: readonly T.Vector3[], size: number, blow: Blow) {
    this.elder?.rig.drop(ring, side, joints, size, blow);
  }
  centipedeStruck(by: Entity, wound: CentipedeWound, { severed, split, killed, over }: CentipedeOutcome): Undo | undefined {
    const { elder, stage, remains } = this, { blow, source, strike } = wound, dismembered = severed || split || killed;
    this.stain(blow, dismembered, "teal");
    if (source === "sword" || source === "slam") {
      stage.sound.cut(blow.point, Math.min(1, blow.speed / 16), dismembered);
      this.view(by).stain(blow, dismembered, "teal");
    }
    if (!elder) return;
    const { rig } = elder;
    this.layElder(1);
    rig.mark(wound);
    if (over) rig.wounds.highlight(this.flare(by, strike ?? 0, source));
    return remains.spray(blow, dismembered, rig.wounds, killed ? this.drinker(by, false) : undefined);
  }

  // The Cyclops
  cyclopsVoice(cue: CyclopsVoice, at: T.Vector3) { this.stage.sound.cyclops(cue, at); }
  cyclopsWhoosh(kind: "hand" | "fists" | "trunk", at: T.Vector3) { this.stage.sound.cyclopsWhoosh(kind, at); }
  cyclopsStep(at: T.Vector3, yaw: number, weight: number) {
    const { stage } = this, { ponds, sound, footprints, clock } = stage;
    stage.bossFootfall(this.dirt, at, "land", yaw, 3.4 * weight);
    footprints.divot(at, clock, .92);
    if (ponds?.wet(at.x, at.z)) sound.splash(at, .8);
    sound.cyclopsStep(at, weight);
    stage.shakeBy(.055 * weight * (1 - T.MathUtils.smoothstep(at.distanceTo(stage.ears), 4, 20)));
  }
  cyclopsImpact(kind: "fists" | "landing" | "fall" | "oak" | "skid", at: T.Vector3, radius: number) {
    const { stage, dirt } = this, { sound, footprints, clock } = stage;
    if (kind === "oak") { sound.wood(at, true); sound.bodyImpact(at, 1); return; }
    if (kind === "skid") { sound.bodyImpact(at, .6); return; }
    dirt.slam(at, kind === "fall" ? 2.4 : 3.2);
    const near = 1 - .65 * T.MathUtils.smoothstep(at.distanceTo(stage.ears), 5, 26);
    stage.quakeBy({ landing: 1, fists: .85, fall: .6 }[kind] * near);
    footprints.divot(at, clock, kind === "fists" ? 1.5 : 1.9);
    stage.dent(at, kind === "fall" ? 2 : 1.4, 1);
    stage.press(at, 0, 0, radius * .6, 1.6, 1.6);
    if (stage.ponds?.impact(at, 1.9, 1.3)) sound.splash(at, 1);
    sound.slam(at, kind === "fall" ? 0 : 7);
  }
  cyclopsCaught(who: Entity, at: T.Vector3) {
    this.stage.sound.bodyImpact(at, .75);
    this.stage.sound.hurt(true, false, this.isMine(who) ? undefined : at);
  }
  cyclopsPried(who: Entity, at: T.Vector3, strokes: number) {
    this.stage.sound.cut(at, .5 + .2 * strokes, false);
    if (this.isMine(who)) this.stage.shakeBy(.10);
  }
  cyclopsThrew(_who: Entity, at: T.Vector3) { this.stage.sound.cyclopsWhoosh("fists", at); }
  cyclopsStruck(by: Entity, { joint, blow, a, b, damage, strike, source }: CyclopsWound, { eye, blinded, killed }: CyclopsOutcome): Undo | undefined {
    const { giant, stage, remains } = this, heavy = eye || blinded || killed;
    this.stain(blow, heavy);
    if (source === "sword" || source === "slam") {
      stage.sound.cut(blow.point, Math.min(1, blow.speed / 16), heavy);
      this.view(by).stain(blow, heavy);
    }
    if (!giant) return;
    this.layGiant(1);
    giant.rig.mark(joint, blow, a, b, damage);
    giant.rig.ripple(blow);
    if (killed) giant.rig.wounds.highlight(this.flare(by, strike, source));
    // It runs out of his eye once that is gone, wherever the blow fell.
    const from = blinded ? { ...blow, point: giant.rig.eyeAt(new T.Vector3()) } : blow;
    return remains.spray(from, heavy, giant.rig.wounds, blinded || killed ? this.drinker(by, false) : undefined);
  }

  // How near the closest living enemy is to a point, and where.
  nearest(to: T.Vector3) {
    let best = Infinity, found: T.Vector3 | undefined;
    for (const e of living.enemies) {
      const at = Position.at(e), d = at.distanceTo(to);
      if (d < best) { best = d; found = this.point.copy(at); }
    }
    return found;
  }
}

// An enemy that is too far away for the rules to pose. It takes its stride from
// the columns, and its figure remembers the paws and the tail by itself. When it
// has been posed by the rules for a while, they start afresh.
function poseFar({ animal, memory }: Figure, e: Entity) {
  const rig = animal!, own = memory!, { stride, archer } = own, { bones, root } = rig;
  if (!(poseTime(e) - stride.posedAt[own.e] < .2)) forgetPose(own, !!rig.bow);
  for (const name of ["step", "weight", "speed", "lope", "side", "forward"] as const) stride[name][own.e] = Stride[name][e];
  archer.pivotStride[own.e] = Archer.pivotStride[e];
  bones.rest();
  root.position.copy(Position.at(e));
  root.rotation.set(0, Facing.yaw[e], 0);
  poseBeast(rig, { ...momentOf(e), ...own });
  return bones;
}

// Between two ticks a shot has not come as far as the rules say.
function* flown<Shot extends { readonly at: T.Vector3; readonly velocity: T.Vector3; readonly stuck?: unknown }>(shots: Iterable<Shot>, late: number) {
  for (const shot of shots) yield shot.stuck ? shot : { ...shot, at: shot.at.clone().addScaledVector(shot.velocity, late) };
}
