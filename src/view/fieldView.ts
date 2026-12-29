import * as T from "three";
import type { BloodReceiver, IchorEvent } from "../blood";
import { bestiary, greatbow, monkeyForm, vultureForm, vultureSpit } from "../bestiary";
import { CentipedeBoss, type CentipedeCue } from "../centipede";
import { Chimera, type ChimeraAttack } from "../chimera";
import { ChimeraWake } from "../chimeraWake";
import type { Undo } from "../cueLog";
import { EnemyProjectiles } from "../enemyProjectiles";
import { DeathFX, Figure } from "../figures";
import type { GroundDirt, PawContact } from "../groundDirt";
import type { HeatHaze } from "../heatHaze";
import { killFlash, type KillPulse } from "../killFlash";
import { sprintSpeed } from "../motion";
import { acidViews } from "../rules/acid";
import type { CentipedeCues, CentipedeWound } from "../rules/centipede";
import type { ChimeraWound } from "../rules/chimera";
import { serial, type Entity } from "../rules/ecs";
import { dressEnemy, poseFar, type Struck } from "../rules/enemies";
import { fighterOf } from "../rules/fighter";
import { arena, Attacking, BossStory, centipede, chimera, Enemy, Health, living, Mind, Pack, place, Reeling, scarred, Scarred, seatOf,
  Velocity, type AttackChoice } from "../rules/schema";
import { shotViews, type ShotKind } from "../rules/shots";
import type { Blow } from "../sever";
import { VultureAcid } from "../vultureAcid";
import { behind, type FighterView, type Moment } from "./fighterView";
import { PoseTrack, upright } from "./poses";
import type { Remains, Sweeps } from "./remains";
import type { Stage } from "./stage";

// One ordinary enemy on the screen.
interface Beast {
  readonly id: Entity; readonly serial: number; readonly fig: Figure; readonly track: PoseTrack;
  readonly velocity: T.Vector3;
  // Seconds until it calls again while it stalks.
  voiceIn: number;
  spitting: boolean; reeling: boolean;
}
interface Actor<Rig> { readonly rig: Rig; readonly serial: number; readonly track: PoseTrack; pulse?: KillPulse }

// Everything that is out to get the fighters: how it looks and sounds, and
// what it does to the ground. A body here takes the pose that the rules gave
// it, and adds what only a player can notice.
export class FieldView {
  readonly shots: EnemyProjectiles;
  readonly acid: VultureAcid;
  private readonly beasts = new Map<number, Beast>();
  private lion?: Actor<Chimera>;
  private elder?: Actor<CentipedeBoss>;
  // Built before they are needed, because each takes a moment.
  private spareLion?: Chimera;
  private spareElder?: CentipedeBoss;
  readonly lionWake = new ChimeraWake();
  private readonly cry = new T.Vector3();
  private readonly point = new T.Vector3();

  constructor(private readonly stage: Stage, private readonly views: readonly FighterView[], private readonly dirt: GroundDirt,
    private readonly remains: Remains, private readonly sweeps: Sweeps) {
    this.shots = new EnemyProjectiles(dirt);
    this.acid = new VultureAcid((at, first) => stage.sound.acidSplash(at, first));
    stage.scene.add(this.shots.root, this.acid.mesh);
  }
  // Whoever has to be seen by the shadows, the camera and the shader compiler.
  get figures(): readonly { readonly fig: Figure }[] { return [...this.beasts.values()]; }
  get boss(): Chimera | CentipedeBoss | undefined { return this.elder?.rig ?? this.lion?.rig; }
  prepareLion() { return this.spareLion ??= new Chimera(); }
  prepareElder() { return this.spareElder ??= new CentipedeBoss(); }

