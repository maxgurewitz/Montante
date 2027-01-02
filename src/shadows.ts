import { winter, yearUniforms } from "./season";
import { dayNight } from "./dayNight";
import { cloudUniforms, shadowProjection } from "./cloudLight";
import type { TreeSlot } from "./trees";
import * as THREE from "three";
import type { DeathFX, Figure } from "./figures";
import type { Pace } from "./pace";
import { reveal } from "./rehearsal";
import { splatVertexShader } from "./splats";
import { castAlpha, finer, finerLook, tellFiner, trying } from "./finer";
import { FinerShadows } from "./finerShadows";

type Caster = {root: THREE.Object3D; bones: readonly {node: THREE.Object3D}[]};
function casterMesh(node:THREE.Object3D):THREE.Mesh{
  return node instanceof THREE.Mesh ? node : node.children[0] as THREE.Mesh;
}

export class FigureShadows {
  private readonly mask = new THREE.WebGLRenderTarget(1024, 1024, {
    depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  private readonly casters = new THREE.Scene();
  // For what throws a shadow without being a figure. It brings its own materials.
  readonly others = new THREE.Group();
  private readonly identityView = new THREE.Camera();
  private readonly uniforms = {
    shadowOrigin: { value: new THREE.Vector2() },
    shadowSpan: { value: 64 },
    shadowSlope: shadowProjection,
  };

  get receiverUniforms() {
    return { ...this.uniforms, ...cloudUniforms, daylight:dayNight.uniform, figureMask: { value: this.mask.texture } };
  }
  // The soil only asks whether it lies in a shadow. Bodies also ask how high it
  // starts, and 256 heights are too few for that.
  refine(renderer: THREE.WebGLRenderer) {
    const { texture } = this.mask, { extensions } = renderer;
    if (texture.type !== THREE.HalfFloatType && (extensions.has("EXT_color_buffer_float") || extensions.has("EXT_color_buffer_half_float"))) {
      this.mask.dispose();
      texture.type = THREE.HalfFloatType;
      texture.format = THREE.RGFormat;
    }
    const { shadowOrigin, shadowSpan } = this.uniforms;
    return { mask: texture, origin: shadowOrigin.value, span: shadowSpan.value };
  }
  private readonly rigid = this.material();
  private readonly materials = new WeakMap<THREE.ShaderMaterial, THREE.ShaderMaterial>();
  private readonly actors = new Map<Caster, THREE.Mesh[]>();

  private material(source?: THREE.ShaderMaterial) {
    const defines: Record<string,number> = { PLANAR_SHADOW:1 };
    for (const name of ["SWORD_BLADE","VULTURE_PLUMAGE","PARENT_HINGE","FOREARM_SKIN","PANED_SLEEVE","HOUND_SKIN","REBUILT_CREATURE","FLOWING_HAIR","CAPE_CLOTH","CHARTED_CLOTH","KEEPER_CLOTH","CHIMERA_SPINE","LION_SKIN","CHIMERA_SERPENT","CHIMERA_RAM_NECK","LION_MANE","LION_LIMB","LION_PAW","LIVING_FAT","BENDING_BACK","KEEPER_SLEEVE","KEEPER_HAND","CUT_SECTION"])
      if (source?.defines[name]) defines[name]=source.defines[name];
    return new THREE.ShaderMaterial({
      defines,
      uniforms: { ...source?.uniforms, ...this.uniforms },
      vertexShader: splatVertexShader,
      // Green stores the tallest caster on the light ray for the sun shaft pass.
      fragmentShader: `varying vec2 disc;void main(){if(dot(disc,disc)>1.)discard;
        gl_FragColor=vec4(1.,gl_FragCoord.z,0.,${castAlpha});}`,
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      depthTest: false, depthWrite: false,
    });
  }

  private readonly treeMasks:{slot:TreeSlot;top:boolean;proxy:THREE.Mesh}[]=[];
  // How far away a tree may be and still cast one.
  reach = 49;
  constructor(scene: THREE.Scene, trees:readonly TreeSlot[]=[]) {
    for(const slot of trees)this.plant(slot);
    this.casters.add(this.others);
    this.casters.background = new THREE.Color(0);
    const mesh = scene.getObjectByName("ground") as THREE.Mesh;
    const material = mesh.material as THREE.MeshBasicMaterial;
    const prepareSurface = material.onBeforeCompile.bind(material);
    const surfaceKey = material.customProgramCacheKey();
    material.customProgramCacheKey = () => surfaceKey + "|figure-shadow";
    material.onBeforeCompile = (shader, renderer) => {
      prepareSurface(shader, renderer);
      Object.assign(shader.uniforms, this.receiverUniforms);
      shader.vertexShader = 'varying vec3 shadowWorld;\n' + shader.vertexShader.replace(
        '#include <project_vertex>', `#include <project_vertex>
        vec4 receiver = vec4(transformed,1.);
        #ifdef USE_INSTANCING
          receiver = instanceMatrix * receiver;
        #endif
        shadowWorld = (modelMatrix * receiver).xyz;`);
      shader.fragmentShader = "#define FIGURE_MASK\n" + shader.fragmentShader;
    };
  }

  // One more tree that casts a shadow.
  plant(slot:TreeSlot) {
    const timber=this.material();
    timber.defines.TREE_FLEX=1;timber.uniforms.snowCover=winter.cover;timber.uniforms.seasonTurn=winter.turn;Object.assign(timber.uniforms,yearUniforms);timber.uniforms.treeFlex=slot.canopy.flex;
    for(const top of [false,true]){
      const proxy=new THREE.Mesh(slot.shadow,timber);
      proxy.frustumCulled=false;proxy.matrixAutoUpdate=false;
      this.casters.add(proxy);this.treeMasks.push({slot,top,proxy});
    }
  }

  private readonly shadowPrograms = new Map<string, THREE.ShaderMaterial>();
  private readonly unseen: THREE.Mesh[] = [];
  // `severed` is false for those whom no blade can cut.
  prepareCreatures(renderer: THREE.WebGLRenderer, meshes: readonly THREE.Mesh[], severed = true) {
    const group = new THREE.Group();
    for (const mesh of meshes) {
      const source = mesh.material as THREE.ShaderMaterial;
      for (const cut of severed ? [false,true] : [false]) {
        const material = this.material(source);
        if (cut) material.defines.CUT_SECTION=1;
        const key=JSON.stringify(material.defines);
        if (this.shadowPrograms.has(key)) continue;
        this.shadowPrograms.set(key,material);
        const proxy=new THREE.Mesh(mesh.userData.shadow ?? mesh.geometry.userData.shadow ?? mesh.geometry,material);
        this.unseen.push(proxy);
        group.add(proxy);
      }
    }
    if (!group.children.length) return Promise.resolve();
    const previous=renderer.getRenderTarget();
    renderer.setRenderTarget(this.mask);
    try { return renderer.compileAsync(group,this.identityView,this.casters); }
    finally { renderer.setRenderTarget(previous); }
  }

  // Cast each of them once, now that their programs are linked.
  async rehearse(renderer: THREE.WebGLRenderer, pace: Pace, progress: (done: number) => void) {
    for await (const few of pace.share(this.unseen,progress)) {
      const staging=new THREE.Scene().add(...few), previous=renderer.getRenderTarget(), hide=reveal(staging);
      renderer.setRenderTarget(this.mask);
      try { renderer.render(staging,this.identityView); }
      finally { hide(); staging.clear(); renderer.setRenderTarget(previous); }
    }
    // The programs stay, but not whatever belonged to the models.
    for (const {material} of this.unseen) (material as THREE.ShaderMaterial).uniforms=this.uniforms;
    this.unseen.length=0;
  }
  // Small things may stand nowhere near yet.
  rehearseOthers(renderer: THREE.WebGLRenderer) {
    const hide=reveal(this.others), previous=renderer.getRenderTarget();
    renderer.setRenderTarget(this.mask);
    try { renderer.render(this.others,this.identityView); }
    finally { hide(); renderer.setRenderTarget(previous); }
  }

  private add(fig: Caster) {
    const proxies = fig.bones.map(({node}) => {
      const source = casterMesh(node);
      const thin = (source.userData.shadow ?? source.geometry.userData.shadow) as THREE.BufferGeometry | undefined;
      const lod = source.children.find(c => c instanceof THREE.LOD) as THREE.LOD | undefined;
      const coarse = lod?.levels.at(-1)?.object as THREE.Mesh | undefined;
      const shader = source.material as THREE.ShaderMaterial;
      let material = this.rigid;
      if (shader.defines.SWORD_BLADE || shader.defines.HOUND_SKIN || shader.defines.VULTURE_PLUMAGE || shader.defines.PARENT_HINGE || shader.defines.FOREARM_SKIN || shader.defines.PANED_SLEEVE || shader.defines.KEEPER_SLEEVE || shader.defines.KEEPER_HAND || shader.defines.LION_LIMB || shader.defines.CUT_SECTION || shader.defines.CHIMERA_SPINE || shader.defines.CHIMERA_SERPENT || shader.defines.FLOWING_HAIR || shader.defines.CAPE_CLOTH || shader.defines.KEEPER_CLOTH || shader.defines.REBUILT_CREATURE) {
        const cached = this.materials.get(shader);
        if (cached) material = cached;
        else {
          material = this.material(shader);
          this.materials.set(shader, material);
          shader.addEventListener("dispose", () => material.dispose());
        }
      }
      const mesh = new THREE.Mesh(thin ?? coarse?.geometry ?? source.geometry, material);
      mesh.userData.caster = source;
      mesh.onBeforeRender = source.onBeforeRender;
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      this.casters.add(mesh);
      return mesh;
    });
    this.actors.set(fig, proxies);
    return proxies;
  }

  update(renderer: THREE.WebGLRenderer, hero: Figure, enemies: ReadonlyArray<{ fig: Figure }>, boss?: Caster, remains: readonly DeathFX[] = [], keeper?: Caster, hounds: readonly Caster[] = []) {
    const origin = this.uniforms.shadowOrigin.value;
    const cell = this.uniforms.shadowSpan.value / this.mask.width;
    origin.set(Math.round(hero.root.position.x/cell)*cell, Math.round(hero.root.position.z/cell)*cell);
    for(const {slot,top,proxy} of this.treeMasks){
      const piece=top ? slot.top : slot;
      if(!piece){proxy.visible=false;continue;}
      piece.mesh.updateWorldMatrix(true,false);
      proxy.geometry=piece.shadow;
      proxy.matrix.copy(piece.mesh.matrixWorld);
      proxy.matrixWorldNeedsUpdate=true;
      proxy.visible=Math.abs(slot.mesh.position.x-origin.x)<this.reach && Math.abs(slot.mesh.position.z-origin.y)<this.reach;
    }
    const active = new Set<Caster>([hero, ...enemies.map(e => e.fig)]);
    if(hero.pointCaster?.bones[0].node.visible)active.add(hero.pointCaster);
    if(boss) active.add(boss);
    if(keeper?.root.visible) active.add(keeper);
    for(const hound of hounds) active.add(hound);
    for(const corpse of remains) if(corpse.caster) active.add(corpse.caster);
    for (const [fig, meshes] of this.actors) {
      if (!active.has(fig)) {
        this.casters.remove(...meshes);
        this.actors.delete(fig);
      }
    }
    for (const fig of active) {
      let proxies = this.actors.get(fig);
      // Dressed otherwise, or in more or fewer parts, since they were made.
      if (proxies && (proxies.length !== fig.bones.length || proxies.some((proxy, i) => proxy.userData.caster !== casterMesh(fig.bones[i].node)))) {
        this.casters.remove(...proxies);
        proxies = undefined;
      }
      proxies ??= this.add(fig);
      fig.root.updateWorldMatrix(true, true);
      for (let i = 0; i < proxies.length; i++) {
        const node = fig.bones[i].node;
        const proxy = proxies[i];
        proxy.visible = fig.root.visible && node.visible && !node.userData.castsNoShadow;
        const mesh=casterMesh(node);
        if (fig === boss && node.parent === boss?.root.parent) mesh.updateWorldMatrix(true,false);
        proxy.matrix.copy(mesh.matrixWorld);
        proxy.matrixWorldNeedsUpdate = true;
      }
    }
    if (trying && finer.shadows) {
      this.finer ??= new FinerShadows(this.mask, this.casters, this.uniforms);
      this.finer.draw(renderer, this.treeMasks);
      return;
    }
    if (trying && finerLook.nearAt.w) { finerLook.nearAt.w = 0; tellFiner({}); }
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.mask);
    renderer.render(this.casters, this.identityView);
    renderer.setRenderTarget(previous);
  }
  private finer?: FinerShadows;
  // The shape of everybody, part by part, as it stands now.
  *shapes() { for (const meshes of this.actors.values()) for (const mesh of meshes) if (mesh.visible) yield mesh; }
}
