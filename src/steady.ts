import * as T from "three";
import type { ThinShadows } from "./thinShadows";

// A finer picture out of many, on trial (see finer.ts). Each picture is taken a
// fraction of a pixel aside from the last. Put together on a larger sheet, they
// show more than any of them has pixels for, and no edge has steps.
//
//   picture, a little aside ─┐
//   where everybody moved ───┼─► what was there before, brought to where it is now,
//   the sheet so far ────────┘   kept as far as it agrees with the new picture ──► sheet
//
// The splats work out their own place on the screen and would take no notice of
// a shifted projection. So the camera itself turns by that fraction of a pixel,
// and every shader follows. What a turn does to a spot doesn't depend on how far
// away it is, so it can be undone exactly.
const moments = 16;
const halton = (i: number, base: number) => { let f = 1, r = 0; for (; i; i = Math.floor(i / base)) r += i % base * (f /= base); return r - .5; };

// How far every part of a body has come since the last picture. The shapes that
// throw its shadow are good enough for that: bent, cut and dressed as it is.
class Motion {
  readonly target = new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, minFilter: T.NearestFilter, magFilter: T.NearestFilter });
  private readonly scene = new T.Scene();
  private readonly none = new T.Camera();
  private readonly common = { seenNow: { value: new T.Matrix4() }, seenBefore: { value: new T.Matrix4() } };
  private readonly materials = new WeakMap<T.Material, T.ShaderMaterial>();
  private readonly known = new WeakMap<T.Mesh, { mesh: T.Mesh; at: T.Matrix4; back: T.Matrix4; seen: number }>();
  private seen = 0;
  private material(shadow: T.ShaderMaterial) {
    let own = this.materials.get(shadow);
    if (!own) {
      own = new T.ShaderMaterial({ defines: { ...shadow.defines, MOTION: 1 }, uniforms: { ...shadow.uniforms, ...this.common, cameBack: { value: new T.Matrix4() } },
        vertexShader: shadow.vertexShader, side: T.DoubleSide,
        fragmentShader: "varying vec2 disc;varying vec4 here,there;void main(){if(dot(disc,disc)>1.)discard;gl_FragColor=vec4((there.xy/there.w-here.xy/here.w)*.5,here.w,1.);}" });
      this.materials.set(shadow, own);
      shadow.addEventListener("dispose", () => own!.dispose());
    }
    return own;
  }
  private knownOf(shape: T.Mesh) {
    let known = this.known.get(shape);
    if (!known) {
      const mesh = new T.Mesh(shape.geometry, this.material(shape.material as T.ShaderMaterial)), back = new T.Matrix4(), before = shape.onBeforeRender;
      mesh.matrixAutoUpdate = mesh.frustumCulled = false;
      mesh.onBeforeRender = (...args) => {
        before.apply(mesh, args);
        const { uniforms } = mesh.material as T.ShaderMaterial;
        uniforms.cameBack.value.copy(back);
        (mesh.material as T.ShaderMaterial).uniformsNeedUpdate = true;
      };
      this.known.set(shape, known = { mesh, back, at: new T.Matrix4(), seen: 0 });
    }
    return known;
  }
  draw(renderer: T.WebGLRenderer, shapes: Iterable<T.Mesh>, now: T.Matrix4, before: T.Matrix4, width: number, height: number) {
    const { scene, common, target } = this, seen = ++this.seen;
    scene.clear();
    for (const shape of shapes) {
      const known = this.knownOf(shape), { mesh, back, at } = known;
      if (known.seen === seen - 1) back.copy(shape.matrix).invert().premultiply(at); else back.identity();
      mesh.geometry = shape.geometry;
      mesh.matrix.copy(shape.matrix);
      mesh.matrixWorldNeedsUpdate = true;
      at.copy(shape.matrix);
      known.seen = seen;
      scene.add(mesh);
    }
    common.seenNow.value.copy(now); common.seenBefore.value.copy(before);
    target.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
    const alpha = renderer.getClearAlpha(), tint = renderer.getClearColor(new T.Color());
    renderer.setClearColor(0, 0);
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, this.none);
    renderer.setClearColor(tint, alpha);
  }
}

