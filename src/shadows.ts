import * as THREE from "three";
import type { Figure } from "./figures";
import { splatVertexShader } from "./splats";

type Caster = {root: THREE.Group; bones: {node: THREE.Group}[]};

export class FigureShadows {
  private readonly mask = new THREE.WebGLRenderTarget(1024, 1024, {
    depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  private readonly casters = new THREE.Scene();
  private readonly identityView = new THREE.Camera();
  private readonly uniforms = {
    shadowOrigin: { value: new THREE.Vector2() },
    shadowSpan: { value: 64 },
    shadowSlope: { value: new THREE.Vector2(-0.30 / 0.45, 1 / 0.45) },
  };
  private readonly rigid = this.material();
  private readonly materials = new WeakMap<THREE.ShaderMaterial, THREE.ShaderMaterial>();
  private readonly actors = new Map<Caster, THREE.Mesh[]>();

  private material(source?: THREE.ShaderMaterial) {
    return new THREE.ShaderMaterial({
      defines: { PLANAR_SHADOW: 1, ...source?.defines },
      uniforms: { ...source?.uniforms, ...this.uniforms },
      vertexShader: splatVertexShader,
      fragmentShader: 'varying vec2 disc;void main(){if(dot(disc,disc)>1.)discard;gl_FragColor=vec4(1.);}',
      depthTest: false, depthWrite: false,
    });
  }

  constructor(scene: THREE.Scene) {
    this.casters.background = new THREE.Color(0);
    for (const name of ["ground", "dead grass"]) {
      const mesh = scene.getObjectByName(name) as THREE.Mesh;
      const material = mesh.material as THREE.MeshBasicMaterial;
      material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, this.uniforms, { figureMask: { value: this.mask.texture } });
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
          vec2 texel = vec2(1./1024.);
          float coverage = .4 * texture2D(figureMask, uvShadow).r;
          for(int i=0;i<4;i++){
            vec2 delta = vec2((i==0||i==1)?1.:-1.,(i==1||i==2)?1.:-1.)*texel*.8;
            coverage += .15*texture2D(figureMask,uvShadow+delta).r;
          }
          vec2 edge = min(uvShadow,1.-uvShadow);
          coverage *= smoothstep(0.,.025,min(edge.x,edge.y));
          outgoingLight *= mix(vec3(1.),vec3(.34,.38,.46),coverage);
          #include <opaque_fragment>`);
      };
    }
  }

  private add(fig: Caster) {
    const proxies = fig.bones.map(({node}) => {
      const source = node.children[0] as THREE.Mesh;
      const lod = source.children.find(c => c instanceof THREE.LOD) as THREE.LOD | undefined;
      const coarse = lod?.levels.at(-1)?.object as THREE.Mesh | undefined;
      const shader = source.material as THREE.ShaderMaterial;
      let material = this.rigid;
      if (shader.defines.FLOWING_HAIR || shader.defines.CAPE_CLOTH || shader.defines.REBUILT_CREATURE) {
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

  update(renderer: THREE.WebGLRenderer, hero: Figure, enemies: ReadonlyArray<{ fig: Figure }>, boss?: Caster) {
    const origin = this.uniforms.shadowOrigin.value;
    const cell = this.uniforms.shadowSpan.value / this.mask.width;
    origin.set(Math.round(hero.root.position.x/cell)*cell, Math.round(hero.root.position.z/cell)*cell);
    const active = new Set<Caster>([hero, ...enemies.map(e => e.fig)]);
    if(boss) active.add(boss);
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
        if (fig === boss && node.parent === boss?.root.parent)
          node.children[0].updateWorldMatrix(true,false);
        proxy.matrix.copy(node.children[0].matrixWorld);
        proxy.matrixWorldNeedsUpdate = true;
      }
    }
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.mask);
    renderer.render(this.casters, this.identityView);
    renderer.setRenderTarget(previous);
  }
}
