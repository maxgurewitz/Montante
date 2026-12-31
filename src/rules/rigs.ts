import { bestiary, isFolk, looks } from "../bestiary";
import { collarSkin } from "../centipedeSculpt";
import { skeletonOf } from "../rig";
import { centipedeRig } from "./centipede";
import { chimeraRig } from "./chimeraPose";
import { cyclopsRig } from "./cyclops";
import { rigOf } from "./fighter";
import { grizzlyRig } from "./grizzlyPose";
import { fighterAt } from "./schema";

// The same for the new looks, which only their study has.
export function* buildLooks() { for (const form of looks) for (const shape of skeletonOf(form).shapes) yield shape.skin; }
// Carve every skin that a game can ask for. The first of each kind takes a
// while, and nobody should have to wait for it in the middle of a fight.
export function* buildRigs() {
  yield rigOf(fighterAt(0));
  yield rigOf(fighterAt(1));
  for (let form = 0; form < bestiary.length; form++) if (!isFolk(form)) for (const shape of skeletonOf(form).shapes) yield shape.skin;
  for (const { skin } of chimeraRig().bones.joints) yield skin;
  for (const { skin } of centipedeRig.bones.joints) yield skin;
  yield collarSkin();
  for (const { skin } of cyclopsRig.bones.joints) yield skin;
  for (const { skin } of grizzlyRig().bones.joints) yield skin;
}
