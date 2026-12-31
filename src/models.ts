import { MeshBasicMaterial, Scene, Vector3 } from "three";
import { recordModels } from "./baked";
import { bestiary, isFolk, looks } from "./bestiary";
import { BrokenGround } from "./brokenGround";
import { Centipede } from "./centipede";
import { Chimera } from "./chimera";
import { CorpseStore } from "./corpseStore";
import { Cyclops } from "./cyclops";
import { featherCloak } from "./featherCloak";
import { Figure } from "./figures";
import { bakedArmband, bakedGlove, bakedPoint } from "./giftModels";
import { Grizzly } from "./grizzly";
import { HoundModel } from "./houndModel";
import { treeSeeds } from "./lightingBake";
import { LiftKeeper, moccasin } from "./rewardModels";
import { RidingCape } from "./ridingCape";
import { RidingOutfit } from "./ridingOutfit";
import { buildRigs } from "./rules/rigs";
import { growTree } from "./trees";
import { beltHook, wheellockModel } from "./wheellockModel";

// Puts together everything that the loading screen asks for, only to see each
// baked() model go by. tools/bake_models.mjs packs them. The new looks of the
// animals are a pack of their own.
export function buildModels(record: (name: string, model: unknown) => void, pack: "game" | "looks" = "game") {
  recordModels(record);
  try {
    if (pack === "looks") {
      for (const form of looks) new Figure(true, form);
      return;
    }
    for (const crest of ["sun", "moon"] as const) {
      const hero = new Figure(false, 0);
      hero.outfit = new RidingOutfit(hero);
      new RidingCape(hero).embroider(crest);
    }
    for (let form = 0; form < bestiary.length; form++) if (!isFolk(form)) new Figure(true, form);
    new Cyclops(new CorpseStore(new Scene()).skeletons); new Chimera(); new Centipede(); new Grizzly(); new HoundModel();
    new BrokenGround(new MeshBasicMaterial(), () => false);
    for (const _ of buildRigs());
    for (const seed of treeSeeds) growTree(seed, new Vector3());
    new LiftKeeper();
    for (const side of [-1, 1]) {
      moccasin(side);
      bakedGlove(side); bakedArmband(side); bakedArmband(side, true);
    }
    bakedPoint(); wheellockModel(); beltHook(); featherCloak(false); featherCloak(true);
  } finally { recordModels(undefined); }
}
