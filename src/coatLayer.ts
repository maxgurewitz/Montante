import { InstancedBufferAttribute, InstancedBufferGeometry, LOD, Mesh, ShaderMaterial, type BufferGeometry, type Vector3 } from "three";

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

// The same for the many smaller animals. Here the hair keeps the material of
// the skin, whichever that is by now, and only its own draw is another pass.
// So wounds and cuts need no care, and there is no shader more to load. A lock
// does hide the locks behind it, or they would run together. By then all skin
// is there, so it can't hide any of that.
export class Coat extends Mesh<BufferGeometry, ShaderMaterial> {
  // Where the hair hangs to, if it does. See fur.ts.
  lag?: Vector3;
  constructor(skin: Mesh, hair: BufferGeometry) {
    super(hair, skin.material as ShaderMaterial);
    this.name = "coat";
    this.renderOrder = 1;
    this.frustumCulled = skin.frustumCulled;
    this.onBeforeRender = () => {
      const { uniforms } = this.material;
      if (this.lag && uniforms.furLag) uniforms.furLag.value.copy(this.lag);
      this.pass(2);
    };
    this.onAfterRender = () => this.pass(1);
  }
  private pass(number: 1 | 2) {
    this.material.uniforms.coatPass.value = number;
    this.material.uniformsNeedUpdate = true;
  }
}
// Take the hair off the skin of a part, near and far, and lay it over it.
export function wearCoat(surface: Mesh) {
  const skins: Mesh[] = [surface];
  for (const child of surface.children) if (child instanceof LOD) {
    // Then the part itself is never drawn, but may still be cut.
    skins.splice(0, 1, ...child.levels.map(({ object }) => object as Mesh));
  }
  for (const skin of skins) {
    const hair = hairOf(skin.geometry), { defines, uniforms } = skin.material as ShaderMaterial;
    // The jackal's black fur is solid all through.
    if (!hair || defines.JACKAL_COAT || skin.children.some(child => child instanceof Coat)) continue;
    uniforms.coatPass.value = 1;
    skin.add(new Coat(skin, hair));
  }
}

const hairs = new WeakMap<BufferGeometry, BufferGeometry | null>();
// Only the splats that are hair, or feathers.
function hairOf(skin: BufferGeometry) {
  let hair = hairs.get(skin);
  if (hair !== undefined) return hair;
  const finish = skin.getAttribute("finish"), kept: number[] = [];
  for (let i = 0; i < finish.count; i++) if (finish.getX(i) === -1 || finish.getX(i) < -8.5) kept.push(i);
  hairs.set(skin, hair = kept.length ? pick(skin, kept) : null);
  if (hair) skin.addEventListener("dispose", () => { hairs.get(skin)?.dispose(); hairs.delete(skin); });
  return hair;
}
function pick(skin: BufferGeometry, kept: readonly number[]) {
  const some = new InstancedBufferGeometry();
  some.setIndex(skin.index);
  for (const [name, attribute] of Object.entries(skin.attributes)) {
    if (!(attribute instanceof InstancedBufferAttribute)) { some.setAttribute(name, attribute); continue; }
    const { itemSize, normalized } = attribute, array = new (attribute.array.constructor as Float32ArrayConstructor)(kept.length * itemSize);
    kept.forEach((from, to) => { for (let k = 0; k < itemSize; k++) array[to * itemSize + k] = attribute.array[from * itemSize + k]; });
    some.setAttribute(name, new InstancedBufferAttribute(array, itemSize, normalized));
  }
  some.instanceCount = kept.length;
  some.boundingBox = skin.boundingBox;
  some.boundingSphere = skin.boundingSphere;
  return some;
}
