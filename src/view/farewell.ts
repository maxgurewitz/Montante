import { Line3, MathUtils, Vector2, Vector3 } from "three";
import { openingDistance, openingLiftDistance } from "../keeperVisit";
import { dayNight } from "../dayNight";
import { bladeLength, greatsword, swordPoint } from "../greatsword";
import type { SeasonName } from "../season";
import { DawnReturn } from "../dawnReturn";
import { DeathDrag } from "../deathDrag";
import { DeathScene } from "../deathScene";
import { torsoAtRest } from "../playerKnockdown";
import { stepAcid } from "../rules/acid";
import { buryCyclops, cyclopsLives, recallCyclops, showCyclops, stepCyclops } from "../rules/cyclops";
import { buryCentipede, centipedeLives, recallCentipede, showCentipede, stepCentipede } from "../rules/centipede";
import { chimeraLives, recallChimera, showChimera, stepChimera } from "../rules/chimera";
import { grizzlyLives, recallGrizzly, showGrizzly, stepGrizzly } from "../rules/grizzly";
import { Game } from "../rules/ecs";
import { everyFighter, recallStance } from "../rules/fighter";
import { clearHits } from "../rules/hits";
import { arena, Clock, Knocked } from "../rules/schema";
import { mournHounds } from "../rules/hounds";
import { stepShots } from "../rules/shots";
import { tumble } from "../rules/stride";
import { now, setTime, step } from "../rules/time";
import { wood } from "../rules/wood";
import { LocalSession, type Session } from "../session";
import { approachDistance, type Landing } from "../worldSeed";
import { gameplayFrame, type Cameraman } from "./cameraman";
import type { Show } from "./show";
import type { Stage } from "./stage";

// The end of a run, as one player sees it: they fall, and the pack drags them
// out of the picture. The rules know nothing of this. Everything that moves
// here moves on a copy of the game, taken when the run itself was over.
export class Farewell {
  readonly scene: DeathScene;
  private readonly drag?: DeathDrag;
  private taken?: LocalSession;
  constructor(private readonly stage: Stage, private readonly show: Show, private readonly run: Session) {
    // Choose who takes them before the camera follows the fall.
    this.drag = DeathDrag.plan(show.me!, stage.camera);
    this.scene = new DeathScene(show.mine.figure, stage.scene, stage.bleed, this.drag);
    show.mourning = true;
    stage.flash = 0;
  }
  // What to play and draw from now on.
  get session(): Session { return this.taken ?? this.run; }
  // The camera has stopped, and the others have come for them.
  get leaving() { return !!this.scene.procession; }
  get pulling() { return !!this.scene.procession?.pulling; }
  // Enough has been seen to ask whether to play again.
  get over() { return this.scene.showReplay; }

  // After everything has been drawn where it is now.
  update(dt: number) {
    const { scene, show, stage } = this, { me } = show;
    if (me && Knocked.has(me)) scene.update(dt, torsoAtRest(Knocked, me));
    if (this.leaving && !this.taken) this.setOff();
    if (this.leaving && !scene.procession!.departed) stage.press(show.mine.at, 0, 0, .58, 1);
    // The sword stays behind. Snow would hide it.
    if (this.leaving) {
      const { bladeTip } = show.mine.figure;
      stage.snow.bedBlade(bladeTip.parent!.getWorldPosition(hilt), bladeTip.getWorldPosition(point));
    }
    scene.follow(stage.camera, stage.target, dt);
  }
  private setOff() {
    const { run, show } = this;
    show.field.hush();
    run.rest?.();
    this.taken = new LocalSession(show, new Game().copy(run.game), run.seat, this.haul, run.between * step);
    this.taken.game.enter();
  }
  // One tick of the scene.
  private readonly haul = () => {
    setTime(Clock.tick[arena]);
    for (const f of everyFighter()) recallStance(f);
    recallChimera();
    recallCentipede();
    recallCyclops();
    recallGrizzly();
    // Nobody is left for a stray arrow to hurt.
    clearHits();
    this.drag!.update(step, now);
    this.mourn(step);
    tumble(step);
    stepAcid(step);
    stepShots(step);
    // A boss that died with them still has to come down.
    if (!chimeraLives()) stepChimera(step);
    if (!grizzlyLives()) stepGrizzly(step);
    if (!centipedeLives()) {
      stepCentipede(step);
      buryCentipede(step);
    }
    if (!cyclopsLives()) {
      stepCyclops(step);
      buryCyclops(step);
    }
    showChimera();
    showCentipede();
    showCyclops();
    showGrizzly();
    wood.tick(step);
    Clock.tick[arena]++;
  };
  // Look into the scene, from a page that has the run itself before it again.
  visit(what: () => void) {
    this.session.game.enter();
    what();
    this.run.game.enter();
  }
  // Their dogs go with them, or stay with those who stay.
  mourn(dt: number, gone = false) { mournHounds(dt, this.show.me, this.leaving ? this.drag?.heading : undefined, gone); }
  leaveBlade() { this.scene.leaveBlade(this.stage.scene); }
  dispose() { this.scene.dispose(); }
}

