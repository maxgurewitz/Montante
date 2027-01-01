import * as T from "three";
import { BloodSpill, wetCutFace } from "./blood";
import { Skeleton } from "./corpseDecay";
import { enableInjury, injuryDefines, slashes } from "./enemyWounds";
import { stump, stumps, type Stump } from "./exposedBone";
import { OrganSpill, type Organ } from "./organSpill";
import { wearLoose } from "./claySkin";
import { drawnShape } from "./folkSplats";
import { capCorners } from "./sever";
import { frontUniforms } from "./solidFront";

// Things of one kind that wait to be used again.
class Shelf<Item> {
  private readonly items: Item[] = [];
  constructor(private readonly make: () => Item, private readonly tidy: (item: Item) => void, private readonly scrap: (item: Item) => void) {}
  take() { return this.items.pop() ?? this.make(); }
  give(item: Item) { this.tidy(item); this.items.push(item); }
  // Have this many at hand.
  stock(count: number) {
    while (this.items.length < count) this.items.push(this.make());
    return this.items as readonly Item[];
  }
  dispose() { for (const item of this.items.splice(0)) this.scrap(item); }
}
const detach = (mesh: T.Object3D) => { mesh.removeFromParent(); };
const material = (mesh: T.Mesh) => mesh.material as T.ShaderMaterial;

// The two faces of one cut. The colour runs from the core to the rim, and only
// the outline differs between wounds.
class CutFaces {
  readonly cap = new T.BufferGeometry();
  readonly material = wetCutFace();
  readonly sides = [-1, 1].map(() => new T.Mesh(this.cap, this.material));
  constructor() {
    const color = new Float32Array(capCorners * 3);
    for (let i = 0; i < color.length; i += 9) color.set([.19, .018, .025, .075, .009, .013, .075, .009, .013], i);
    this.cap.setAttribute("position", new T.BufferAttribute(new Float32Array(capCorners * 3), 3).setUsage(T.DynamicDrawUsage));
    this.cap.setAttribute("color", new T.BufferAttribute(color, 3));
  }
  dispose() { this.cap.dispose(); this.material.dispose(); }
}

// Three copies these by value when it clones a material.
type Value = { copy(from: unknown): void; clone(): Value };
const owned = (value: unknown): value is Value => {
  const v = value as Record<string, unknown> | null | undefined;
  return !!v && !!(v.isVector2 || v.isVector3 || v.isVector4 || v.isQuaternion || v.isMatrix3 || v.isMatrix4 || v.isColor);
};

// Everything that a body needs to come apart: cut skin, faces, bones, organs,
// blood and the skeleton that is left. Making these takes longer than a frame
// when several enemies fall to one blow, so they are made while the game loads
// and go from one body to the next. Nothing here is ever tied to a species.
export class CorpseStore {
  private spans = 0;
  readonly blood: Shelf<BloodSpill>;
  readonly faces = new Shelf(() => new CutFaces(), faces => faces.sides.forEach(detach), faces => faces.dispose());
  readonly skeletons = new Shelf(() => new Skeleton(this.spans, this.casts), skeleton => skeleton.detach(), skeleton => skeleton.dispose());
  private readonly organs: Record<Organ, Shelf<OrganSpill>>;
  private readonly stumps = new Map<Stump, Shelf<T.Mesh>>();
  private readonly skins = new Map<string, T.ShaderMaterial[]>();
  private readonly keys = new WeakMap<T.Material, string>();

  // `casts` holds what throws a shadow without being seen.
  constructor(scene: T.Scene, private readonly casts?: T.Object3D) {
    this.blood = new Shelf(() => new BloodSpill(scene), spill => spill.rest(), spill => spill.dispose());
    const organs = (type: Organ) => new Shelf(() => new OrganSpill(type), organ => organ.detach(), organ => organ.dispose());
    this.organs = { gut: organs("gut"), brain: organs("brain") };
  }

  organ(type: Organ) { return this.organs[type].take(); }
  giveOrgan(organ: OrganSpill) { this.organs[organ.type].give(organ); }
  private shelf(kind: Stump) {
    let shelf = this.stumps.get(kind);
    if (!shelf) this.stumps.set(kind, shelf = new Shelf<T.Mesh>(() => stump(kind), detach, mesh => material(mesh).dispose()));
    return shelf;
  }
  stump(kind: Stump) { return this.shelf(kind).take(); }
  giveStump(mesh: T.Mesh) { this.shelf(mesh.name as Stump).give(mesh); }

