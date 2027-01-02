import * as T from "three";
import { CinderBombs } from "../cinderBombs";
import type { Figure } from "../figures";
import { giftIds, type GiftId } from "../keeperVisit";
import type { Livery } from "../livery";
import type { RewardSlot } from "../bossRewards";
import { BeltFitting, CloakFitting, CollarFitting, PairedFitting, PistolFitting, type RewardFitting } from "../rewardFitting";
import { moccasin } from "../rewardModels";
import { wornArmband } from "../armbands";
import { bakedGlove } from "../giftModels";
import { amethystSeat, bladeGlow, swordAmethyst } from "../swordAmethyst";
import { Wheellock } from "../wheellock";
import { arena, Study } from "../rules/schema";
import { HoundView } from "./houndView";
import type { Stage } from "./stage";

// What the keeper has given a fighter, on their body. Each piece is modelled
// the first time somebody reaches for it, and only shows once it is theirs.
// The seconds that the red takes from the stone to the point.
const climbs = .3;
export class Kit {
  readonly bombs: CinderBombs;
  // A drop that flies home lights the stone up for a moment.
  readonly gemFlash = { value: 0 };
  private readonly gemGone = { value: 0 };
  private readonly gemBlood = { value: 0 };
  // How long it has been drinking from the last one who died.
  private sated = Infinity;
  pistol?: Wheellock;
  hound?: HoundView;
  private armbands?: T.Mesh[];
  private gloves?: T.Mesh[];
  private boots?: T.Mesh[];
  private gem?: T.Group;
  private glow?: T.Mesh;
  private readonly worn = new Set<GiftId>();

  constructor(private readonly figure: Figure, private readonly stage: Stage, private readonly livery: Livery,
    private readonly bind: (mesh: T.Mesh) => void) {
    this.bombs = new CinderBombs(this.joint("thigh-left"));
    figure.bones[0].node.add(this.bombs.belt);
    stage.scene.add(this.bombs.root);
    // It is there from the beginning, for whoever earns it.
    figure.cloak!.surface.visible = false;
  }
  private joint(name: string) { return this.figure.root.getObjectByName(name)!; }
  private hang(mesh: T.Mesh, joint: string) {
    mesh.visible = false;
    this.bind(mesh);
    this.joint(joint).add(mesh);
    return mesh;
  }

