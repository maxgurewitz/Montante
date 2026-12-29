import * as T from "three";
import { BloodTrail, wetCutFace } from "./blood";
import { enableInjury } from "./enemyWounds";
import { decaySample } from "./corpseDecay";
import type { Figure } from "./figures";
import { cloud } from "./splats";
import type { SplatResolve } from "./resolve";
import { endGrainDefines, struckTreeDefines, type TreeField } from "./trees";

type Defines = T.ShaderMaterial["defines"];
type Uniforms = T.ShaderMaterial["uniforms"];

// Severing uses the full surface. Standing creatures can also draw a
// reduced mesh with its own buffers and a different joint material.
export function creatureSurfaces(bones: readonly { node: T.Group }[]) {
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
  // One speck stands in for the bones, organs and drops that a blow lays bare.
  private readonly sample = cloud([{ p: [0, 0, 0], s: [.01, .01, .01], c: 0 }]);
  private readonly kept: T.Object3D[] = [];
  // What has been linked, but never drawn.
  private readonly unseen: T.Object3D[] = [];

  constructor(private readonly resolve: SplatResolve, private readonly scene: T.Scene,
    private readonly camera: T.PerspectiveCamera) {}

  // A variant is built on the surface that it will cover, because a draw only
  // counts with the same attributes and textures.
  private splat(group: T.Group, surface: T.Mesh, dress: (material: T.ShaderMaterial) => void) {
    const source = surface.material as T.ShaderMaterial, material = source.clone();
    material.uniforms = {...source.uniforms};
    dress(material);
    const key = JSON.stringify(material.defines);
    if (this.shaders.has(key)) { material.dispose(); return; }
    const mesh = new T.Mesh(surface.geometry,material);
    this.shaders.set(key,mesh);
    this.unseen.push(mesh);
    group.add(mesh);
  }

  prepareBattlefield(hero: Figure, trees: TreeField, ...effects: T.Mesh[]) {
    const group = new T.Group();
    const marks: Uniforms = {bloodMarks:{value:Array.from({length:8},()=>new T.Vector4())}, bladeBloodOpacity:{value:1}, eyeBleedTime:{value:0}};
    const stain = (surface: T.Mesh, defines: Defines) => this.splat(group,surface,material => {
      Object.assign(material.defines,defines);
      Object.assign(material.uniforms,marks);
    });
    for (const {node} of hero.bones) {
      const surface = node.children[0] as T.Mesh, blade = node === hero.bladeHeel.parent;
      if (node.name === "head") {
        stain(surface,{EYE_BLOOD:1});
        stain(surface,{FIGHTER_BLOOD:1,EYE_BLOOD:1});
      }
      stain(surface,{FIGHTER_BLOOD:1,...(blade ? {BLADE_BLOOD:1} : {})});
    }
    const bare = (defines: Defines) => this.splat(group,this.sample,material => { material.defines = {...defines}; });
    bare({BLOODIED_TISSUE:1});
    bare({EXPOSED_ORGAN:1});
    bare({BLOODIED_BONE:1});
    const {geometry, material: timber} = trees.slots[0].model, trunk = new T.Mesh(geometry,timber);
    this.splat(group,trunk,material => { Object.assign(material.defines,struckTreeDefines); });
    // The stump loses its canopy bake when the crown separates.
    this.splat(group,trunk,material => {
      Object.assign(material.defines,struckTreeDefines);
      delete material.defines.TREE_TRANSFER;
    });
    this.splat(group,new T.Mesh(this.sample.geometry,timber),material => { material.defines = {...endGrainDefines}; });
    // Keep these warm even between waves with no remains on screen.
    const face = new T.BufferGeometry();
    for (const name of ["position","color"]) face.setAttribute(name,new T.Float32BufferAttribute(new Float32Array(9),3));
    const kept = [...decaySample(),new T.Mesh(face,wetCutFace()),new BloodTrail()];
    this.unseen.push(...kept,...effects);
    group.add(...kept,...effects);
    const linked = this.resolve.prepare(group,this.scene,this.camera);
    // These have a place of their own to go to.
    group.remove(...effects);
    this.kept.push(...kept);
    return linked;
  }

  prepareCreatures(meshes: readonly T.Mesh[]) {
    const group = new T.Group();
    // Use the source materials so gaze, fur, articulated joints and any
    // future species-specific features get their exact wound programs.
    for (const mesh of meshes) {
      this.splat(group,mesh,() => {});
      this.splat(group,mesh,enableInjury);
    }
    return group.children.length ? this.resolve.prepare(group,this.scene,this.camera) : Promise.resolve();
  }

  // Draw each variant once now that all of them are linked, a few at a time.
  *rehearse(...cast: readonly T.Object3D[]) {
    const all = [...this.unseen.splice(0),...cast], few = 24;
    for (let i = 0; i < all.length; i += few) {
      this.resolve.rehearseCast(all.slice(i,i+few),this.scene,this.camera);
      yield Math.min(1,(i+few)/all.length);
    }
  }
}
