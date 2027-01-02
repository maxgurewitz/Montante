import * as T from "three";
import { cloudShader, cloudUniforms } from "./cloudLight";
import { dayNight, daylightShader } from "./dayNight";

// Shadows of what is too small for the map of shadows, on trial (see finer.ts): a
// claw, a strand of hair, a tuft. From each pixel a short walk towards the sun,
// through the picture itself.
const fragment = /* glsl */`
${daylightShader}
${cloudShader}
uniform sampler2D depths;
uniform mat4 seen,toWorld;
uniform vec2 clipRange;
varying vec2 at;
float eyeDepth(vec2 uv){return clipRange.x*clipRange.y/max(.00001,clipRange.y-textureLod(depths,uv,0.).r*(clipRange.y-clipRange.x));}
void main(){
  gl_FragColor=vec4(0.);
  float z=eyeDepth(at);
  if(z>26.)return;
  vec4 w=toWorld*vec4(vec3(at,textureLod(depths,at,0.).r)*2.-1.,1.);
  vec3 p=w.xyz/w.w, sun=daylight.direction;
  // Whoever is in the shade already gets no darker.
  vec2 known=quickCover_weather(p+.05*sun);
  float open=(1.-known.x)*known.y*cloudSun(p)*(1.-smoothstep(18.,26.,z));
  if(open<.05)return;
  float far=.12, turn=fract(52.9829189*fract(dot(gl_FragCoord.xy+5.588238*weather.tick,vec2(.06711056,.00583715)))), cover=0.;
  for(int i=0;i<7;i++){
    float t=far*(float(i)+.25+.75*turn)/7.;
    vec4 clip=seen*vec4(p+sun*t,1.);
    vec2 q=clip.xy/clip.w*.5+.5;
    if(any(lessThan(q,vec2(0.))) || any(greaterThan(q,vec2(1.))))break;
    float behind=clip.w-eyeDepth(q);
    // Just behind something: that is thin, as far as anyone can tell.
    if(behind>.006+.0010*z && behind<.022+.25*t)cover=max(cover,1.-t*t/(far*far));
  }
  gl_FragColor.r=.75*open*cover;
}`;
export class ThinShadows {
  readonly target = new T.WebGLRenderTarget(1, 1, { format: T.RedFormat, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter });
  // What is left of the light where the sun is out of sight.
  readonly left = new T.Vector3(1, 1, 1);
  private readonly uniforms = { ...cloudUniforms, daylight: dayNight.uniform, depths: { value: null as T.Texture | null }, seen: { value: new T.Matrix4() }, toWorld: { value: new T.Matrix4() }, clipRange: { value: new T.Vector2() } };
  private readonly scene = new T.Scene();
  private readonly none = new T.Camera();
  constructor() {
    const shape = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const sheet = new T.Mesh(shape, new T.ShaderMaterial({ uniforms: this.uniforms, depthTest: false, depthWrite: false, fragmentShader: fragment,
      vertexShader: "varying vec2 at;void main(){at=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}" }));
    sheet.frustumCulled = false;
    this.scene.add(sheet);
  }
  draw(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera, { width, height, depthTexture }: T.WebGLRenderTarget, on: boolean) {
    const { target, left, uniforms: u } = this, { ambient, direct, direction } = dayNight.uniform.value, sun = .55 * Math.max(.3, direction.y);
    left.set(...(["r", "g", "b"] as const).map(k => 1 - .8 * sun * direct[k] / Math.max(.001, sun * direct[k] + ambient[k])) as [number, number, number]);
    if (!on) { left.set(1, 1, 1); return; }
    target.setSize(width, height);
    u.depths.value = depthTexture; u.clipRange.value.set(camera.near, camera.far);
    u.seen.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.toWorld.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.none);
    renderer.setRenderTarget(previous);
  }
}