  private armbandPair() {
    if (this.armbands) return this.armbands;
    // No build has them (see armbands.ts).
    this.armbands = import.meta.env.DEV ? [-1, 1].map(side => this.hang(wornArmband(side), side < 0 ? "arm-left" : "arm-right")) : [];
    this.figure.outfit?.gird(this.armbands);
    return this.armbands;
  }
  private glovePair() {
    return this.gloves ??= [-1, 1].map(side => {
      const glove = bakedGlove(side), name = side < 0 ? "forearm-left" : "forearm-right";
      const skin = (this.joint(name).children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material;
      const material = glove.material as T.ShaderMaterial;
      material.defines.FOREARM_SKIN = 1;
      for (const uniform of ["elbowRest", "garmentTurn", "gripCenter", "gripTurn", "gripRoll"]) material.uniforms[uniform] = skin.uniforms[uniform];
      return this.hang(glove, name);
    });
  }
  private bootPair() { return this.boots ??= ["foot-left", "foot-right"].map((name, i) => this.hang(moccasin(i ? 1 : -1), name)); }
  private belted() {
    if (this.pistol) return this.pistol;
    const pistol = this.pistol = new Wheellock(this.figure);
    this.stage.scene.add(pistol.effects.root, pistol.sight);
    return pistol;
  }

  // Model every gift now, rather than when the keeper hands it over.
  rehearse() {
    this.sync({ has: () => true });
    this.sync({ has: () => false });
  }
  // Wear exactly what the rules say this fighter owns.
  sync(owned: { has(gift: GiftId): boolean }) {
    for (const gift of giftIds) {
      const own = owned.has(gift);
      if (own === this.worn.has(gift)) continue;
      if (own) this.worn.add(gift);
      else this.worn.delete(gift);
      this.wear(gift, own);
    }
  }
  private wear(gift: GiftId, on: boolean) {
    switch (gift) {
      case "berserker-armbands": for (const band of this.armbandPair()) band.visible = on; return;
      case "gale-gloves": this.swap(this.glovePair(), on); return;
      case "wheellock": if (on) this.belted().equip(); else this.pistol?.reset(); return;
      case "cinder-bombs": if (on) this.bombs.belt.equip(); else this.bombs.belt.reset(); return;
      case "grafted-point": this.figure.setSwordPoint(on); return;
      case "feather-cloak": this.figure.cloak!.surface.visible = on; return;
      case "sanguine-amethyst":
        if (!this.gem) {
          this.gem = swordAmethyst(this.gemFlash, this.gemGone, this.gemBlood);
          this.gem.position.copy(amethystSeat);
          this.figure.bladeHeel.parent!.add(this.gem);
        }
        this.gem.visible = on;
        this.figure.drunk.value.set(0, 0);
        this.gemBlood.value = 0;
        if (on && Study.relics[arena] && !this.glow) {
          this.glow = bladeGlow(this.figure.drunk, this.figure.steel);
          this.figure.weapon!.node.add(this.glow);
        }
        this.gemGone.value = 0;
        this.gemFlash.value = on ? .16 : 0;
        return;
      case "feathered-moccasins": this.swap(this.bootPair(), on); return;
      case "dog-collar":
        if (on) this.dog();
        this.showDog(on);
        return;
      default: return gift satisfies never;
    }
  }
  private dog() {
    if (!this.hound) this.stage.scene.add((this.hound = new HoundView(this.stage, this.livery)).root);
    return this.hound;
  }
  // Blood reaches the stone. `share` of a whole draught, and no more than `most`. What
  // comes late only goes into the stone, and holds up nothing.
  drink(share: number, most: number, first: boolean) {
    const { value } = this.figure.drunk;
    if (value.y <= 0) value.x = .45;
    if (first) this.sated = 0;
    if (this.sated < climbs) value.y = Math.max(value.y, Math.min(most, value.y + share));
  }
  // The stone goes dark again, and what it drank climbs to the point and fades.
  calmGem(dt: number) {
    const { value } = this.figure.drunk, { gemFlash, gemBlood } = this;
    gemFlash.value = Math.max(0, gemFlash.value - dt * 4);
    if (this.glow) this.glow.visible = value.y > 0;
    if (value.y <= 0) return;
    this.sated += dt;
    value.x = Math.min(1.3, value.x + dt / (1.8 * climbs));
    if (this.sated > climbs) value.y = Math.max(0, value.y - dt / .95);
    gemBlood.value = Math.min(1, 2.5 * value.y);
    gemFlash.value = Math.max(gemFlash.value, Math.min(1, 1.2 * value.y));
  }
  // Left out overnight with the sword, the stone fades away, from 0 to 1.
  fadeGem(amount: number) {
    if (!this.gem?.visible) return;
    this.gemGone.value = amount;
    this.gemFlash.value = Math.min(this.gemFlash.value, 1 - amount);
    if (amount >= 1) this.gem.visible = false;
  }
  // It is there before it wears the collar.
  showDog(here: boolean) { if (this.hound) this.hound.root.visible = here; }
  // These take the place of what the fighter wore there.
  private swap(pair: T.Mesh[], on: boolean) {
    for (const item of pair) { item.parent!.children[0].visible = !on; item.visible = on; }
  }
  // How a gift is put on, for the ones that are worn.
  fitting(slot: RewardSlot): RewardFitting | undefined {
    switch (slot.id) {
      case "berserker-armbands": return new PairedFitting(slot, this.armbandPair(), slot.id);
      case "gale-gloves": return new PairedFitting(slot, this.glovePair(), slot.id);
      case "feathered-moccasins": return new PairedFitting(slot, this.bootPair(), slot.id);
      case "wheellock": return new PistolFitting(slot, this.belted().socket);
      case "cinder-bombs": return new BeltFitting(slot, this.bombs.belt);
      case "feather-cloak": return new CloakFitting(slot, this.figure.cloak!.surface);
      // The sword fittings use the blade's socket and the pommel as their targets.
      case "sanguine-amethyst": case "grafted-point": return undefined;
      case "dog-collar": return new CollarFitting(slot, this.figure, this.dog().model);
      default: return slot.id satisfies never;
    }
  }
}
