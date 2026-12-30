import { Group, Mesh, Plane, Scene, Triangle, Vector3 } from "three";
import { AirWake } from "../airWake";
import { bestiary } from "../bestiary";
import { Centipede } from "../centipede";
import { Chimera } from "../chimera";
import { Cyclops } from "../cyclops";
import { hideReady, hideTexture } from "../cyclopsSurface";
import { Grizzly } from "../grizzly";
import type { CorpseStore } from "../corpseStore";
import { enemyImageLoads } from "../enemyAtlases";
import { DeathFX, Figure } from "../figures";
import { creatureSurfaces } from "../impactPrograms";
import { loadingProgress, paintLoadingProgress } from "../loading";
import { devFixtures } from "../study";
import { buildRigs } from "../rules/rigs";
import { PoseHistory } from "../weightedRagdoll";
import type { Show } from "./show";
import type { Stage } from "./stage";

// Build every shader that a run can ask for while the title is loading, and
// draw each of them once, so that no first cut, shot or fall has to wait.
export async function prepareShaders(stage: Stage, show: Show) {
  const { renderer, scene, camera, impacts, resolve, atmosphere, shadows, trees, ponds } = stage, { mine, field, remains, lifts } = show;
  await paintLoadingProgress(60);
  const thaw = stage.rehearseWinter();
  mine.kit.rehearse(devFixtures);
  const wake = new AirWake([0, 1]);
  const programs: Promise<unknown>[] = [
    impacts.prepareBattlefield(mine.figure, trees, ...remains.meshes, ...remains.store.stock()),
    // Sword and arrow wakes composite directly onto the screen.
    renderer.compileAsync(wake.scene, camera),
    atmosphere.ready,
  ];
  // Build one temporary rig per species while the battlefield shaders link.
  // Only shared surfaces survive loading. Poses, wounds and AI stay per spawn.
  // A boss fixture already owns the staged one.
  const { boss } = field, lion = boss instanceof Chimera ? boss : field.prepareLion(), elder = boss instanceof Centipede ? boss : field.prepareElder();
  // These two come only when they are asked for, so nobody else waits for them.
  const giant = boss instanceof Cyclops ? field.prepareGiant() : undefined;
  const bear = boss instanceof Grizzly ? boss : undefined;
  const skins: Mesh[] = lion.bones.map(({ node }) => node.children[0] as Mesh);
  const surfaces: Mesh[] = [...creatureSurfaces(lion.bones), ...elder.bones.map(({ node }) => node), ...giant?.bones.map(({ node }) => node) ?? [], ...bear ? creatureSurfaces(bear.bones) : []], previews: Figure[] = [];
  for (let form = 0; form < bestiary.length; form++) {
    const fig = new Figure(true, form);
    previews.push(fig);
    surfaces.push(...creatureSurfaces(fig.bones));
    skins.push(...fig.bones.map(({ node }) => node.children[0] as Mesh));
    await paintLoadingProgress(60 + Math.round(8 * (form + 1) / bestiary.length));
  }
  // The rules' own skeletons share the shapes that were just built.
  for (const _ of buildRigs());
  const actors = [lion.root, elder.root, ...giant ? [giant.root] : [], ...bear ? [bear.root] : [], ...previews.map(({ root }) => root)].filter(root => !root.parent), group = new Group().add(...actors);
  programs.push(resolve.prepare(scene, scene, camera), resolve.prepare(group, scene, camera),
    impacts.prepareCreatures(surfaces), shadows.prepareCreatures(renderer, surfaces), shadows.prepareCreatures(renderer, lifts.casters, false),
    shadows.prepareCreatures(renderer, mine.kit.hound ? [mine.kit.hound.model.mesh] : [], false));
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
  for (const done of impacts.rehearse(...actors, ...bodies, ...remains.store.stockSkins(skins))) await paintLoadingProgress(76 + Math.round(8 * done));
  shadows.rehearse(renderer);
  if (giant) {
    // His creases must be there when he is first seen. A very slow connection
    // brings them later.
    await Promise.race([hideReady, new Promise(done => setTimeout(done, 15000))]);
    renderer.initTexture(hideTexture()!);
  }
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
  // The previews die as they would in a run, so that the first blow finds the
  // code and the shadows of a falling body as warm as everything else.
  // One at a time, so that they share the parts that have just been drawn.
  for (const fig of previews) {
    const body = cutDown(fig, remains.store);
    for (let i = 0; i < 30; i++) body.update(1 / 60);
    shadows.update(renderer, mine.figure, show.others, lion, [body]);
    body.dispose();
  }
  shadows.update(renderer, mine.figure, show.others, lion);
  thaw();
}
// A level cut through the chest that nobody sees or hears.
function cutDown(fig: Figure, store: CorpseStore) {
  const stage = new Scene().add(fig.root);
  fig.root.updateMatrixWorld(true);
  const chest = fig.bones.find(({ node }) => node.name === "spine")!.node.children[0] as Mesh, point = chest.localToWorld(chest.geometry.boundingBox!.getCenter(new Vector3()));
  const corner = (x: number, z: number) => new Vector3(x, 0, z).add(point), a = corner(-2, -2), b = corner(2, 2);
  const blow = { point, plane: new Plane(new Vector3(0, 1, 0), -point.y), sweep: [new Triangle(a, corner(2, -2), b), new Triangle(a, b, corner(-2, 2))],
    travel: new Vector3(1, 0, 0), speed: 20, edgeFraction: .6, edgeSide: 1 };
  const motion = { history: new PoseHistory(), drive: new Vector3(), away: new Vector3(0, 0, -1), contact() {} };
  return new DeathFX(fig, stage, blow, new Vector3(), undefined, undefined, motion, store);
}
// A slow connection can deliver the full coat after the loading screen. Upload
// it on arrival instead of waiting for a creature to enter view.
export function uploadLate({ renderer }: Stage, arrived: () => void) {
  enemyImageLoads.onUpgrade = (path, texture) => {
    if (path.startsWith("./chimera-") || path.startsWith("./grizzly-") || path.startsWith("./creatures/")) renderer.initTexture(texture);
    arrived();
  };
}