  // One half of this skin, as it looks now. It shares the atlases of the living
  // one, but keeps its own copy of the pose that the body died in.
  skin(source: T.ShaderMaterial) {
    const key = this.key(source), ready = this.skins.get(key)?.pop();
    const skin = ready ?? source.clone();
    if (!ready) {
      enableInjury(skin);
      for (const name of slashes) skin.uniforms[name] = { value: skin.uniforms[name].value.map((v: T.Vector4) => v.clone()) };
      skin.uniforms.cutSlopes = { value: skin.uniforms.cutSlopes.value.slice() };
      this.keys.set(skin, key);
    }
    // Refill the same uniforms, since Three and the shadows hold on to them.
    for (const [name, uniform] of Object.entries(skin.uniforms)) {
      // By now these may be the ones that everybody shares.
      if (name in front) continue;
      const from = source.uniforms[name]?.value;
      if (cutsOf.has(name)) uniform.value.forEach((v: T.Vector4, i: number) => { if (from) v.copy(from[i]); else v.set(0, 0, 0, 0); });
      else if (name === "cutSlopes") { if (from) uniform.value.set(from); else uniform.value.fill(0); }
      else if (!(name in source.uniforms)) continue;
      else if (owned(from)) { if (owned(uniform.value)) uniform.value.copy(from); else uniform.value = from.clone(); }
      else uniform.value = from;
    }
    skin.uniforms.tealBlood.value = false;
    return skin;
  }
  // One half of a part, as a body wears it, and what its eyes are drawn with.
  // The eyes belong to the body, and the skin comes back.
  half(mesh: T.Mesh) {
    const skin = this.skin(material(mesh)), half = new T.Mesh(drawnShape(mesh), skin);
    return { half, skin, eyes: wearLoose(half) };
  }
  giveSkin(skin: T.ShaderMaterial) {
    const key = this.keys.get(skin)!, waiting = this.skins.get(key);
    if (waiting) waiting.push(skin); else this.skins.set(key, [skin]);
  }
  // Skins with the same shader and the same set of uniforms can stand in for
  // each other.
  private key(skin: T.ShaderMaterial) {
    const known = this.keys.get(skin);
    if (known) return known;
    const { defines, uniforms, side, transparent, depthWrite } = skin;
    const cut: Record<string, unknown> = { ...defines, ...injuryDefines };
    const key = [side, transparent, depthWrite, ...Object.keys(cut).sort().map(name => name + "=" + cut[name]),
      ...Object.keys(uniforms).filter(name => !cutUniforms.has(name)).sort()].join();
    this.keys.set(skin, key);
    return key;
  }

  // Make enough for a crowd that dies at once. Returns all of it, to be drawn
  // once behind the loading screen: a new buffer costs as much as a new shader.
  stock(): T.Mesh[] {
    this.spans = usualSpans;
    return [
      ...this.faces.stock(5 * crowd).map(({ sides }) => sides[0]!),
      ...stumps.flatMap(kind => this.shelf(kind).stock(crowd)),
      ...Object.values(this.organs).flatMap(shelf => shelf.stock(crowd).map(({ mesh }) => mesh)),
      ...this.skeletons.stock(crowd).flatMap(({ bones, dust }) => [bones, dust]),
      ...this.blood.stock(crowd).flatMap(({ meshes }) => meshes),
    ];
  }
  // The same for the skin of these. Every part can be cut, so each of them
  // should be seen cut once. Nobody disposes of these eyes, as the next ones
  // want their shader.
  stockSkins(surfaces: readonly T.Mesh[]): T.Mesh[] {
    const halves: T.Mesh<T.BufferGeometry, T.ShaderMaterial>[] = [], kinds = new Map<string, { mesh: T.Mesh; count: number }>();
    const halve = (mesh: T.Mesh) => { halves.push(this.half(mesh).half); };
    for (const mesh of new Map(surfaces.map(mesh => [mesh.geometry, mesh])).values()) {
      const key = this.key(material(mesh)), kind = kinds.get(key);
      if (kind) kind.count++; else kinds.set(key, { mesh, count: 1 });
      halve(mesh);
    }
    for (const { mesh, count } of kinds.values()) for (let i = count; i < crowd; i++) halve(mesh);
    for (const half of halves) this.giveSkin(half.material);
    return halves;
  }
  dispose() {
    for (const shelf of [this.blood, this.faces, this.skeletons, ...Object.values(this.organs), ...this.stumps.values()]) shelf.dispose();
    for (const skins of this.skins.values()) for (const skin of skins) skin.dispose();
    this.skins.clear();
  }
}
const front = frontUniforms();
const cutsOf = new Set<string>(slashes);
const cutUniforms = new Set<string>([...slashes, "cutSlopes", "cutPlane", "tealBlood", "killPulse"]);
// Six at once is a good swing, and most bodies leave fewer bones than this.
const crowd = 6, usualSpans = 1024;
