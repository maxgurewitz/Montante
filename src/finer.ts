import * as T from "three";

// Three ways to draw what the game already has more truly, on trial in the
// fixture "Finer picture" (finerScenes.ts). A build for players has neither
// their shader code nor their cost.
//
//   shadows   sharp where a foot stands, softer the higher up whatever throws
//             them, and short rays through the picture for what is smaller still
//   steady    many pictures, each a fraction of a pixel aside, make a finer one
//             (steady.ts)
//   bounce    the lit ground lights the bodies over it (groundLight.ts)
export const trying: boolean = import.meta.env.DEV || import.meta.env.MODE === "qa";
export const trial = (glsl: string) => trying ? glsl : "";
export const finer = { shadows: false, steady: false, bounce: false };
export type Finer = keyof typeof finer;

// What the shaders have to know. It rides along in two structs that they have
// anyway: `weather`, for all that catches a shadow, and `bodyShade`, for bodies.
export const finerLook = {
  // Shadows around the fight. Red and green are bodies: whether one is in the
  // way, and how high up. Blue and alpha are the same for trees.
  near: null as T.Texture | null,
  nearAt: new T.Vector4(0, 0, 18, 0),   // middle, width, and whether it is there
  nearSlope: new T.Vector2(),
  // How much wider a shadow gets for each metre between it and what throws it.
  sunSize: .02,
  tick: 0,
  // The light that the ground gives back, seen from above.
  lit: null as T.Texture | null,
  litAt: new T.Vector4(0, 0, 24, 0),
};
const wearers: object[] = [];
export const finerWorn = <O extends object>(wearer: O) => { if (trying) { Object.assign(wearer, finerLook); wearers.push(wearer); } return wearer; };
export function tellFiner(news: Partial<typeof finerLook>) {
  Object.assign(finerLook, news);
  for (const wearer of wearers) Object.assign(wearer, news);
}
export const finerFields = trial("highp sampler2D near,lit;vec4 nearAt,litAt;vec2 nearSlope;float sunSize,tick;");

// `of` is the struct. Each of these gives how much of the sun is covered, and
// how far the spot lies inside of the map.
export const finerShader = (of: string) => trial(/* glsl */`
vec2 spiral_${of}(int i,float n,float turn){float a=float(i)*2.399963+turn;return sqrt((float(i)+.5)/n)*vec2(cos(a),sin(a));}
vec3 nearSpot_${of}(vec3 p){
  vec2 uv=(p.xz+p.y*${of}.nearSlope-${of}.nearAt.xy)/${of}.nearAt.z+.5, edge=min(uv,1.-uv);
  return vec3(uv,${of}.nearAt.w*smoothstep(0.,.06,min(edge.x,edge.y)));
}
// For a pixel. Look around for what is in the way and how high it is, then
// soften by just as much.
vec2 fineCover_${of}(vec3 p,float turn){
  vec3 spot=nearSpot_${of}(p);
  if(spot.z<=0.)return vec2(0.);
  float metre=1./${of}.nearAt.z, size=${of}.sunSize, cover=0., shade=0.;
  vec2 high=vec2(0.), leaves=vec2(0.);
  for(int i=0;i<8;i++){
    vec2 way=spiral_${of}(i,8.,turn);
    vec2 c=textureLod(${of}.near,spot.xy+way*clamp(1.8*size,.03,.26)*metre,0.).rg;
    float above=12.*c.g/max(c.r,.01)-p.y, w=c.r*smoothstep(0.,.05,above);
    high+=vec2(w*above,w);
    if(i%2==0)leaves+=textureLod(${of}.near,spot.xy+way*.30*metre,0.).ba;
  }
  if(high.y>.02){
    float wide=clamp(high.x/high.y*size,.011,.30)*metre;
    for(int i=0;i<12;i++){
      vec2 c=textureLod(${of}.near,spot.xy+spiral_${of}(i,12.,turn)*wide,0.).rg;
      cover+=c.r*smoothstep(0.,.05,12.*c.g/max(c.r,.01)-p.y);
    }
    cover/=12.;
  }
  if(leaves.x>.01){
    float wide=clamp((12.*leaves.y/leaves.x-p.y)*size,.03,.50)*metre;
    for(int i=0;i<8;i++)shade+=textureLod(${of}.near,spot.xy+spiral_${of}(i,8.,turn+1.)*wide,0.).b;
    shade/=8.;
  }
  return vec2(1.-(1.-cover)*(1.-shade),spot.z);
}
// For a corner of a blade of grass, or a whole splat.
vec2 quickCover_${of}(vec3 p){
  vec3 spot=nearSpot_${of}(p);
  if(spot.z<=0.)return vec2(0.);
  float metre=1./${of}.nearAt.z, cover=0.;
  vec4 own=textureLod(${of}.near,spot.xy,0.);
  float wide=clamp((12.*own.g/max(own.r,.01)-p.y)*${of}.sunSize,.014,.10)*metre;
  for(int i=0;i<4;i++){
    vec2 c=textureLod(${of}.near,spot.xy+spiral_${of}(i,4.,p.y*9.)*wide,0.).rg;
    cover+=.25*c.r*smoothstep(.03,.10,12.*c.g/max(c.r,.01)-p.y);
  }
  float shade=own.b*smoothstep(.05,.3,12.*own.a/max(own.b,.01)-p.y);
  return vec2(1.-(1.-cover)*(1.-shade),spot.z);
}
`);
// How much of the sun something in the map of all shadows keeps from a corner of
// grass: the near map where there is one.
export const maskOn = (p: string, uv: string) => trying ? `maskOn(${p},${uv})` : `texture2D(figureMask,${uv}).r`;
export const maskShader = trial(/* glsl */`
float maskOn(vec3 p,vec2 uv){
  float far=texture2D(figureMask,uv).r;
  if(weather.nearAt.w<=0.)return far;
  vec2 fine=quickCover_weather(p);
  return mix(far,fine.x,fine.y);
}
`);
// Three color channels in one number, as there is little room between the shaders.
export const packLight = trial(/* glsl */`
float packLight(vec3 c){vec3 q=floor(sqrt(clamp(c/4.,0.,1.))*255.+.5);return q.r+256.*q.g+65536.*q.b;}
`);
export const unpackLight = trial(/* glsl */`
vec3 unpackLight(float n){vec3 q=vec3(mod(n,256.),mod(floor(n/256.),256.),floor(n/65536.))/255.;return 4.*q*q;}
`);
// Where trees have a place in the fourth channel, nobody else may write there.
export const castAlpha = trying ? "0." : "1.";
