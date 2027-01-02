import * as T from "three";
import { finerLook, tellFiner } from "./finer";
import { groundY } from "./world";

// The light that the ground gives back, on trial (see finer.ts). It is read off
// the finished picture: whatever grows, lies, bleeds or burns there is in it
// already, lit and in shadow, in any season. Each picture puts what it sees of
// the ground into a small map from above, and what is hidden stays as it was.
//
//   the picture ──► map of the ground, 64 x 64 ──► smaller and smaller copies
//                                                    └─► a body looks up the copy that is
//                                                        as wide as it is high up
const size = 64, span = 24;
const fragment = /* glsl */`
uniform sampler2D picture,depths,before;
uniform mat4 seen,toWorld;
uniform vec4 window;   // the middle now, and the middle before
uniform float ease;
varying vec2 at;
void main(){
  vec2 here=window.xy+(at-.5)*${span}., old=(here-window.zw)/${span}.+.5;
  vec4 kept=max(abs(old.x-.5),abs(old.y-.5))<.5 ? textureLod(before,old,0.) : vec4(0.);
  vec3 sum=vec3(0.);
  float found=0.;
  for(int i=0;i<9;i++){
    vec2 p=here+(vec2(i%3,i/3)-1.)*${(span / size / 3).toFixed(5)};
    vec4 clip=seen*vec4(p.x,${(groundY + .10).toFixed(3)},p.y,1.);
    vec2 uv=clip.xy/clip.w*.5+.5;
    if(clip.w<=0. || any(lessThan(uv,vec2(.01))) || any(greaterThan(uv,vec2(.99))))continue;
    vec4 w=toWorld*vec4(vec3(uv,textureLod(depths,uv,0.).r)*2.-1.,1.);
    w/=w.w;
    // A body that stands in the way is not the ground.
    if(abs(w.y-${(groundY + .15).toFixed(3)})>.42 || distance(w.xz,p)>.8)continue;
    // One glint must not light up a whole beast.
    sum+=min(textureLod(picture,uv,0.).rgb,vec3(3.));
    found+=1.;
  }
  if(found>1.5)kept=kept.a>.5 ? mix(kept,vec4(sum/found,1.),ease) : vec4(sum/found,1.);
  gl_FragColor=kept;
}`;

export class GroundLight {
  private readonly maps = [0, 1].map(() => new T.WebGLRenderTarget(size, size, { type: T.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter }));
  private readonly uniforms = { picture: { value: null as T.Texture | null }, depths: { value: null as T.Texture | null }, before: { value: null as T.Texture | null },
    seen: { value: new T.Matrix4() }, toWorld: { value: new T.Matrix4() }, window: { value: new T.Vector4() }, ease: { value: .2 } };
  private readonly scene = new T.Scene();
  private readonly camera = new T.Camera();
  private fresh = true;
  constructor() {
    const shape = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const sheet = new T.Mesh(shape, new T.ShaderMaterial({ uniforms: this.uniforms, depthTest: false, depthWrite: false, fragmentShader: fragment,
      vertexShader: "varying vec2 at;void main(){at=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}" }));
    sheet.frustumCulled = false;
    this.scene.add(sheet);
  }
  reset() { this.fresh = true; }
  gather(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera, picture: T.Texture, depths: T.Texture, around: T.Vector3) {
    const { maps, uniforms: u } = this, cell = span / size, x = Math.round(around.x / cell) * cell, z = Math.round(around.z / cell) * cell, [now, before] = maps, { window } = u;
    if (this.fresh) window.value.set(x, z, 1e6, 1e6); else window.value.set(x, z, window.value.x, window.value.y);
    this.fresh = false;
    u.picture.value = picture; u.depths.value = depths; u.before.value = before.texture;
    u.seen.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.toWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(now);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(previous);
    maps.reverse();
    finerLook.litAt.set(x, z, span, 1);
    tellFiner({ lit: now.texture });
  }
  stop() { if (finerLook.litAt.w) { finerLook.litAt.w = 0; this.fresh = true; } }
}
