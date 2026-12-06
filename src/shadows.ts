import { dayNight } from "./dayNight";
import type { TreeSlot } from "./trees";
import * as THREE from "three";
import type { DeathFX, Figure } from "./figures";
import { splatVertexShader } from "./splats";

type Caster = {root: THREE.Group; bones: {node: THREE.Object3D}[]};
function casterMesh(node:THREE.Object3D):THREE.Mesh{
  return node instanceof THREE.Mesh ? node : node.children[0] as THREE.Mesh;
}

export class FigureShadows {
  private readonly mask = new THREE.WebGLRenderTarget(1024, 1024, {
    depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  private readonly casters = new THREE.Scene();
  private readonly identityView = new THREE.Camera();
  private readonly uniforms = {
    shadowOrigin: { value: new THREE.Vector2() },
    shadowSpan: { value: 64 },
    shadowSlope: { value: dayNight.shadowSlope },
  };
  private readonly rigid = this.material();
  private readonly materials = new WeakMap<THREE.ShaderMaterial, THREE.ShaderMaterial>();
  private readonly actors = new Map<Caster, THREE.Mesh[]>();

  private material(source?: THREE.ShaderMaterial) {
    const defines: Record<string,number> = { PLANAR_SHADOW:1 };
    for (const name of ["SWORD_BLADE","REBUILT_CREATURE","FLOWING_HAIR","CAPE_CLOTH","KEEPER_CLOTH","CHIMERA_SPINE","LION_SKIN","CHIMERA_SERPENT","CHIMERA_RAM_NECK","LION_MANE","LION_LIMB","LION_PAW","KEEPER_SLEEVE","KEEPER_HAND","CUT_SECTION"])
      if (source?.defines[name]) defines[name]=1;
    return new THREE.ShaderMaterial({
      defines,
      uniforms: { ...source?.uniforms, ...this.uniforms },
      vertexShader: splatVertexShader,
      fragmentShader: 'varying vec2 disc;void main(){if(dot(disc,disc)>1.)discard;gl_FragColor=vec4(1.);}',
      depthTest: false, depthWrite: false,
    });
  }

  private readonly treeMasks:{slot:TreeSlot;top:boolean;proxy:THREE.Mesh}[]=[];
  constructor(scene: THREE.Scene, trees:readonly TreeSlot[]=[]) {
    for(const slot of trees){
      const timber=this.material();
      timber.defines.TREE_FLEX=1;timber.uniforms.treeFlex=slot.canopy.flex;
      for(const top of [false,true]){
        const proxy=new THREE.Mesh(slot.shadow,timber);
        proxy.frustumCulled=false;proxy.matrixAutoUpdate=false;
        this.casters.add(proxy);this.treeMasks.push({slot,top,proxy});
      }
    }
    this.casters.background = new THREE.Color(0);
    for (const name of ["ground", "dead grass"]) {
      const mesh = scene.getObjectByName(name) as THREE.Mesh;
      const material = mesh.material as THREE.MeshBasicMaterial;
      const prepareSurface = material.onBeforeCompile.bind(material);
      const surfaceKey = material.customProgramCacheKey();
      material.customProgramCacheKey = () => surfaceKey + "|figure-shadow";
      material.onBeforeCompile = (shader, renderer) => {
        prepareSurface(shader, renderer);
        Object.assign(shader.uniforms, this.uniforms, { daylight:dayNight.uniform, figureMask: { value: this.mask.texture } });
        shader.vertexShader = 'varying vec3 shadowWorld;\n' + shader.vertexShader.replace(
          '#include <project_vertex>', `#include <project_vertex>
          vec4 receiver = vec4(transformed,1.);
          #ifdef USE_INSTANCING
            receiver = instanceMatrix * receiver;
          #endif
          shadowWorld = (modelMatrix * receiver).xyz;`);
        shader.fragmentShader = `varying vec3 shadowWorld;
          uniform vec2 shadowOrigin,shadowSlope; uniform float shadowSpan;
          uniform sampler2D figureMask;\n` + shader.fragmentShader.replace(
          '#include <opaque_fragment>', `
          vec2 uvShadow = (shadowWorld.xz + shadowWorld.y*shadowSlope - shadowOrigin)/shadowSpan + .5;
          float spread=(.55+3.15*daylight.diffusion)/1024.;
          float coverage=0.;
          for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
            float w=(x==0 ? .5 : .25)*(y==0 ? .5 : .25);
            coverage+=w*texture2D(figureMask,uvShadow+vec2(float(x),float(y))*spread).r;
          }
          vec2 edge = min(uvShadow,1.-uvShadow);
          coverage *= smoothstep(0.,.025,min(edge.x,edge.y));
          outgoingLight *= 1.-coverage*daylight.shadowStrength*vec3(1.,.97,.90);
          #include <opaque_fragment>`);
      };
    }
  }

  private readonly shadowPrograms = new Map<string, THREE.ShaderMaterial>();
  prepareBoss(renderer: THREE.WebGLRenderer, boss: Caster) {
    const group = new THREE.Group(), geometry = new THREE.BufferGeometry();
    for (const {node} of boss.bones) {
      const source = casterMesh(node).material as THREE.ShaderMaterial;
      for (const cut of [false,true]) {
        const material = this.material(source);
        if (cut) material.defines.CUT_SECTION=1;
        const key=JSON.stringify(material.defines);
        if (this.shadowPrograms.has(key)) continue;
        material.uniforms=this.uniforms;
        this.shadowPrograms.set(key,material);
        group.add(new THREE.Mesh(geometry,material));
      }
    }
    if (!group.children.length) return Promise.resolve();
    const previous=renderer.getRenderTarget();
    renderer.setRenderTarget(this.mask);
    try { return renderer.compileAsync(group,this.identityView,this.casters); }
    finally { renderer.setRenderTarget(previous); }
  }

  private add(fig: Caster) {
    const proxies = fig.bones.map(({node}) => {
      const source = casterMesh(node);
      const lod = source.children.find(c => c instanceof THREE.LOD) as THREE.LOD | undefined;
      const coarse = lod?.levels.at(-1)?.object as THREE.Mesh | undefined;
      const shader = source.material as THREE.ShaderMaterial;
      let material = this.rigid;
      if (shader.defines.SWORD_BLADE || shader.defines.KEEPER_SLEEVE || shader.defines.KEEPER_HAND || shader.defines.LION_LIMB || shader.defines.CUT_SECTION || shader.defines.CHIMERA_SPINE || shader.defines.CHIMERA_SERPENT || shader.defines.FLOWING_HAIR || shader.defines.CAPE_CLOTH || shader.defines.KEEPER_CLOTH || shader.defines.REBUILT_CREATURE) {
        const cached = this.materials.get(shader);
        if (cached) material = cached;
        else {
          material = this.material(shader);
          this.materials.set(shader, material);
          shader.addEventListener("dispose", () => material.dispose());
        }
      }
      const mesh = new THREE.Mesh(coarse?.geometry ?? source.geometry, material);
      mesh.onBeforeRender = source.onBeforeRender;
      mesh.matrixAutoUpdate = false;
      mesh.frustumCulled = false;
      this.casters.add(mesh);
      return mesh;
    });
    this.actors.set(fig, proxies);
    return proxies;
  }

  update(renderer: THREE.WebGLRenderer, hero: Figure, enemies: ReadonlyArray<{ fig: Figure }>, boss?: Caster, remains: readonly DeathFX[] = [], keeper?: Caster) {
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
      proxy.visible=Math.abs(slot.mesh.position.x-origin.x)<49 && Math.abs(slot.mesh.position.z-origin.y)<49;
    }
    const active = new Set<Caster>([hero, ...enemies.map(e => e.fig)]);
    if(hero.pointCaster?.bones[0].node.visible)active.add(hero.pointCaster);
    if(boss) active.add(boss);
    if(keeper?.root.visible) active.add(keeper);
    for(const corpse of remains) if(corpse.caster) active.add(corpse.caster);
    for (const [fig, meshes] of this.actors) {
      if (!active.has(fig)) {
        this.casters.remove(...meshes);
        this.actors.delete(fig);
      }
    }
    for (const fig of active) {
      let proxies = this.actors.get(fig);
      if (proxies && proxies.length !== fig.bones.length) {
        this.casters.remove(...proxies);
        proxies = undefined;
      }
      proxies ??= this.add(fig);
      fig.root.updateWorldMatrix(true, true);
      for (let i = 0; i < proxies.length; i++) {
        const node = fig.bones[i].node;
        const proxy = proxies[i];
        proxy.visible = fig.root.visible && node.visible;
        const mesh=casterMesh(node);
        if (fig === boss && node.parent === boss?.root.parent) mesh.updateWorldMatrix(true,false);
        proxy.matrix.copy(mesh.matrixWorld);
        proxy.matrixWorldNeedsUpdate = true;
      }
    }
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.mask);
    renderer.render(this.casters, this.identityView);
    renderer.setRenderTarget(previous);
  }
}
