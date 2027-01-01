import * as T from "three";
import { BossRewards, type RewardSlot } from "../bossRewards";
import { haunt } from "../apparition";
import { fairyWords } from "../fairyScript";
import type { FairyDialogue } from "../fairyDialogue";
import { graftSections } from "../greatsword";
import { bindRewardChoices } from "../input";
import { liftEmpty, liftGuiding, liftRadius, liftRoof, liftSelectable, type GiftId } from "../keeperVisit";
import { reveal } from "../rehearsal";
import { clothCenterZ, clothLength, clothWidth } from "../rewardCanvas";
import type { Entity } from "../rules/ecs";
import { isStanding, liftOf } from "../rules/fighter";
import { GiftWalk, Lift, seatOf, type Seat } from "../rules/schema";
import { winter } from "../season";
import { behind, type FighterView, type Moment } from "./fighterView";
import type { Stage } from "./stage";

const game = document.getElementById("game")!, choicesUI = document.getElementById("reward-choices")!;
const { degToRad } = T.MathUtils;

// The two lifts and what lies on their cloths. The player's own opens the
// ground, lights the clearing and has gifts to press. The partner's is ghostly:
// it comes up through solid ground and takes no presses. Only its cloth weighs
// on the grass, so that anyone can see what the partner bends down for.
export class LiftView {
  private readonly own: BossRewards;
  private ghost?: BossRewards;
  private readonly cancelPress: () => void;
  private readonly mark = new T.Vector3();
  private readonly edge = new T.Vector3();
  // The player's own lift is up, or on its way.
  private staged = false;

  constructor(private readonly stage: Stage, private readonly views: readonly FighterView[], private readonly dialogue: FairyDialogue,
    private readonly me: () => Entity | undefined, private readonly choose: (gift: GiftId) => void) {
    this.own = new BossRewards(stage.ground.material, (cue, at, down) => stage.sound.machinery(cue, at, down), stage.ground.lampUniforms);
    const { light } = this.own;
    stage.scene.add(light, light.target);
    this.snowOver(this.own);
    this.cancelPress = bindRewardChoices(choicesUI, (button, action) => this.press(button, action));
  }
  // Only a shared game needs the second one, and it takes a moment to build.
  prepareGhost() {
    if (this.ghost) return this.ghost;
    const ghost = this.ghost = new BossRewards(this.stage.ground.material, () => {});
    haunt(ghost);
    this.snowOver(ghost);
    return ghost;
  }
  // Let the shaders be built with all of the lift in the picture.
  async rehearse(build: () => Promise<unknown>) {
    const { own: { root } } = this;
    this.stage.scene.add(root);
    const hide = reveal(root);
    try { await build(); }
    finally { hide(); this.own.close(); }
  }
  // Whoever casts a shadow from it, for the shader compiler.
  get casters() { return this.own.keeper.bones.map(({ node }) => node); }
  // Which fighter this browser plays decides which lift is whose.
  seat(mine: Seat, shared: boolean) {
    this.clear();
    this.views[mine].lift = this.own;
    const partner = this.views[1 - mine];
    if (partner) partner.lift = shared ? this.prepareGhost() : undefined;
  }
  get keeper() { return this.staged ? this.own : undefined; }

  draw(fighters: readonly Entity[], moment: Moment) {
    for (const f of fighters) {
      const lift = this.views[seatOf(f)].lift, visit = liftOf(f), collecting = GiftWalk.has(f);
      if (!lift) continue;
      if (!Lift.has(visit)) {
        lift.close();
        lift.root.removeFromParent();
        if (lift !== this.own) this.stage.partnerCloth.z = 0;
        else if (this.staged) this.lower();
        continue;
      }
      if (!lift.root.parent) this.stage.scene.add(lift.root);
      // It wants to be heard as soon as its collar is picked up.
      if (lift.slots.some(({ id }) => id === "dog-collar")) this.stage.sound.expectHound();
      this.snowUnder(lift);
      lift.show(Lift, visit, moment.dt, collecting, behind(moment));
      if (lift !== this.own) {
        const { x, z } = lift.root.localToWorld(this.mark.set(0, 0, clothCenterZ));
        this.stage.partnerCloth.set(x, z, lift.canvasCoverage, lift.root.rotation.y);
        continue;
      }
      if (!this.staged) this.raise();
      this.stage.liftOpening.w = lift.soilRise;
      this.stage.clothClearing.z = lift.canvasCoverage;
      const stage = Lift.claimed.of(visit) || Lift.retreat[visit] >= 0 ? "departing" : collecting ? "collecting" : liftSelectable(Lift, visit) ? "offering"
        : liftEmpty(Lift, visit) && liftGuiding(Lift, visit) ? "empty" : "arriving";
      // Every gift is taken already.
      if (stage === "empty" && game.dataset.reward !== stage) this.dialogue.say(fairyWords.noGifts);
      game.dataset.reward = stage;
    }
  }
  // Snow lies on the roof, and the cloth presses it flat where it is spread.
  private readonly caps = new Map<BossRewards, { cap: T.Mesh; pressed: boolean }>();
  private snowOver(lift: BossRewards) {
    const cap = this.stage.snow.cap(liftRadius);
    cap.position.y = liftRoof;
    lift.cabin.add(cap);
    this.caps.set(lift, { cap, pressed: false });
  }
  private snowUnder(lift: BossRewards) {
    const held = this.caps.get(lift)!;
    held.cap.visible = winter.cover.value > 0;
    // While it lies there the snow keeps below it by itself. The print is for later.
    const spread = lift.canvasCoverage > .99;
    if (spread === held.pressed) return;
    held.pressed = spread;
    if (!spread) return;
    const { elements: m } = lift.root.matrixWorld, { x, z } = this.mark.set(0, 0, clothCenterZ).applyMatrix4(lift.root.matrixWorld);
    this.stage.snow.pressFlat(x, z, Math.atan2(m[8], m[10]), clothWidth + .1, clothLength + .1);
  }
  private raise() {
    const { own, stage: { clothClearing, liftOpening } } = this;
    this.staged = true;
    const cloth = own.root.localToWorld(this.mark.set(0, 0, clothCenterZ));
    clothClearing.set(cloth.x, cloth.z, 0);
    liftOpening.set(own.opening.x, own.opening.z, liftRadius, 0);
    choicesUI.replaceChildren(...own.choices.map(({ id, name }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.hidden = true;
      button.dataset.item = id;
      button.setAttribute("aria-label", "Equip " + name);
      return button;
    }));
  }
  private lower() {
    this.staged = false;
    this.cancelPress();
    this.dialogue.dismissInvitation();
    choicesUI.replaceChildren();
    delete game.dataset.reward;
    this.stage.liftOpening.set(0, 0, 0, 0);
    this.stage.clothClearing.z = 0;
  }
  clear() {
    if (this.staged) this.lower();
    this.stage.partnerCloth.z = 0;
    for (const lift of [this.own, this.ghost]) { lift?.close(); lift?.root.removeFromParent(); }
  }
  cancel() { this.cancelPress(); }

