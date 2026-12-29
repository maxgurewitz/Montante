import * as T from "three";
import { BloodFilm, bloodMistMaterial, wetCutFace } from "./blood";
import { injuryDefines } from "./enemyWounds";
import { decayMaterials } from "./corpseDecay";
import type { Figure } from "./figures";
import { cloud } from "./splats";
import type { SplatResolve } from "./resolve";
import { endGrainDefines, struckTreeDefines, type TreeField } from "./trees";

type Defines = T.ShaderMaterial["defines"];

// Severing uses the full surface. Standing creatures can also draw a
// reduced mesh with its own buffers and a different joint material.
export function creatureSurfaces(bones: readonly { readonly node: T.Object3D }[]) {
  const meshes: T.Mesh[] = [];
  for (const { node } of bones) {
    const surface = node.children[0] as T.Mesh;
    meshes.push(surface);
    for (const child of surface.children) {
      if (!(child instanceof T.LOD)) continue;
      for (const { object } of child.levels) {
        if (object instanceof T.Mesh &&
            (object.geometry !== surface.geometry || object.material !== surface.material))
          meshes.push(object);
      }
    }
  }
  return meshes;
}

// Three releases a linked program with its last material. Keep one small mesh
// per impact variant so the next wound or fallen tree can reuse it across runs.
export class ImpactPrograms {
  private readonly shaders = new Map<string,T.Mesh>();
  private readonly sample = cloud([]);
  private readonly battlefield = new T.Group();

  constructor(private readonly resolve: SplatResolve, private readonly scene: T.Scene,
    private readonly camera: T.Camera) {}

  private splat(group: T.Group, defines: Defines) {
    const key = JSON.stringify(defines);
    if (this.shaders.has(key)) return;
    const material = (this.sample.material as T.ShaderMaterial).clone();
    material.defines = {...defines};
    const mesh = new T.Mesh(this.sample.geometry,material);
    this.shaders.set(key,mesh);
    group.add(mesh);
  }

  prepareBattlefield(hero: Figure, trees: TreeField, ...effects: T.Mesh[]) {
    const group = this.battlefield;
    for (const {node} of hero.bones) {
      const base = (node.children[0] as T.Mesh).material as T.ShaderMaterial;
      const blade = node === hero.bladeHeel.parent;
      if (node.name === "head") {
        this.splat(group,{...base.defines,EYE_BLOOD:1});
        this.splat(group,{...base.defines,FIGHTER_BLOOD:1,EYE_BLOOD:1});
      }
      this.splat(group,{...base.defines,FIGHTER_BLOOD:1,...(blade ? {BLADE_BLOOD:1} : {})});
    }
    this.splat(group,{LIQUID_BLOOD:1});
    this.splat(group,{BLOODIED_TISSUE:1});
    this.splat(group,{EXPOSED_ORGAN:1});
    this.splat(group,{BLOODIED_BONE:1});
    const timber = trees.slots[0].model.material;
    const scarred: Defines = {...timber.defines,...struckTreeDefines};
    this.splat(group,scarred);
    // The stump loses its canopy bake when the crown separates.
    const {TREE_TRANSFER, ...stump} = scarred;
    this.splat(group,stump);
    this.splat(group,endGrainDefines);
    for (const mesh of effects) {
      const preview = mesh.clone(false);
      preview.visible = true;
      group.add(preview);
    }
    for (const mesh of trees.particleMeshes) group.add(mesh.clone(false));
    // Keep both programs warm even between waves with no remains on screen.
    const {bone,powder}=decayMaterials(0,new T.Vector2(0,1));
    group.add(new T.Mesh(this.sample.geometry,bone),new T.Mesh(this.sample.geometry,powder));
    group.add(new BloodFilm(1),new T.Mesh(this.sample.geometry,bloodMistMaterial()),
      new T.Mesh(this.sample.geometry,wetCutFace()));
    return this.resolve.prepare(group,this.scene,this.camera);
  }

  prepareCreatures(meshes: readonly T.Mesh[]) {
    const group = new T.Group();
    // Use the source materials so gaze, fur, articulated joints and any
    // future species-specific features get their exact wound programs.
    for (const mesh of meshes) {
      const base = mesh.material as T.ShaderMaterial;
      this.splat(group,base.defines);
      this.splat(group,{...base.defines,...injuryDefines});
    }
    return group.children.length ? this.resolve.prepare(group,this.scene,this.camera) : Promise.resolve();
  }
}
