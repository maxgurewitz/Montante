import { Group, Mesh, Plane, Scene, Triangle, Vector3 } from "three";
import { AirWake } from "../airWake";
import { bestiary, isFolk, looks } from "../bestiary";
import { Centipede } from "../centipede";
import { Chimera } from "../chimera";
import { Cyclops } from "../cyclops";
import { hideReady, hideTexture } from "../cyclopsSurface";
import type { CorpseStore } from "../corpseStore";
import { enemyImageLoads } from "../enemyAtlases";
import { DeathFX, Figure } from "../figures";
import { creatureSurfaces } from "../impactPrograms";
import { loadingProgress, paintLoadingProgress } from "../loading";
import { openPack } from "../baked";
import { hasHair, newCoats, wearNewCoats } from "../beastHair";
import { fetchModels } from "../modelPack";
import { buildLooks, buildRigs } from "../rules/rigs";
import { PoseHistory } from "../weightedRagdoll";
import type { Show } from "./show";
import type { Stage } from "./stage";

// Build every shader that a run can ask for while the title is loading, and
// draw each of them once, so that no first cut, shot or fall has to wait.
export async function prepareShaders(stage: Stage, show: Show) {
  const { renderer, scene, camera, impacts, resolve, resolve: { pace }, atmosphere, shadows, trees, ponds } = stage, { mine, field, remains, lifts } = show;
  await paintLoadingProgress(60);
  const thaw = stage.rehearseWinter();
  mine.kit.rehearse();
  await pace.breathe();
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
  const giant = field.prepareGiant(), bear = field.prepareBear();
  const skins: Mesh[] = lion.bones.map(({ node }) => node.children[0] as Mesh);
  const surfaces: Mesh[] = [...creatureSurfaces(lion.bones), ...elder.bones.map(({ node }) => node), ...giant.bones.map(({ node }) => node), ...creatureSurfaces(bear.bones)], previews: Figure[] = [];
  for (let form = 0; form < bestiary.length; form++) {
    // Only the study of the new looks has those: see prepareLooks.
    if (isFolk(form)) continue;
    const fig = new Figure(true, form);
    previews.push(fig);
    surfaces.push(...creatureSurfaces(fig.bones));
    skins.push(...fig.bones.map(({ node }) => node.children[0] as Mesh));
    loadingProgress(60 + 4 * (form + 1) / bestiary.length);
    await pace.breathe();
  }
  // The rules' own skeletons share the shapes that were just built.
  for (const _ of buildRigs()) await pace.breathe();
  const actors = [lion.root, elder.root, giant.root, bear.root, ...previews.map(({ root }) => root)].filter(root => !root.parent), group = new Group().add(...actors);
  programs.push(resolve.prepare(scene, scene, camera), resolve.prepare(group, scene, camera),
    impacts.prepareCreatures(surfaces), shadows.prepareCreatures(renderer, surfaces), shadows.prepareCreatures(renderer, lifts.casters, false),
    shadows.prepareCreatures(renderer, mine.kit.hound ? [mine.kit.hound.model.mesh] : [], false));
  let prepared = 0;
  await Promise.all(programs.map(async task => {
    await task;
    prepared++;
    loadingProgress(64 + 8 * prepared / programs.length);
  }));
  group.remove(...actors);
  const inspect = () => inspectPrograms(stage);
  await inspect();
  // Bring the buffers of every surface along, near and far.
  const bodies = [...new Set(surfaces.map(({ geometry }) => geometry))].map(geometry => {
    const { material } = surfaces.find(surface => surface.geometry === geometry)!;
    return new Mesh(geometry, material);
  });
  await impacts.rehearse([...actors, ...bodies, ...remains.store.stockSkins(skins)], done => loadingProgress(72 + 8 * done));
  await shadows.rehearse(renderer, pace, done => loadingProgress(80 + 3 * done));
  // His creases must be there when he is first seen. In a run that is a long
  // time from now, so nobody waits for them.
  const creases = hideReady.then(() => renderer.initTexture(hideTexture()!));
  if (boss instanceof Cyclops) await Promise.race([creases, new Promise(done => setTimeout(done, 15000))]);
  ponds?.rehearse(renderer, camera);
  resolve.rehearseWake(wake, camera);
  await pace.drawn();
  // The lift adds a spotlight, which also changes the world materials' programs.
  await lifts.rehearse(async part => {
    await resolve.prepare(scene, scene, camera);
    await inspect();
    await resolve.rehearse(scene, camera, done => loadingProgress(83 + 6 * (part + done)));
  });
  // The previews die as they would in a run, so that the first blow finds the
  // code and the shadows of a falling body as warm as everything else.
  // One at a time, so that they share the parts that have just been drawn.
  await killAll(previews, stage, show, done => loadingProgress(95 + 4 * done));
  shadows.update(renderer, mine.figure, show.others, lion);
  thaw();
  await pace.drawn();
}
// Three defers link diagnostics and uniform lookups until first use, even
// after compileAsync resolves. Pay that driver cost before the hit frame.
async function inspectPrograms({ renderer, resolve: { pace } }: Stage) {
  // The first question waits for all that is still being linked.
  await pace.drawn();
  for (const program of [...renderer.info.programs ?? []]) {
    program.getUniforms();
    await pace.breathe();
  }
}
async function killAll(previews: readonly Figure[], { renderer, shadows, resolve: { pace } }: Stage, { mine, others, remains }: Show, progress: (done: number) => void) {
  for (const [i, fig] of previews.entries()) {
    const body = cutDown(fig, remains.store);
    for (let i = 0; i < 30; i++) body.update(1 / 60);
    shadows.update(renderer, mine.figure, others, undefined, [body]);
    body.dispose();
    progress((i + 1) / previews.length);
    await pace.drawn();
  }
}

// The new looks of the animals are a file of their own, which comes when somebody
// asks to see them. A run can only be laid once they are there.
let opened: Promise<void> | undefined;
export const openLooks = (progress: (done: number) => void) => opened ??= fetchModels(progress, "looks").then(file => file && openPack(file));
// Then everything about them that takes long, a little at a time: their skins,
// their hair and their shaders, as above.
let warm = false;
export async function prepareLooks(stage: Stage, show: Show, progress: (done: number) => void) {
  if (warm) return;
  const { renderer, scene, camera, impacts, resolve, resolve: { pace }, shadows } = stage, previews: Figure[] = [], worn = newCoats.worn;
  let carved = 0;
  for (const _ of buildLooks()) { progress(.4 * Math.min(1, ++carved / 75)); await pace.breathe(); }
  wearNewCoats(true);
  try {
    for (let form = 0; form < bestiary.length; form++) {
      if (!hasHair(form)) continue;
      const fig = new Figure(true, form);
      previews.push(fig);
      for (const _ of fig.growCoat()) await pace.breathe();
      progress(.4 + .25 * (form + 1) / bestiary.length);
      await pace.breathe();
    }
    const surfaces = previews.filter(({ form }) => isFolk(form)).flatMap(({ bones }) => creatureSurfaces(bones)), group = new Group().add(...previews.map(({ root }) => root));
    await Promise.all([resolve.prepare(group, scene, camera), impacts.prepareCreatures(surfaces), shadows.prepareCreatures(renderer, surfaces)]);
    progress(.72);
    await inspectPrograms(stage);
    await impacts.rehearse([...group.children], done => progress(.74 + .1 * done));
    await shadows.rehearse(renderer, pace, done => progress(.84 + .04 * done));
    group.clear();
    await killAll(previews, stage, show, done => progress(.88 + .12 * done));
    warm = true;
  } finally { wearNewCoats(worn); }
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