const hilt = new Vector3(), point = new Vector3(), nearest = new Vector3(), standstill = new Vector2();
// The next fighter comes through the wood at first light and takes up the
// sword that the last one dropped. The land changes in the dark on the way.
export class Dawn {
  readonly shot: DawnReturn;
  private turns?: SeasonName;
  // The blade was longer than it will be in the morning.
  private readonly grafted: boolean;
  private readonly end = new Vector3();
  // `plant` changes the land around the sword, and says which other
  // season comes with it. `wake` sets out the new run, and
  // `rise` is for when the sword is up and the run can begin.
  constructor(private readonly stage: Stage, private readonly show: Show, private readonly farewell: Farewell,
    private readonly plant: (landing: Landing) => SeasonName | undefined, private readonly wake: (landing: Landing) => void,
    private readonly rise: (landing: Landing) => void) {
    this.shot = new DawnReturn(show.mine.figure, dayNight.hour, stage.camera, stage.target, (stand, back) => this.clear(stand, back));
    this.grafted = show.mine.figure.restingBladeLength > bladeLength;
    if (farewell.scene.procession?.departed) farewell.leaveBlade();
    // The overnight camera turn can reveal the procession beyond the old frame.
    show.field.clear();
  }
  // Dry ground for the lift, and no trunk on the way to the sword.
  private clear(stand: Vector3, back: Vector3) {
    const { ponds, trees } = this.stage;
    if (ponds && !ponds.layout.dryClearing(stand.clone().addScaledVector(back, -openingDistance), back.clone().negate())) return false;
    const lane = new Line3(stand.clone().addScaledVector(back, approachDistance), stand.clone().addScaledVector(back, -openingLiftDistance));
    return trees.slots.every(({ key, top, mesh: { position: p, scale } }) => {
      if (!key || top) return true;
      lane.closestPointToPoint(p, true, nearest);
      // Leave enough room for the fighter to enter under the canopy.
      const behind = (p.x - stand.x) * back.x + (p.z - stand.z) * back.z;
      return nearest.distanceTo(p) > (behind > 0 ? 2.95 : 1.7) * scale.x;
    });
  }

  get walking() { return this.shot.walking; }
  get grip() { return this.shot.grip; }

  update(dt: number) {
    const { shot, stage, show, farewell } = this, { mine } = show, { meadow, lawn, snow, sound, clock } = stage, { walking, lifting } = shot;
    shot.elapsed += dt;
    // The new land has just faded in, still in the old season. Now the other
    // one comes to it, out from the sword, and is there when the run begins.
    if (this.turns && shot.blended) {
      stage.turnSeason(this.turns, shot.grip, shot.remaining);
      this.turns = undefined;
    }
    if (shot.walking) {
      if (!walking) {
        meadow?.fadeBlood(0);
        lawn?.fadeBlood(0);
        snow.fadeBlood(0);
        stage.wilds?.fadeBlood(0);
        this.wake(shot.landing);
      }
      shot.poseHero(clock, foot => mine.step(foot, .28, mine.dirt.bootContact(foot), standstill));
      mine.settleCloth(0);
      if (!lifting && shot.lifting) sound.reclaimBlade(shot.grip);
      stage.press(mine.at, 0, 0, .6, .78);
    } else {
      const { faded } = shot;
      if (!this.changed) this.keepHounds(dt);
      mine.figure.rustPoint(shot.rusted);
      mine.kit.fadeGem(shot.rusted);
      farewell.scene.fadeBlood(faded);
      mine.blood.fadeBlade(faded);
      meadow?.fadeBlood(faded);
      lawn?.fadeBlood(faded);
      snow.fadeBlood(faded);
      stage.wilds?.fadeBlood(faded);
    }
    if (show.me) mine.settle(show.me, dt);
    show.remains.age(dt * 2);
    stage.trees.tick(now, dt);
    dayNight.setHour(shot.hour);
    stage.syncLighting();
    if (shot.finished) this.rise(shot.landing);
  }
  frame(cameraman: Cameraman) {
    const { shot, stage: { camera, target } } = this;
    shot.frame(camera, target, cameraman.zoom(0, 0), gameplayFrame);
  }
  // Part a dense stand around the steel, or the snow. Grass springs back after the lift.
  bedBlade() {
    const { shot } = this;
    if (shot.lifting) return;
    const left = this.grafted ? MathUtils.lerp(1, greatsword.tip / swordPoint.tip, MathUtils.smoothstep(shot.rusted, .5, 1)) : 1;
    this.stage.bedBlade(shot.grip, this.end.lerpVectors(shot.grip, shot.tip, left), shot.bladeWeight);
  }
  // After the picture is drawn, so that the old land can fade over the new.
  blend() {
    this.shot.blendNight(this.stage.renderer, () => {
      this.changed = true;
      // Whoever still lies here, or sits by them, fades away with the old land.
      this.farewell.leaveBlade();
      this.show.mate?.view.hide();
      this.show.mine.kit.showDog(false);
      this.turns = this.plant(this.shot.landing);
    });
  }
  private changed = false;
  // Until then the dogs go on after the pack, or keep watch.
  private keepHounds(dt: number) {
    const { show, farewell, stage: { clock } } = this;
    farewell.visit(() => {
      if (farewell.leaving) farewell.mourn(dt, true);
      for (const f of everyFighter()) show.view(f).drawHound(f, { dt, now: clock, between: 1 });
    });
  }
  dispose() {
    this.shot.dispose();
    this.stage.snow.fadeBlood(0);
    this.stage.wilds?.fadeBlood(0);
  }
}
