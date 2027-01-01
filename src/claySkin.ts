import { BufferGeometry, Color, Float32BufferAttribute, Mesh, ShaderMaterial } from "three";
import { baked } from "./baked";
import { grainOf, hornAttribute, hornVertex } from "./hornSurface";
import { splatGeometry, splatMesh, type Splat } from "./splats";

// The skin of a body part modelled in clay (carve.ts): one closed surface of
// triangles, as the Cyclops has, but carried by a single joint.
//
//   corners of the skin ──► BufferGeometry      drawn once, front first
//   eyes, and other splats ► geometry.userData.loose, hung on it by wearLoose()
//   every few corners ────► geometry.userData.shadow, enough for a shadow
//
// The corners keep the names that splats have, so that a blade, a wound and the
// hair find the skin the same way on every animal.
function clayShape(splats: readonly Splat[]) {
  const skin = splats.filter(s => s.clay), loose = splats.filter(s => !s.clay), numbers = new Map(skin.map((s, i) => [s, i])), geometry = new BufferGeometry();
  const color = new Color(), add = (name: string, size: number, of: (s: Splat) => readonly number[]) => {
    const values = new Float32Array(skin.length * size);
    skin.forEach((s, i) => values.set(of(s), i * size));
    geometry.setAttribute(name, new Float32BufferAttribute(values, size));
  };
  add("center", 3, s => s.p);
  geometry.setAttribute("position", geometry.getAttribute("center"));
  add("rotation", 4, ({ q }) => [q!.x, q!.y, q!.z, q!.w]);
  add("radii", 3, s => s.s);
  add("pigment", 3, s => color.set(s.c).toArray() as number[]);
  add("finish", 2, s => [0, s.rough ?? .82]);
  add("studyAt", 4, s => s.clay!.study ?? [.5, .5, .5, 0]);
  add("open", 1, s => [s.clay!.open]);
  if (skin.some(s => s.parentWeight)) add("parentBind", 3, s => [s.parentWeight ?? 0, ...s.parentSlope ?? [0, 0]]);
  if (skin.some(s => s.horn)) geometry.setAttribute("hornGrain", new Float32BufferAttribute(grainOf(skin), 4));
  geometry.setIndex(skin.flatMap(s => s.clay!.fan?.map(corner => numbers.get(corner)!) ?? []));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const thin = 7, wide = Math.sqrt(thin) * 1.1;
  geometry.userData.shadow = splatGeometry(skin.filter((_, i) => i % thin === 0).map(s => ({ ...s, s: s.s.map(r => r * wide) as [number, number, number] })));
  if (loose.length) geometry.userData.loose = splatGeometry(loose);
  return geometry;
}
export function clayPart(name: string, splats: () => readonly Splat[]) {
  const geometry = baked(name, () => clayShape(splats()));
  geometry.addEventListener("dispose", () => { geometry.userData.shadow.dispose(); geometry.userData.loose?.dispose(); });
  const mesh = splatMesh(geometry, true);
  Object.assign(mesh.material.defines, { SOLID_SKIN: 1, CLAY_SKIN: 1 });
  mesh.material.transparent = false;
  return mesh;
}
// What is not skin draws as splats, with whatever the skin's shader was told.
export function wearLoose(skin: Mesh) {
  const { loose } = skin.geometry.userData as { loose?: BufferGeometry };
  if (!loose) return;
  const { vertexShader, fragmentShader, fog, uniforms, defines: { SOLID_SKIN, CLAY_SKIN, FOLK_SPLAT, FLAT_DEPTH, PARENT_HINGE, HORN_GRAIN, ...defines } } = skin.material as ShaderMaterial;
  const material = new ShaderMaterial({ vertexShader, fragmentShader, fog, transparent: true, defines });
  material.uniforms = uniforms;
  const mesh = new Mesh(loose, material);
  mesh.name = "loose";
  skin.add(mesh);
  return material;
}

export const clayVaryings = /* glsl */`
varying vec3 viewAt, viewNormal, splatCenter, restNormal;
varying vec4 studySpot;
varying float openSkin;
const vec3 splatRadii=vec3(.02,.02,.004);
`;
export const clayShader = /* glsl */`
attribute vec3 center, pigment;
attribute vec4 rotation, studyAt;
attribute vec2 finish;
attribute float open;
#ifdef PARENT_HINGE
attribute vec3 parentBind;
uniform vec4 garmentTurn;
#endif
uniform vec3 brazierCenters[4];
${clayVaryings}
${hornAttribute}
varying vec3 baseColor;
flat varying vec4 emberLight;
flat varying vec2 materialFinish;
vec3 rotateBy(vec4 q,vec3 v){return v+2.*cross(q.xyz,cross(q.xyz,v)+q.w*v);}
void main() {
  vec3 posed=center, facing=rotateBy(rotation,vec3(0.,0.,1.));
  restNormal=facing;
  #ifdef PARENT_HINGE
  if(parentBind.x>0.){
    // Halfway around the joint, rather than straight across it.
    vec4 undo=vec4(-garmentTurn.xyz,garmentTurn.w);
    if(undo.w<0.)undo=-undo;
    vec4 part=normalize(mix(vec4(0.,0.,0.,1.),undo,parentBind.x));
    posed=rotateBy(part,center);
    facing=rotateBy(part,facing);
  }
  #endif
  vec4 at=modelMatrix*vec4(posed,1.), seen=viewMatrix*at;
  viewAt=seen.xyz;
  viewNormal=mat3(modelViewMatrix)*facing;
  splatCenter=center;
  studySpot=studyAt;
  openSkin=open;
  baseColor=pigment;
  materialFinish=finish;
  ${hornVertex}
  emberLight=vec4(0.);
  if(max(abs(at.x),abs(at.z))<24.) {
    float nearest=36.;
    vec3 fire=vec3(0.);
    for(int i=0;i<4;i++){vec3 d=brazierCenters[i]-at.xyz;float d2=dot(d,d);if(d2<nearest){nearest=d2;fire=d;}}
    if(nearest<36.)emberLight=vec4(fire*inversesqrt(max(.002,nearest)),6.4*(1.-smoothstep(16.,36.,nearest))/(nearest+.75));
  }
  gl_Position=projectionMatrix*seen;
}
`;
