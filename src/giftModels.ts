import { berserkerArmband, buildSwordPoint, galeGlove } from "./heroSurface";
import { sleeveArmband } from "./panedSleeve";
import { bakedCloud } from "./splats";

// Gifts that both the keeper shows and the fighter wears.
export const bakedGlove = (side: number) => bakedCloud("gift/glove" + side, () => galeGlove(side));
export const bakedPoint = () => bakedCloud("gift/point", buildSwordPoint);
export const bakedArmband = (side: number, worn = false) => worn ? bakedCloud("gift/armband-worn" + side, () => sleeveArmband(side))
  : bakedCloud("gift/armband" + side, () => berserkerArmband(side));