const fragment = /* glsl */`
uniform sampler2D picture,depths,sheet,motion,thin;
uniform vec3 thinLeft;
uniform vec2 pictureSize,sheetSize,clipRange;
uniform mat4 aside,toWorld,now,before;
uniform float fresh;
varying vec2 at;
// Bright spots count for less, or one of them would outshine all the others.
vec3 tame(vec3 c){return c/(1.+max(c.r,max(c.g,c.b)));}
vec3 wild(vec3 c){return c/max(.002,1.-max(c.r,max(c.g,c.b)));}
vec3 apart(vec3 c){return vec3(dot(c,vec3(.25,.5,.25)),c.r-c.b,dot(c,vec3(-.25,.5,-.25)));}
vec3 together(vec3 c){float t=c.x-c.z;return vec3(t+.5*c.y,c.x+c.z,t-.5*c.y);}
float eyeDepth(float z){return clipRange.x*clipRange.y/max(.00001,clipRange.y-z*(clipRange.y-clipRange.x));}
// Blurs less than a plain look each time that the sheet moves.
vec4 before5(vec2 uv){
  vec2 p=uv*sheetSize, c=floor(p-.5)+.5, f=p-c;
  vec2 w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f), w12=w1+w2;
  vec2 a=(c-1.)/sheetSize, b=(c+w2/w12)/sheetSize, d=(c+2.)/sheetSize;
  vec4 mid=textureLod(sheet,b,0.);
  vec3 sum=mid.rgb*w12.x*w12.y; float all=w12.x*w12.y, w;
  w=w12.x*w0.y; sum+=textureLod(sheet,vec2(b.x,a.y),0.).rgb*w; all+=w;
  w=w0.x*w12.y; sum+=textureLod(sheet,vec2(a.x,b.y),0.).rgb*w; all+=w;
  w=w3.x*w12.y; sum+=textureLod(sheet,vec2(d.x,b.y),0.).rgb*w; all+=w;
  w=w12.x*w3.y; sum+=textureLod(sheet,vec2(b.x,d.y),0.).rgb*w; all+=w;
  return vec4(max(vec3(0.),sum/all),mid.a);
}
void main(){
  // Where this spot is in the picture, which was taken a little aside.
  vec4 turned=aside*vec4(at*2.-1.,0.,1.);
  vec2 spot=(turned.xy/turned.w*.5+.5)*pictureSize, ratio=sheetSize/pictureSize;
  ivec2 middle=ivec2(floor(spot)), most=ivec2(pictureSize)-1, nearest=middle;
  vec3 sum=vec3(0.), soft=vec3(0.), mean=vec3(0.), square=vec3(0.), low=vec3(9.), high=vec3(-9.);
  float share=0., wide=0., sure=0., near=1.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    ivec2 to=clamp(middle+ivec2(i,j),ivec2(0),most);
    vec3 c=apart(tame(texelFetch(picture,to,0).rgb*mix(vec3(1.),thinLeft,texelFetch(thin,to,0).r)));
    vec2 d=vec2(middle+ivec2(i,j))+.5-spot;
    float w=exp(-2.3*dot(d,d));
    sum+=c*w; share+=w;
    w=exp(-.8*dot(d,d)); soft+=c*w; wide+=w;
    d*=ratio; sure=max(sure,exp(-1.1*dot(d,d)));
    mean+=c; square+=c*c; low=min(low,c); high=max(high,c);
    float z=texelFetch(depths,to,0).r;
    if(z<near){near=z;nearest=to;}
  }
  vec3 color=sum/share;
  mean/=9.; square=sqrt(max(vec3(0.),square/9.-mean*mean));
  // Go by whatever is nearest around here, so that an outline keeps its edge.
  vec4 world=toWorld*vec4((vec2(nearest)+.5)/pictureSize*2.-1.,near*2.-1.,1.);
  world/=world.w;
  vec4 here=now*world, there=before*world;
  vec2 come=(there.xy/there.w-here.xy/here.w)*.5;
  vec2 still=come;
  vec4 moved=textureLod(motion,(vec2(nearest)+.5)/pictureSize,0.);
  float beyond=eyeDepth(near)-moved.z;
  if(moved.a>.5 && abs(beyond)<.28)come=moved.xy;
  vec2 old=at+come;
  float speed=length(come*sheetSize), kept=0.;
  // With nothing to go by, rather soft than full of dots.
  vec3 result=soft/wide;
  if(fresh<.5 && all(greaterThan(old,vec2(0.))) && all(lessThan(old,vec2(1.)))){
    vec4 last=before5(old);
    vec3 was=apart(tame(last.rgb));
    // It may not differ more from the new picture than that does in itself. Where
    // nothing moves, leave it more room, as thin blades come and go between pixels.
    float room=mix(1.25,.95,smoothstep(.2,6.,speed));
    vec3 reach=room*square+.002, lo=max(low-.25*square,mean-reach), hi=min(high+.25*square,mean+reach);
    vec3 off=(was-mean)/max(reach,vec3(1e-4));
    float over=max(abs(off.x),max(abs(off.y),abs(off.z)));
    vec3 held=clamp(was,min(lo,hi),max(lo,hi));
    // Cloth whips about more than the body it hangs on, so there forget sooner.
    float own=smoothstep(.7,4.,length((come-still)*sheetSize));
    kept=last.a*mix(1.,mix(.55,.15,own),smoothstep(mix(1.,.5,own),mix(3.,1.5,own),over));
    sure=max(sure,.05);
    kept=min(kept,mix(9.,5.,smoothstep(1.,24.,speed)));
    // Right beside somebody who moves, what lay there before was behind them.
    float gap=eyeDepth(texelFetch(depths,clamp(middle,ivec2(0),most),0).r)-eyeDepth(near);
    kept=min(kept,mix(9.,1.2,smoothstep(.15,.5,gap)*own));
    // A flake or a spark is there only now.
    kept=min(kept,mix(9.,1.,smoothstep(.16,.36,(soft/wide).x-was.x)));
    color=mix(soft/wide,color,smoothstep(.5,4.,kept));
    result=mix(held,color,sure/(kept+sure));
  }
  gl_FragColor=vec4(wild(clamp(together(result),vec3(0.),vec3(.998))),min(kept+sure,16.));
}`;

