import * as T from "three";
import type { BossRewards } from "./bossRewards";

const pale = new T.Color(.98, .86, .62);
type Uniforms = Record<string, T.IUniform>;

// Washes a material toward pale light and thins it, whatever its shader is.
function thin(material: T.Material, base: T.Material, name: string, wash: string, opacity: string, uniforms: Uniforms = {}) {
  const prepare = base.onBeforeCompile, key = base.customProgramCacheKey();
  material.transparent = true;
  material.customProgramCacheKey = () => key + "|" + name;
  material.onBeforeCompile = (shader: T.WebGLProgramParametersWithUniforms, renderer: T.WebGLRenderer) => {
    prepare.call(base, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    const last = "#include <tonemapping_fragment>", color = `vec3(${pale.toArray().map(n => n.toFixed(3)).join(",")})`;
    const fade = `{
      float glow=dot(gl_FragColor.rgb,vec3(.3,.5,.2));
      gl_FragColor.rgb=mix(gl_FragColor.rgb,${color}*(.10+1.5*glow),${wash});
      gl_FragColor.a*=${opacity};
    }
    `;
    const source = Object.keys(uniforms).map(u => `uniform float ${u};\n`).join("") + shader.fragmentShader;
    shader.fragmentShader = source.includes(last) ? source.replace(last, fade + last) : source.replace(/}\s*$/, fade + "}");
  };
  material.needsUpdate = true;
}
const materials = (mesh: T.Mesh | T.Sprite | T.Points) => Array.isArray(mesh.material) ? mesh.material : [mesh.material];

// The partner's lift comes up through solid ground as an apparition. It can
// be watched but never clicked, and it neither lights nor opens the terrain.
// The cloth and what lies on it are nearly solid. Otherwise the partner would
// seem to bend down for nothing.
export function haunt(stage: BossRewards) {
  const seen = new Set<T.Material>();
  const wash = (root: T.Object3D, name: string, pale: string, opacity: string) => root.traverse(part => {
    if (!(part instanceof T.Mesh)) return;
    for (const material of materials(part)) {
      if (seen.has(material)) continue;
      seen.add(material);
      thin(material, material, name, pale, opacity);
    }
  });
  for (const part of stage.offering) wash(part, "ghost offering", ".22", ".86");
  wash(stage.root, "ghost", ".72", ".40");
  stage.root.traverse(part => { if (part instanceof T.Mesh) part.renderOrder += 3; });
}

// A fighter whose player has lost the connection thins to an apparition where
// they stand. After too long they fade out altogether.
export type Attendance = "here" | "away" | "gone";
type Drawn = T.Mesh | T.Sprite | T.Points;
export class Absence {
  private readonly presence = { value: 1 };
  private readonly solid = new Map<Drawn, T.Material>();
  private readonly screens: T.Object3D[] = [];
  constructor(private readonly parts: () => T.Object3D[]) {}
  // Returns whether the fighter can be seen at all.
  update(dt: number, state: Attendance) {
    const goal = state === "here" ? 1 : state === "away" ? .42 : 0, { value } = this.presence;
    if (goal === 1 && !this.solid.size) return true;
    if (goal < 1 && !this.solid.size) this.dim();
    this.presence.value = value < goal ? Math.min(goal, value + dt * 1.6) : Math.max(goal, value - dt * .9);
    if (this.presence.value === 1) this.clear();
    return this.presence.value > 0;
  }
  private faint(own: T.Material) {
    const faint = own.clone();
    // Keep moving with everything that drives the original.
    if (own instanceof T.ShaderMaterial) (faint as T.ShaderMaterial).uniforms = { ...own.uniforms, presence: this.presence };
    thin(faint, own, "absent", "(1.-presence)", "presence", { presence: this.presence });
    return faint;
  }
  private dim() {
    const thinned = new Map<T.Material, { faint: T.Material; screen?: T.Material }>(), drawn: Drawn[] = [];
    for (const root of this.parts()) root.traverse(part => {
      if ((part instanceof T.Mesh || part instanceof T.Sprite || part instanceof T.Points) && !Array.isArray(part.material)) drawn.push(part);
    });
    for (const part of drawn) {
      const own = part.material as T.Material;
      let made = thinned.get(own);
      if (!made) {
        made = { faint: this.faint(own) };
        if (own.depthWrite && part instanceof T.Mesh) { made.screen = this.faint(own); made.screen.colorWrite = false; }
        thinned.set(own, made);
      }
      this.solid.set(part, own);
      part.material = made.faint;
      if (!made.screen) continue;
      // Cloth, limbs and steel overlap. Lay down their depth first, so the
      // ground shows through only the surface in front.
      const screen = part.clone(false);
      screen.material = made.screen;
      screen.matrixAutoUpdate = false;
      screen.matrix.identity();
      screen.castShadow = false;
      screen.renderOrder = part.renderOrder - 1;
      screen.onBeforeRender = part.onBeforeRender;
      part.add(screen);
      this.screens.push(screen);
    }
  }
  // Put the fighter's own surfaces back before anything changes their kit.
  clear() {
    const worn = new Set<T.Material>();
    for (const screen of this.screens.splice(0)) { worn.add((screen as T.Mesh).material as T.Material); screen.removeFromParent(); }
    for (const [part, own] of this.solid) { worn.add(part.material as T.Material); part.material = own; }
    for (const material of worn) if (material.customProgramCacheKey().endsWith("|absent")) material.dispose();
    this.solid.clear();
    this.presence.value = 1;
  }
}
