import { bestiary, type BossKind } from "../bestiary";
import { collarSkin } from "../centipedeSculpt";
import { skeletonOf } from "../rig";
import { centipedeRig } from "./centipede";
import { chimeraRig } from "./chimeraPose";
import { cyclopsRig } from "./cyclops";
import { rigOf } from "./fighter";
import { grizzlyRig } from "./grizzlyPose";
import { fighterAt } from "./schema";

// Carve every skin that a game can ask for. The first of each kind takes a
// while, and nobody should have to wait for it in the middle of a fight. The
// bosses are apart, as they can follow once the title is there.
export function* buildRigs() {
  yield rigOf(fighterAt(0));
  yield rigOf(fighterAt(1));
  for (const form of bestiary.keys()) for (const shape of skeletonOf(form).shapes) yield shape.skin;
}
export function* buildBossRig(kind: BossKind) {
  const { bones } = { chimera: chimeraRig, centipede: () => centipedeRig, cyclops: () => cyclopsRig, grizzly: grizzlyRig }[kind]();
  for (const { skin } of bones.joints) yield skin;
  if (kind === "centipede") yield collarSkin();
}