export class Steady {
  private readonly sheets = [0, 1].map(() => new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter }));
  private readonly motion = new Motion();
  private readonly uniforms = {
    picture: { value: null as T.Texture | null }, depths: { value: null as T.Texture | null }, sheet: { value: null as T.Texture | null }, motion: { value: this.motion.target.texture }, thin: { value: null as T.Texture | null }, thinLeft: { value: new T.Vector3(1, 1, 1) },
    pictureSize: { value: new T.Vector2() }, sheetSize: { value: new T.Vector2() }, clipRange: { value: new T.Vector2() },
    aside: { value: new T.Matrix4() }, toWorld: { value: new T.Matrix4() }, now: { value: new T.Matrix4() }, before: { value: new T.Matrix4() }, fresh: { value: 1 },
  };
  private readonly scene = new T.Scene();
  private readonly none = new T.Camera();
  private readonly straight = new T.Quaternion();
  private readonly turn = new T.Quaternion();
  private readonly tip = new T.Euler();
  private readonly last = new T.Vector3();
  tick = 0;
  // The parts of everybody who moves.
  shapes: () => Iterable<T.Mesh> = () => [];
  constructor() {
    const shape = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const quad = new T.Mesh(shape, new T.ShaderMaterial({ uniforms: this.uniforms, depthTest: false, depthWrite: false, fragmentShader: fragment,
      vertexShader: "varying vec2 at;void main(){at=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}" }));
    quad.frustumCulled = false;
    this.scene.add(quad);
  }
  reset() { this.uniforms.fresh.value = 1; }

  // Turn the camera aside for the next picture. `back` undoes it.
  aside(camera: T.PerspectiveCamera, size: T.Vector2) {
    const { uniforms: u, straight, turn, tip } = this, step = 2 * Math.tan(T.MathUtils.degToRad(camera.fov) / 2) / camera.zoom / size.y, i = this.tick = this.tick % moments + 1;
    camera.updateMatrixWorld();
    // A leap of the camera leaves nothing to go by.
    if (camera.position.distanceToSquared(this.last) > 9) this.reset();
    this.last.copy(camera.position);
    u.before.value.copy(u.now.value);
    u.now.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const back = camera.matrixWorld.clone().multiply(camera.projectionMatrixInverse);
    straight.copy(camera.quaternion);
    camera.quaternion.multiply(turn.setFromEuler(tip.set(halton(i, 3) * step, halton(i, 2) * step, 0)));
    camera.updateMatrixWorld();
    u.aside.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(back);
    u.toWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
  }
  back(camera: T.PerspectiveCamera) { camera.quaternion.copy(this.straight); camera.updateMatrixWorld(); }

  // Add the picture to the sheet, and give the sheet.
  add(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera, picture: T.WebGLRenderTarget, size: T.Vector2, { target: { texture: thin }, left }: ThinShadows) {
    const { sheets, uniforms: u } = this, [next, sheet] = sheets;
    if (sheet.width !== size.x || sheet.height !== size.y) { for (const s of sheets) s.setSize(size.x, size.y); this.reset(); }
    this.motion.draw(renderer, this.shapes(), u.now.value, u.before.value, picture.width, picture.height);
    u.thin.value = thin; u.thinLeft.value.copy(left);
    u.picture.value = picture.texture; u.depths.value = picture.depthTexture; u.sheet.value = sheet.texture;
    u.pictureSize.value.set(picture.width, picture.height); u.sheetSize.value.copy(size); u.clipRange.value.set(camera.near, camera.far);
    renderer.setRenderTarget(next);
    renderer.render(this.scene, this.none);
    u.fresh.value = 0;
    sheets.reverse();
    return next.texture;
  }
}