  // ---- Taking poses from the rules
  turn() { for (const track of this.tracks()) track.turn(); }
  again() { for (const track of this.tracks()) track.again(); }
  private *tracks() {
    for (const { track } of this.beasts.values()) yield track;
    if (this.lion) yield this.lion.track;
    if (this.elder) yield this.elder.track;
  }
  posed(e: Entity, joints: readonly T.Object3D[]) {
    if (e === chimera) this.chimera().track.take(joints);
    else if (e === centipede) this.centipede().track.take(joints);
    else this.beast(e).track.take(joints);
  }
  // The tick is over. Those too far away for the rules to pose still walk.
  shown() {
    for (const e of living.enemies) {
      const { fig, track } = this.beast(e);
      if (track.moved) continue;
      poseFar(fig, e);
      track.take(fig.joints);
    }
  }
  private beast(e: Entity): Beast {
    const known = this.beasts.get(serial(e));
    if (known) return known;
    const { form, variant } = Enemy.of(e), fig = new Figure(true, variant);
    fig.finishLater = true;
    this.stage.scene.add(fig.root);
    const beast: Beast = { id: e, serial: serial(e), fig, track: new PoseTrack(fig.joints.length), velocity: new T.Vector3(),
      voiceIn: form === vultureForm ? .42 : form === 0 ? .65 + Math.random() * .65 : .75 + Math.random() * 3.1, spitting: false, reeling: false };
    this.beasts.set(beast.serial, beast);
    return beast;
  }
  private chimera() {
    if (this.lion?.serial === serial(chimera)) return this.lion;
    this.dropLion();
    const rig = this.prepareLion();
    this.spareLion = undefined;
    this.stage.scene.add(rig.root);
    return this.lion = { rig, serial: serial(chimera), track: new PoseTrack(rig.joints.length) };
  }
  private centipede() {
    if (this.elder?.serial === serial(centipede)) return this.elder;
    this.dropElder();
    const rig = this.prepareElder();
    this.spareElder = undefined;
    // It bursts in many places at once.
    this.remains.reserve(16);
    this.stage.scene.add(rig.root);
    return this.elder = { rig, serial: serial(centipede), track: new PoseTrack(rig.joints.length) };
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
    const watched = BossStory.of(arena).prey, prey = watched && fighterOf(watched).standing ? this.views[seatOf(watched)].at : undefined;
    if (this.lion && (!Mind.has(chimera) || serial(chimera) !== this.lion.serial)) this.dropLion();
    if (this.elder && (!Pack.has(centipede) || serial(centipede) !== this.elder.serial)) this.dropElder();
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
      track.lay(rig.joints, between);
      rig.dress(dt, prey);
    }
    this.shots.draw(dt, flown(shotViews(), late));
    this.acid.draw(dt, flown(acidViews(bird => this.beasts.get(serial(bird))?.fig.acidMouth), late));
    stage.trees.show(scarred.list().map(e => Scarred.of(e)));
    stage.trees.tick(moment.now, dt);
  }
  private layLion(t: number) {
    const { rig, track } = this.lion!;
    track.lay(rig.joints, t);
    upright(rig.root);
    rig.root.updateMatrixWorld(true);
  }
  private layBeast({ fig, track }: Beast, t: number) {
    track.lay(fig.joints, t);
    upright(fig.root);
    fig.root.updateMatrixWorld(true);
  }

  private drawBeast(beast: Beast, { dt, between, idle }: Moment, calls: boolean) {
    const { id, fig, track } = beast, { stage, remains } = this, { sound } = stage, at = fig.root.position;
    const { form, prey: hunted, timer } = Enemy.of(id), attack = Attacking.get(id), { archer, acidMouth: beak } = fig, bull = form === 0;
    const prey = (this.views[seatOf(hunted)] ?? this.views[0]).at, reeling = Reeling.has(id), spitting = attack?.choice === "spit";
    track.update(dt);
    dressEnemy(fig, id);
    this.layBeast(beast, between);
    if (idle) {
      fig.animate(stage.clock + 1.7 * id, 0, -1, 1, 0);
      fig.root.updateMatrixWorld(true);
    }
    beast.velocity.copy(Velocity.of(id).of);

    // A cry or a drawn bow ends with whatever it belonged to.
    if ((beast.spitting && !spitting) || (reeling && !beast.reeling)) sound.endEnemyWindup(at);
    beast.spitting = spitting;
    beast.reeling = reeling;
    beast.voiceIn -= dt;
    // Leave room for each stalking call before the next attack cue.
    const d = Math.hypot(prey.x - at.x, prey.z - at.z);
    const near = beak ? d < 13 && (timer > 1 || d > vultureSpit.range + 2.5) : archer ? d < 17 && (timer > 1 || d > greatbow.range)
      : d < (bull ? 12 : 17);
    if (beast.voiceIn <= 0 && !attack && !reeling && near && calls) {
      if (!this.call(beast, "Stalk")) sound.beast(form, false, at);
      beast.voiceIn = 3.6 + Math.random() * 4.8;
    }
    if (archer) sound.updateBowDraw(at, fig.voiceHead, attack?.choice === "bow" ? attack.cycle : -1);
    if (beak || bull || archer) fig.callGape = T.MathUtils.damp(fig.callGape, sound.callGape(at), 24, dt);
    fig.finishPose(stage.clock);
    fig.gaze?.track(prey, dt);
    remains.history.sample(fig, dt);
    if (!this.leaps(form, attack?.choice)) this.wade(beast);
  }
  // The leapers have all four feet off the ground.
  private leaps(form: number, choice?: AttackChoice) { return choice === "melee" && (form === 2 || form === 3 || form === monkeyForm); }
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
    for (const { id, fig } of this.beasts.values()) {
      const attack = Attacking.get(id);
      if (!attack || !fig.roarMouth) continue;
      const { choice, cycle, heavy } = attack;
      if (choice === "stomp") heat.add(fig.roarMouth, .92, cycle / .49, (cycle - .49) / .17);
      if (!heavy) continue;
      const { releaseAt, contactAt, size } = bestiary[fig.form];
      heat.add(fig.roarMouth, .84 * size, cycle / releaseAt, (cycle - releaseAt) / (contactAt - releaseAt));
    }
  }

  // ---- What the rules just told
  private stain(blow: Blow, lethal: boolean, pigment?: "red" | "teal") {
    const { meadow, clock } = this.stage;
    if (meadow?.root.visible) meadow.grid.stain(blow.point, blow.travel, clock, lethal, pigment);
  }
  private view(who: Entity) { return this.views[seatOf(who)]; }
  // Whoever carries the amethyst draws the blood of their kills to them. The
  // stone lights up for an ordinary enemy only.
  private drinker(who: Entity, flashes: boolean): BloodReceiver | undefined {
    if (!fighterOf(who).has("sanguine-amethyst")) return;
    return this.view(who).receiver(() => (Health.get(who)?.left ?? 0) > 0, flashes);
  }
  private find(e: Entity) { return Enemy.has(e) ? this.beasts.get(serial(e)) : undefined; }

  enemyWarns(e: Entity, choice: AttackChoice, heavy: boolean) {
    const beast = this.find(e), { sound } = this.stage;
    if (!beast) return;
    const { fig } = beast, at = fig.root.position;
    if (heavy && fig.form === 0) sound.bullCall(at, fig.voiceHead, "Warning");
    if (choice === "spit" && fig.acidMouth) sound.vultureCall(at, fig.acidMouth, "Attack");
  }
  enemyStrikes(e: Entity, choice: AttackChoice, heavy: boolean) {
    const beast = this.find(e), { sound } = this.stage;
    if (!beast) return;
    const { fig } = beast, at = fig.root.position;
    if (fig.archer) { sound.jackalCall(at, fig.voiceHead, choice === "stomp" ? "Stomp" : "Attack"); return; }
    if (fig.form === 0) sound.bullCall(at, fig.voiceHead, heavy ? "Charge" : "Attack");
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
    if (beast && at.distanceTo(this.stage.ears) < 17) this.stage.sound.bullHoof(beast.fig.root.position, last ? .58 : 1);
  }
  enemyLands(e: Entity, at: T.Vector3) {
    const beast = this.find(e), { ponds, sound } = this.stage;
    if (!beast) return;
    const { size } = bestiary[beast.fig.form];
    if (!ponds?.impact(at, .82 * size, .5 * size)) return;
    this.dirt.pawContact(at, "land", beast.fig.root.rotation.y, 5);
    sound.splash(at, .74 * size);
  }
  enemyStomps(_e: Entity, at: T.Vector3, radius: number) {
    const { ponds, sound } = this.stage;
    sound.stomp(at);
    if (ponds?.impact(at, 1.4, .94)) sound.splash(at, 1.15);
    this.dirt.slam(at, radius);
  }
  enemyHit(e: Entity, by: Entity, blow: Blow, { skin, a, b, depth = 1, ranged }: Struck): Undo | undefined {
    const beast = this.find(e);
    if (!beast) return;
    const { fig } = beast, mesh = fig.bones[skin]?.node.children[0] as T.Mesh | undefined;
    this.stain(blow, false);
    if (!ranged) this.view(by).stain(blow, false);
    if (a && b && mesh) {
      // The blade met the body where it stood at the start of the tick.
      this.layBeast(beast, 0);
      fig.wounds.slash(mesh, blow, a, b, depth);
    }
    this.stage.sound.endEnemyWindup(fig.root.position);
    this.call(beast, "Hurt");
    if (fig.archer) beast.voiceIn = Math.max(beast.voiceIn, 1.5);
    beast.reeling = true;
    return this.remains.spray(blow, false, fig.wounds);
  }
  enemyWounded(e: Entity, by: Entity) { return this.sweeps.begin(e, by); }
  enemyKilled(e: Entity, number: number, by: Entity, struck: Blow, { ranged, strike }: Struck): Undo | undefined {
    const beast = this.beasts.get(number), blow = this.sweeps.finish(e, struck), { stage, remains } = this;
    this.stain(blow, true);
    if (!ranged) this.view(by).stain(blow, true);
    if (!beast) return;
    const { fig, velocity } = beast;
    stage.sound.endEnemyWindup(fig.root.position);
    this.call(beast, "Death");
    fig.gaze?.stop();
    this.beasts.delete(number);
    this.layBeast(beast, 1);
    const body = new DeathFX(fig, stage.scene, blow, velocity, undefined, killFlash.trigger(strike, stage.clock), remains.fall(fig, fighterOf(by)), remains.store);
    return remains.add(body, this.drinker(by, true));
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
      const attack = Attacking.get(id);
      if (attack?.choice === "spit" && attack.stream && serial(attack.stream) === stream && fig.acidMouth)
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
  chimeraWound(by: Entity, { skin, cut, blow, damage, strike, fallen, dead }: ChimeraWound): Undo | undefined {
    const { lion, stage, remains } = this, lethal = dead || fallen !== undefined;
    this.stain(blow, lethal);
    if (!lion) return;
    lion.rig.slash(skin, cut, blow, damage);
    if (!dead) return remains.spray(blow, lethal, lion.rig.wounds, lethal ? this.drinker(by, false) : undefined);
    lion.pulse = killFlash.trigger(strike, stage.clock);
    lion.rig.wounds.highlight(lion.pulse);
    return this.sweeps.begin(chimera, by);
  }
  chimeraFell(by: Entity, struck: Blow, skin: number, velocity: T.Vector3, strike: number): Undo | undefined {
    const { lion, stage, remains } = this, blow = this.sweeps.finish(chimera, struck);
    if (!lion) return;
    this.layLion(1);
    this.lion = undefined;
    const { rig, pulse = killFlash.trigger(strike, stage.clock) } = lion;
    return remains.add(rig.createCorpse(stage.scene, blow, velocity, rig.meshAt(skin), pulse, remains.fall(rig, fighterOf(by)), remains.store),
      this.drinker(by, false));
  }
  // The keeper can be visited beside the remains, without a fight first.
  layRemains(at: T.Vector3) {
    const { stage, remains } = this, rig = this.prepareLion();
    this.spareLion = undefined;
    rig.root.position.copy(at);
    stage.scene.add(rig.root);
    rig.root.updateMatrixWorld(true);
    const point = new T.Vector3(.18, 1.8, 0).add(at), normal = new T.Vector3(.9, .22, .12).normalize();
    remains.add(rig.createCorpse(stage.scene, { point, plane: new T.Plane().setFromNormalAndCoplanarPoint(normal, point), sweep: [],
      travel: new T.Vector3(-.92, .16, -.24).normalize(), speed: 8, edgeFraction: .72, edgeSide: 1 }, new T.Vector3(), undefined, undefined, undefined, remains.store));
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
  centipedeStruck(by: Entity, wound: CentipedeWound, { severed, split, killed, over }: Parameters<CentipedeCues["centipedeStruck"]>[2]): Undo | undefined {
    const { elder, stage, remains } = this, { blow, source, strike } = wound, dismembered = !!(severed || split || killed);
    this.stain(blow, dismembered, "teal");
    if (source === "sword" || source === "slam") {
      stage.sound.cut(blow.point, Math.min(1, blow.speed / 16), dismembered);
      this.view(by).stain(blow, dismembered, "teal");
    }
    if (!elder) return;
    const { rig, track } = elder;
    track.lay(rig.joints, 0);
    rig.root.updateMatrixWorld(true);
    rig.mark(wound);
    if (over) rig.wounds.highlight(killFlash.trigger(strike ?? 0, stage.clock));
    return remains.spray(blow, dismembered, rig.wounds, killed ? this.drinker(by, false) : undefined);
  }

  // How near the closest living enemy is to a point, and where.
  nearest(to: T.Vector3) {
    let best = Infinity, found: T.Vector3 | undefined;
    for (const e of living.enemies) {
      const d = place(e).distanceTo(to);
      if (d < best) { best = d; found = this.point.copy(place(e)); }
    }
    return found;
  }
}

// Between two ticks a shot has not come as far as the rules say.
function* flown<Shot extends { readonly at: T.Vector3; readonly velocity: T.Vector3; readonly stuck?: unknown }>(shots: Iterable<Shot>, late: number) {
  for (const shot of shots) yield shot.stuck ? shot : { ...shot, at: shot.at.clone().addScaledVector(shot.velocity, late) };
}
