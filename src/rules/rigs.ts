import { bestiary } from "../bestiary";
import { centipedeRig } from "./centipede";
import { chimeraRig } from "./chimera";
import { rigOf } from "./enemies";
import { fighterIn } from "./fighter";

// Build every skeleton that a game can ask for. The first of each kind takes a
// while, and nobody should have to wait for it in the middle of a fight.
export function* buildRigs() {
  yield fighterIn(0);
  yield fighterIn(1);
  for (let form = 0; form < bestiary.length; form++) yield rigOf(form);
  yield chimeraRig();
  yield centipedeRig();
}
