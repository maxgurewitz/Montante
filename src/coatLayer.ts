import { Mesh, ShaderMaterial } from "three";

// Long hair drawn on its own, over skin that is already there. In one pass a
// thin, half-clear hair would hide the skin of the next limb behind it, and the
// ground would show through the animal. Here the skin comes first, solid, and
// then the hair blends over it and hides nothing.
//
// Both draw the same splats with the same program. `coatPass` says which of
// them to leave out: 1 is the skin, 2 the hair, and 0 leaves out none.
export function addCoatLayer(skin: Mesh): Mesh {
  const source = skin.material as ShaderMaterial, material = new ShaderMaterial({
    vertexShader: source.vertexShader, fragmentShader: source.fragmentShader, fog: source.fog, transparent: true, depthWrite: false,
  });
  const hair = new Mesh(skin.geometry, material);
  hair.name = "coat";
  hair.frustumCulled = skin.frustumCulled;
  hair.renderOrder = 1;
  matchCoat(skin, hair);
  skin.add(hair);
  return hair;
}
// The hair takes whatever happened to the skin, such as its wounds.
export function matchCoat(skin: Mesh, hair: Mesh) {
  const source = skin.material as ShaderMaterial, material = hair.material as ShaderMaterial;
  source.uniforms.coatPass = { value: 1 };
  if (JSON.stringify(material.defines) !== JSON.stringify(source.defines)) material.needsUpdate = true;
  material.defines = { ...source.defines };
  material.uniforms = { ...source.uniforms, coatPass: { value: 2 } };
}