  // ---- The gifts can be pressed where they lie
  // `open` is false while a menu covers the field.
  layButtons(open: boolean) {
    if (!this.staged) return;
    const f = this.me(), { camera, canvas } = this.stage, ready = open && !!f && this.offers(f) && isStanding(f);
    camera.updateMatrixWorld();
    const { slots } = this.own, width = canvas.clientWidth, height = canvas.clientHeight;
    for (const button of choicesUI.querySelectorAll("button")) {
      const slot = slots.find(({ id }) => id === button.dataset.item);
      button.hidden = !ready || !slot || !this.place(button, slot, slots, width, height);
    }
  }
  private offers(f: Entity) { const visit = liftOf(f); return Lift.has(visit) && liftSelectable(Lift, visit) && !GiftWalk.has(f); }
  private place(button: HTMLButtonElement, slot: RewardSlot, slots: readonly RewardSlot[], width: number, height: number) {
    const { mark, edge, stage: { camera } } = this;
    mark.copy(slot.mark).project(camera);
    if (Math.abs(mark.x) > 1 || Math.abs(mark.y) > 1 || mark.z < -1 || mark.z > 1) return false;
    const x = (mark.x + 1) * width * .5, y = (1 - mark.y) * height * .5;
    const unit = .5 * height * camera.zoom / (Math.tan(degToRad(camera.fov / 2)) * camera.position.distanceTo(slot.mark));
    let w = Math.max(48, Math.min(1.17, 2.12 / slots.length) * unit), h = Math.max(46, .70 * unit);
    if (slot.id === "grafted-point") for (const [along, halfWidth] of graftSections) for (const side of [-1, 1]) {
      slot.model.children[0].localToWorld(edge.set(side * halfWidth, along, 0)).project(camera);
      w = Math.max(w, Math.abs(edge.x - mark.x) * width + 6);
      h = Math.max(h, Math.abs(edge.y - mark.y) * height + 6);
    }
    let left = x - w * .5, right = x + w * .5, top = y - h * .5, bottom = y + h * .5;
    // From beside the keeper the row of gifts runs vertically on screen.
    // Divide each pair of tap targets on the axis that separates them best.
    for (const neighbor of slots) {
      if (neighbor === slot) continue;
      edge.copy(neighbor.mark).project(camera);
      const dx = (edge.x - mark.x) * width * .25, dy = (mark.y - edge.y) * height * .25;
      if (Math.abs(dx) >= Math.abs(dy)) {
        if (dx < 0) left = Math.max(left, x + dx);
        else right = Math.min(right, x + dx);
      } else if (dy < 0) top = Math.max(top, y + dy);
      else bottom = Math.min(bottom, y + dy);
    }
    Object.assign(button.style, { left: (left + right) * .5 + "px", top: (top + bottom) * .5 + "px", width: right - left + "px", height: bottom - top + "px" });
    return true;
  }
  private press(button: HTMLButtonElement, action: "inspect" | "equip") {
    const f = this.me(), gift = this.own.slots.find(({ id }) => id === button.dataset.item)?.id;
    if (button.hidden || !gift || !f || !this.offers(f)) return;
    if (action === "inspect") { this.describe(gift); return; }
    this.choose(gift);
    this.dialogue.dismissInvitation();
    button.hidden = true;
  }
  describe(gift: GiftId) {
    const item = this.own.choices.find(({ id }) => id === gift);
    if (item) this.dialogue.explain(game.dataset.controls === "touch" ? item.touchDescription : item.description);
  }
}
