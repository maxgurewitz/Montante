import * as T from "three";
import type { BossRewards } from "./bossRewards";

// The partner's lift comes up through solid ground as an apparition. It can
// be watched but never clicked, and it neither lights nor opens the terrain.
export function haunt(stage: BossRewards, tint: T.Color) {
  const seen = new Set<T.Material>();
  const color = `vec3(${[tint.r, tint.g, tint.b].map(n => n.toFixed(3)).join(",")})`;
  stage.root.traverse(part => {
    if (part instanceof T.Light) part.visible = false;
    if (!(part instanceof T.Mesh)) return;
    part.renderOrder += 3;
    for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
      if (seen.has(material)) continue;
      seen.add(material);
      material.transparent = true;
      const base = material.onBeforeCompile, key = material.customProgramCacheKey();
      material.customProgramCacheKey = () => key + "|ghost";
      material.onBeforeCompile = (shader: T.WebGLProgramParametersWithUniforms, renderer: T.WebGLRenderer) => {
        base.call(material, shader, renderer);
        const fade = `{
          float glow=dot(gl_FragColor.rgb,vec3(.3,.5,.2));
          gl_FragColor.rgb=mix(gl_FragColor.rgb,${color}*(.10+1.5*glow),.72);
          gl_FragColor.a*=.40;
        }
        #include <tonemapping_fragment>`;
        shader.fragmentShader = shader.fragmentShader.includes("#include <tonemapping_fragment>")
          ? shader.fragmentShader.replace("#include <tonemapping_fragment>", fade)
          : shader.fragmentShader.replace(/}\s*$/, fade.replace("#include <tonemapping_fragment>", "") + "}");
      };
      material.needsUpdate = true;
    }
  });
}
