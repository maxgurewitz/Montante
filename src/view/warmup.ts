import { Group, Mesh } from "three";
import { AirWake } from "../airWake";
import { bestiary } from "../bestiary";
import { CentipedeBoss } from "../centipede";
import { Chimera } from "../chimera";
import { enemyImageLoads } from "../enemyAtlases";
import { Figure } from "../figures";
import { creatureSurfaces } from "../impactPrograms";
import { loadingProgress, paintLoadingProgress } from "../loading";
import { buildRigs } from "../rules/rigs";
import type { Show } from "./show";
import type { Stage } from "./stage";

// Build every shader that a run can ask for while the title is loading, and
// draw each of them once, so that no first cut, shot or fall has to wait.
export async function prepareShaders(stage: Stage, show: Show) {
  const { renderer, scene, camera, impacts, resolve, atmosphere, shadows, trees, ponds } = stage, { mine, field, remains, lifts } = show;
  await paintLoadingProgress(60);
  mine.kit.rehearse();
  const wake = new AirWake([0, 1]);
  const programs: Promise<unknown>[] = [
    impacts.prepareBattlefield(mine.figure, trees, ...remains.meshes),
    // Sword and arrow wakes composite directly onto the screen.
    renderer.compileAsync(wake.scene, camera),
    atmosphere.ready,
  ];
  // Build one temporary rig per species while the battlefield shaders link.
  // Only shared surfaces survive loading. Poses, wounds and AI stay per spawn.
  // A boss fixture already owns the staged one.
  const { boss } = field, lion = boss instanceof Chimera ? boss : field.prepareLion(), elder = boss instanceof CentipedeBoss ? boss : field.prepareElder();
  const surfaces: Mesh[] = [...creatureSurfaces(lion.bones), ...elder.bones.map(({ node }) => node)], previews: Figure[] = [];
  for (let form = 0; form < bestiary.length; form++) {
    const fig = new Figure(true, form);
    previews.push(fig);
    surfaces.push(...creatureSurfaces(fig.bones));
    await paintLoadingProgress(60 + Math.round(8 * (form + 1) / bestiary.length));
  }
  // The rules' own skeletons share the shapes that were just built.
  for (const _ of buildRigs());
  const actors = [lion.root, elder.root, ...previews.map(({ root }) => root)].filter(root => !root.parent), group = new Group().add(...actors);
  programs.push(resolve.prepare(scene, scene, camera), resolve.prepare(group, scene, camera),
    impacts.prepareCreatures(surfaces), shadows.prepareCreatures(renderer, surfaces), shadows.prepareCreatures(renderer, lifts.casters, false));
  group.remove(...actors);
  let prepared = 0;
  await Promise.all(programs.map(async task => {
    await task;
    prepared++;
    loadingProgress(68 + Math.round(8 * prepared / programs.length));
  }));
  // Three defers link diagnostics and uniform lookups until first use, even
  // after compileAsync resolves. Pay that driver cost before the hit frame.
  const inspect = () => { for (const program of renderer.info.programs ?? []) program.getUniforms(); };
  inspect();
  // Bring the buffers of every surface along, near and far.
  const bodies = [...new Set(surfaces.map(({ geometry }) => geometry))].map(geometry => {
    const { material } = surfaces.find(surface => surface.geometry === geometry)!;
    return new Mesh(geometry, material);
  });
  for (const done of impacts.rehearse(...actors, ...bodies)) await paintLoadingProgress(76 + Math.round(8 * done));
  shadows.rehearse(renderer);
  ponds?.rehearse(renderer, camera);
  resolve.rehearseWake(wake, camera);
  await paintLoadingProgress(88);
  // The lift adds a spotlight, which also changes the world materials' programs.
  await lifts.rehearse(async () => {
    await resolve.prepare(scene, scene, camera);
    inspect();
    resolve.rehearse(scene, camera);
  });
  await paintLoadingProgress(94);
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
