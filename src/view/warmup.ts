import type { Mesh } from "three";
import { AirWake } from "../airWake";
import { bestiary } from "../bestiary";
import { Chimera } from "../chimera";
import { enemyImageLoads } from "../enemyAtlases";
import { Figure } from "../figures";
import { creatureSurfaces } from "../impactPrograms";
import { loadingProgress, paintLoadingProgress } from "../loading";
import { buildRigs } from "../rules/rigs";
import type { Show } from "./show";
import type { Stage } from "./stage";

// Build every shader that a fight can ask for while the title is loading, so
// that no first cut, shot or fall has to wait for one.
export async function prepareShaders(stage: Stage, show: Show) {
  const { renderer, scene, camera, impacts, resolve, atmosphere, shadows, trees } = stage, { mine, field, remains, lifts } = show;
  await paintLoadingProgress(60);
  const programs: Promise<unknown>[] = [
    impacts.prepareBattlefield(mine.figure, trees, ...mine.effects),
    resolve.prepare(field.acid.mesh, scene, camera),
    // Sword and arrow wakes composite directly onto the screen.
    renderer.compileAsync(new AirWake([0, 1]).scene, camera),
    atmosphere.ready,
  ];
  // Build one temporary rig per species while the battlefield shaders link.
  // Only shared surfaces survive loading. Poses, wounds and AI stay per spawn.
  // A boss fixture already owns the staged Chimera.
  const lion = field.boss instanceof Chimera ? field.boss : field.prepareLion();
  const surfaces: Mesh[] = creatureSurfaces(lion.bones), previews: Figure[] = [];
  for (let form = 0; form < bestiary.length; form++) {
    const fig = new Figure(true, form);
    previews.push(fig);
    surfaces.push(...creatureSurfaces(fig.bones));
    await paintLoadingProgress(60 + Math.round(12 * (form + 1) / bestiary.length));
  }
  // The rules' own skeletons share the shapes that were just built.
  for (const _ of buildRigs());
  programs.push(impacts.prepareCreatures(surfaces), shadows.prepareCreatures(renderer, surfaces));
  let prepared = 0;
  await Promise.all(programs.map(async task => {
    await task;
    prepared++;
    loadingProgress(72 + Math.round(8 * prepared / programs.length));
  }));
  // The lift adds a spotlight, which also changes the world materials' programs.
  await paintLoadingProgress(85);
  await lifts.rehearse(() => resolve.prepare(scene, scene, camera));
  await paintLoadingProgress(94);
  // Three defers link diagnostics and uniform lookups until first use, even
  // after compileAsync resolves. Pay that driver cost before the hit frame.
  for (const program of renderer.info.programs ?? []) program.getUniforms();
  resolve.primeMeshes(surfaces, scene, camera, remains.meshes);
  for (const fig of previews) fig.dispose();
  shadows.update(renderer, mine.figure, show.others, lion);
}
// A slow connection can deliver the full coat after the loading screen. Upload
// it on arrival instead of waiting for a creature to enter view.
export function uploadLate({ renderer }: Stage, arrived: () => void) {
  enemyImageLoads.onUpgrade = (path, texture) => {
    if (path.startsWith("./chimera-") || path.startsWith("./creatures/")) renderer.initTexture(texture);
    arrived();
  };
}
