import { buildSwordPoint, galeGlove } from "./heroSurface";
import { bakedCloud } from "./splats";

// Gifts that both the keeper shows and the fighter wears.
export const bakedGlove = (side: number) => bakedCloud("gift/glove" + side, () => galeGlove(side));
export const bakedPoint = () => bakedCloud("gift/point", buildSwordPoint);
