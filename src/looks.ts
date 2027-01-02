import * as T from "three";

// Cheap tricks that might make the picture better, to be watched and judged in
// the fixture "Nine new looks" (lookScenes.ts). None of them is in the game:
// a build for players has neither their shader code nor their cost.
export const trying: boolean = import.meta.env.DEV || import.meta.env.MODE === "qa";
export const trial = (glsl: string) => trying ? glsl : "";

// Those that belong to the light of the world travel with it (dayNight.ts), so
// that every material has them. Zero is off.
export const worldLooks = {
  // The edge of a body catches the sky above it.
  rim: 0,
  // Sun shines through ears, feathers and petals.
  through: 0,
  // Drops on the grass and wet soil flash.
  dew: 0,
  // Where flowers step back behind the fight: x, z, how far, how much.
  calm: new T.Vector4(0, 0, 1, 0),
  // Who was just hit: x, z, how far around, how much.
  struck: new T.Vector4(0, 0, 1, 0),
};
export const worldLooksShader = trial("float rim, through, dew; vec4 calm, struck;");

// A fire that lights bodies, in one of the places that the splats have for it. Its
// strength, where 1 is a brazier, travels in its height: both shaders that
// light bodies take it out again, and they see no other number of ours.
export const fireAt = (center: T.Vector3, at: T.Vector3, power: number) => {
  const level = Math.round(100 * power);
  if (level > 0) center.set(at.x, at.y + 16 * level, at.z); else center.set(0, -1000, 0);
};

// And those of the finished picture (resolve.ts).
export const pictureLooks = {
  shoulder: { value: 0 }, split: { value: 0 }, dither: { value: 0 }, bloom: { value: 0 }, mist: { value: 0 },
  air: { value: new T.Color() }, drift: { value: 0 }, glowMap: { value: null as T.Texture | null },
  // Fires that light the ground: where, and how strongly.
  flares: { value: Array.from({ length: 4 }, () => new T.Vector4(0, -1000, 0, 0)) },
};
export const pictureLooksHead = trial(/* glsl */`
uniform float shoulder,split,dither,bloom,mist,drift;
uniform vec3 air;
uniform vec4 flares[4];
uniform sampler2D glowMap;`);
// Needs the depth, before fog and shafts of light lie over it.
export const pictureLooksGround = trial(/* glsl */`
if(mist>0. || flares[0].w+flares[1].w+flares[2].w+flares[3].w>0.){
  vec4 spot=toWorld*vec4(vec3(uv,texture2D(depthMap,uv).r)*2.-1.,1.);
  vec3 p=spot.xyz/spot.w;
  float fire=0.;
  for(int i=0;i<4;i++){vec3 d=p-flares[i].xyz;float d2=dot(d,d);fire+=flares[i].w*(1.-smoothstep(25.,64.,d2))/(d2+1.1);}
  color*=1.+fire*vec3(1.,.50,.19);
  if(mist>0.){
    vec3 ray=normalize(p-cameraPosition);
    vec2 q=p.xz+vec2(.22,-.13)*drift;
    float pools=smoothstep(.30,.78,soft(q*.16)*.65+.35*soft(q*.47-.05*drift));
    float tau=mist*.30*exp(-2.1*max(0.,p.y))*pools/max(.25,-ray.y);
    color=mix(color,air*1.15+.04,(1.-exp(-tau))*(1.-beyond));
  }
}`);
export const pictureLooksGrade = trial(/* glsl */`
if(split>0.){
  float l=dot(color,vec3(.2126,.7152,.0722));
  color*=mix(vec3(1.),mix(vec3(.86,1.,1.22),vec3(1.07,1.,.90),smoothstep(.01,.30,l)),split);
}
if(shoulder>0.){
  // Whatever is brighter than the screen rolls off instead of going flat white.
  const float s=.72;
  float p=max(color.r,max(color.g,color.b));
  if(p>s){float n=1.-(1.-s)*(1.-s)/(p+1.-2.*s);color*=n/p;color=mix(vec3(n),color,1./(.15*(p-n)+1.));}
}`);
export const pictureLooksGlow = trial("if(bloom>0.)color+=bloom*texture2D(glowMap,uv).rgb;");
export const pictureLooksEnd = trial("if(dither>0.)gl_FragColor.rgb+=dither*(speck(gl_FragCoord.xy)+speck(gl_FragCoord.xy+71.7)-1.)/255.;");

const small = () => new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, depthBuffer: false });
// What is brighter than white, spread out at a quarter of the size and less.
export class Glow {
  private readonly sizes = [small(), small(), small()];
  private readonly scene = new T.Scene();
  private readonly camera = new T.Camera();
  private readonly quad: T.Mesh;
  private readonly passes = [
    "for(int i=0;i<4;i++){vec3 s=min(vec3(6.),texture2D(from,v+(vec2(i%2,i/2)*2.-1.)*pixel).rgb);float p=max(s.r,max(s.g,s.b));c+=.25*s*smoothstep(.75,1.5,p);}",
    "c=.5*texture2D(from,v).rgb;for(int i=0;i<4;i++)c+=.125*texture2D(from,v+(vec2(i%2,i/2)*2.-1.)*pixel).rgb;",
    "for(int i=0;i<4;i++){vec2 d=vec2(i%2,i/2)*2.-1.;c+=texture2D(from,v+d*pixel).rgb/6.;vec2 e=i<2?vec2(d.x*2.,0.):vec2(0.,d.x*2.);c+=texture2D(from,v+e*pixel).rgb/12.;}",
  ].map(body => new T.ShaderMaterial({
    depthTest: false, depthWrite: false, uniforms: { from: { value: null }, pixel: { value: new T.Vector2() } },
    vertexShader: "varying vec2 v;void main(){v=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}",
    fragmentShader: `uniform sampler2D from;uniform vec2 pixel;varying vec2 v;void main(){vec3 c=vec3(0.);${body}gl_FragColor=vec4(c,1.);}`,
  }));
  constructor() {
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.quad = new T.Mesh(geometry, this.passes[0]);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }
  draw(renderer: T.WebGLRenderer, picture: T.WebGLRenderTarget, { x, y }: T.Vector2) {
    const { sizes: [a, b, c], passes } = this, clear = renderer.autoClear;
    const pass = (k: number, from: T.WebGLRenderTarget, to: T.WebGLRenderTarget, add = false) => {
      const material = passes[k];
      material.uniforms.from.value = from.texture;
      material.uniforms.pixel.value.set(1 / from.width, 1 / from.height);
      material.blending = add ? T.AdditiveBlending : T.NoBlending;
      this.quad.material = material;
      renderer.setRenderTarget(to);
      renderer.render(this.scene, this.camera);
    };
    this.sizes.forEach((size, i) => size.setSize(Math.ceil(x / (4 << i)), Math.ceil(y / (4 << i))));
    renderer.autoClear = false;
    pass(0, picture, a); pass(1, a, b); pass(1, b, c); pass(2, c, b, true); pass(2, b, a, true);
    renderer.autoClear = clear;
    pictureLooks.glowMap.value = a.texture;
  }
}

// What the fixture wants to hear of. Nobody listens in the game.
export const lookCues: {
  flare?(at: T.Vector3, kind: "shot" | "blast", slot: number): void;
  hit?(at: T.Vector3): void;
} = {};
