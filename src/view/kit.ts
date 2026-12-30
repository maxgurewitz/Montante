import * as T from "three";
import { CinderBombs } from "../cinderBombs";
import { featherCloak } from "../featherCloak";
import type { Figure } from "../figures";
import { galeGlove } from "../heroSurface";
import { giftIds, type GiftId } from "../keeperVisit";
import { bleach, type Livery } from "../livery";
import { sleeveArmband } from "../panedSleeve";
import type { RewardSlot } from "../bossRewards";
import { BeltFitting, CloakFitting, CollarFitting, PairedFitting, PistolFitting, type RewardFitting } from "../rewardFitting";
import { moccasin } from "../rewardModels";
import { cloud } from "../splats";
import { amethystSeat, swordAmethyst } from "../swordAmethyst";
import { Wheellock } from "../wheellock";
import { HoundView } from "./houndView";
import type { Stage } from "./stage";

// What the keeper has given a fighter, on their body. Each piece is modelled
// the first time somebody reaches for it, and only shows once it is theirs.
export class Kit {
  readonly bombs: CinderBombs;
  // A drop that flies home lights the stone up for a moment.
  readonly gemFlash = { value: 0 };
  pistol?: Wheellock;
  hound?: HoundView;
  private armbands?: T.Mesh[];
  private gloves?: T.Mesh[];
  private boots?: T.Mesh[];
  private cloak?: T.Mesh;
  private gem?: T.Group;
  private readonly worn = new Set<GiftId>();

  constructor(private readonly figure: Figure, private readonly stage: Stage, private readonly livery: Livery,
    private readonly bind: (mesh: T.Mesh) => void) {
    this.bombs = new CinderBombs(this.joint("thigh-left"));
    figure.bones[0].node.add(this.bombs.belt);
    stage.scene.add(this.bombs.root);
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
    this.armbands = [-1, 1].map(side => {
      const band = cloud(sleeveArmband(side));
      band.name = "Berserker armband";
      return this.hang(band, side < 0 ? "arm-left" : "arm-right");
    });
    this.figure.outfit?.gird(this.armbands);
    return this.armbands;
  }
  private glovePair() {
    return this.gloves ??= [-1, 1].map(side => {
      const glove = cloud(galeGlove(side)), name = side < 0 ? "forearm-left" : "forearm-right";
      const skin = (this.joint(name).children[0] as T.Mesh<T.BufferGeometry, T.ShaderMaterial>).material;
      const material = glove.material as T.ShaderMaterial;
      material.defines.FOREARM_SKIN = 1;
      for (const uniform of ["elbowRest", "garmentTurn", "gripCenter", "gripTurn", "gripRoll"]) material.uniforms[uniform] = skin.uniforms[uniform];
      return this.hang(glove, name);
    });
  }
  private bootPair() { return this.boots ??= ["foot-left", "foot-right"].map((name, i) => this.hang(moccasin(i ? 1 : -1), name)); }
  private featherCloak() {
    if (this.cloak) return this.cloak;
    const cloak = this.cloak = featherCloak(false), material = cloak.material as T.ShaderMaterial;
    material.defines.CAPE_CLOTH = 1;
    material.uniforms.capeBones = { value: this.figure.cloak!.cloth.bones };
    cloak.frustumCulled = false;
    this.hang(cloak, "cape");
    if (this.livery === "bone") bleach(cloak);
    return cloak;
  }
  private belted() {
    if (this.pistol) return this.pistol;
    const pistol = this.pistol = new Wheellock(this.figure);
    this.stage.scene.add(pistol.effects.root, pistol.sight);
    return pistol;
  }

  // Model every gift now, rather than when the keeper hands it over. The dog
  // takes a while, and so far it only comes with its fixture.
  rehearse(withDog: boolean) {
    this.sync({ has: gift => withDog || gift !== "dog-collar" });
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
      case "feather-cloak": this.featherCloak().visible = on; return;
      case "sanguine-amethyst":
        if (!this.gem) {
          this.gem = swordAmethyst(this.gemFlash);
          this.gem.position.copy(amethystSeat);
          this.figure.bladeHeel.parent!.add(this.gem);
        }
        this.gem.visible = on;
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
    if (!this.hound) this.stage.scene.add((this.hound = new HoundView(this.stage)).root);
    return this.hound;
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
      case "feather-cloak": return new CloakFitting(slot, this.featherCloak());
      // The sword fittings use the blade's socket and the pommel as their targets.
      case "sanguine-amethyst": case "grafted-point": return undefined;
      case "dog-collar": return new CollarFitting(slot, this.figure, this.dog().model);
      default: return slot.id satisfies never;
    }
  }
}
