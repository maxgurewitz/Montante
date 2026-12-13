import * as T from "three";
import { BloodFilm, bloodMistMaterial, wetCutFace } from "./blood";
import { injuryDefines } from "./enemyWounds";
import type { Figure } from "./figures";
import { cloud } from "./splats";
import type { SplatResolve } from "./resolve";
import { endGrainDefines, struckTreeDefines, type TreeField } from "./trees";

type Defines = T.ShaderMaterial["defines"];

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
    for (const base of [{BEAST_SURFACE:1},{BEAST_SURFACE:1,REBUILT_CREATURE:1},
      {BEAST_SURFACE:1,JACKAL_COAT:1},{BEAST_SURFACE:1,JACKAL_COAT:1,CHIMERA_GAZE:1},
      {BEAST_SURFACE:1,REBUILT_CREATURE:1,JACKAL_COAT:1}]) {
      this.splat(group,base);
      this.splat(group,{...base,...injuryDefines});
    }
    this.splat(group,{LIQUID_BLOOD:1});
    this.splat(group,{BLOODIED_TISSUE:1});
    this.splat(group,{EXPOSED_ORGAN:1});
    this.splat(group,{BLOODIED_BONE:1});
    const timber = trees.slots[0].model.material;
    this.splat(group,{...timber.defines,...struckTreeDefines});
    this.splat(group,endGrainDefines);
    for (const mesh of effects) {
      const preview = mesh.clone(false);
      preview.visible = true;
      group.add(preview);
    }
    for (const mesh of trees.particleMeshes) group.add(mesh.clone(false));
    group.add(new BloodFilm(1),new T.Mesh(this.sample.geometry,bloodMistMaterial()),
      new T.Mesh(this.sample.geometry,wetCutFace()));
    return this.resolve.prepare(group,this.scene,this.camera);
  }

  prepareBoss(bones: readonly {node:T.Group}[]) {
    const group = new T.Group();
    for (const {node} of bones) {
      const base = (node.children[0] as T.Mesh).material as T.ShaderMaterial;
      this.splat(group,base.defines);
      this.splat(group,{...base.defines,...injuryDefines});
    }
    return group.children.length ? this.resolve.prepare(group,this.scene,this.camera) : Promise.resolve();
  }
}
