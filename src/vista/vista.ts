import * as T from "three";
import { dayNight, daylightShader, skyShader } from "../dayNight";
import type { Sky } from "../weather/course";
import { type SeasonName, winter, year } from "../season";
import coastURL from "./coast.webp?url";
import skylineURL from "./skyline.webp?url";
import { dramaAt, onMeadow, paceOf, storyOf, thunderBetween, WaveStorm, windAt, type Drama, type Fight } from "./drama";
import cloudAURL from "./cloudA.avif?url";
import cloudBURL from "./cloudB.avif?url";
import shapeURL from "./shape.avif?url";
import toneURL from "./tone.avif?url";
import whenURL from "./when.avif?url";

// The far land: a range of mountains around a bay, islands, and the open sea
// under a bank of clouds. `tools/bake_vista.cpp` sculpted it and looked around
// once from this hill. For every direction that left the color of the land, its
// slope, how far it is, and from when until when the sun reaches it. So the land
// can be lit here for any hour, with the shadows of whole mountains, for the
// price of a few textures on the sky.
const load = (url: string, color = false) => new T.ImageBitmapLoader().setOptions({ imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" }).loadAsync(url).then(image => {
  const map = new T.Texture(image as unknown as HTMLImageElement);
  map.flipY = false;
  map.wrapS = T.RepeatWrapping;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.anisotropy = 4;
  if (color) map.colorSpace = T.SRGBColorSpace;
  map.needsUpdate = true;
  return map;
});

// Where the swell breaks on rock: which way and how high in degrees, and how tall
// and wide the spray gets there.
// The first three are at the foot of the crag, and the tool finds the others.
const rocks = [[21.9, -3.76, .025, .020], [25.4, -4, .030, .026], [28.6, -3.72, .026, .020], [-20, -3.57, 0.024, 0.0222], [-22, -3.67, 0.0245, 0.0229], [-24, -3.7, 0.0249, 0.0231], [10.5, -2.26, 0.0149, 0.0138], [87, -2.52, 0.0166, 0.0156], [45, -2.19, 0.0143, 0.0133], [11.5, -2.26, 0.0149, 0.0138], [85.5, -2.49, 0.0164, 0.0154], [-1, -2.71, 0.018, 0.0168], [46, -2.17, 0.0142, 0.0133], [5.5, -2.39, 0.0158, 0.0147], [31, -3.44, 0.0231, 0.0215], [44, -2.2, 0.0145, 0.0135], [12.5, -2.26, 0.0149, 0.0138], [47.5, -2.09, 0.0137, 0.0128], [66, -1.67, 0.0107, 0.01]] as const;

// Soft noise in a tile that repeats, for the clouds' shadows, the gusts on the
// water and the high ice clouds.
function noiseTile(size = 256) {
  const data = new Uint8Array(4 * size * size), { lerp } = T.MathUtils;
  let state = 77123;
  const rand = () => (state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296;
  for (let c = 0; c < 4; c++) {
    const sum = new Float32Array(size * size);
    for (let cells = [4, 7, 12, 25][c], much = .5; cells < size / 3; cells *= 2, much *= .54) {
      const knots = Float32Array.from({ length: cells * cells }, rand), at = (i: number, j: number) => knots[j % cells * cells + i % cells];
      for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const x = i * cells / size, y = j * cells / size, a = Math.floor(x), b = Math.floor(y), u = T.MathUtils.smoothstep(x - a, 0, 1), v = T.MathUtils.smoothstep(y - b, 0, 1);
        sum[j * size + i] += much * (lerp(lerp(at(a, b), at(a + 1, b), u), lerp(at(a, b + 1), at(a + 1, b + 1), u), v) - .5);
      }
    }
    sum.forEach((value, i) => { data[4 * i + c] = 255 * T.MathUtils.clamp(.5 + 1.15 * value, 0, 1); });
  }
  const map = new T.DataTexture(data, size, size);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

const fragment = daylightShader + skyShader + /* glsl */`
uniform sampler2D tone,shape,when,cloudA,cloudB,ripple,coast,skyline;
// What the storm does at this moment (see drama.ts): how hard it blows, how much
// of the sky is covered, the rain and the swell.
uniform vec4 act;
// Which way its heart is and how strong it is, the vapor and the rainbow.
uniform vec4 storming;
// The shaft of light: which way, how high, how bright. And how far the wind has come.
uniform vec4 beam;
// Lightning: which way, how bright, and a number of its own.
uniform vec3 bolt;
// Snow coming down: from where, how far it has come, and how it goes.
uniform vec4 slide; uniform float slideFall;
// The sun as it is behind the clouds.
uniform vec3 sunColor;
// How much of spring, autumn and winter there is, and how deep the sea of fog.
uniform vec4 land;
// The ring around the sun, and the northern lights.
uniform vec2 rare;
const vec2 downwind=vec2(.88,-.47);
uniform float hour,seconds,haze;
uniform vec3 leafLight;
// How much the lights lean to gold: less in the middle of a summer's day.
uniform float varnish;
varying vec3 skyRay;
const float eyeHigh=640., round=7.3e6, tau=6.2831853;
const vec2 landSpan=vec2(${(-15 * Math.PI / 180).toFixed(6)},${(25 * Math.PI / 180).toFixed(6)}), cloudSpan=vec2(${(-Math.PI / 180).toFixed(6)},${(30 * Math.PI / 180).toFixed(6)});
// The picture goes all the way round. Whatever is laid over it has to meet
// itself behind the fighter, so noise fits a whole number of times into the ring.
// What the sun gives beyond the hours at which it shines on the meadow: it
// reaches the summits first and leaves them last.
float dayPart(){return smoothstep(-.10,.05,daylight.solar.y);}
vec2 dx,dy;
vec4 around(sampler2D map,vec2 uv,float across){return textureGrad(map,uv,dx*vec2(1.,across),dy*vec2(1.,across));}
// The nearer hills are as sharp as the picture allows. Behind them a painter lets
// go, more and more: soft edges, in dabs rather than in points.
vec3 softly(sampler2D map,vec2 uv,float wide){
  const vec2 texel=1./vec2(6144.,640.);
  float across=max(wide,length(dx/texel)*mix(.5,.9,min(1.,wide))), lod=max(0.,log2(across));
  vec2 a=texel*across*vec2(.62,.22), b=texel*across*vec2(-.22,.62);
  return .25*(textureLod(map,uv+a,lod).rgb+textureLod(map,uv-a,lod).rgb+textureLod(map,uv+b,lod).rgb+textureLod(map,uv-b,lod).rgb);
}
float softness(float far){return clamp(1.15*log2(far/4500.),0.,3.5)*smoothstep(5000.,12500.,far);}
// The picture of the land is coarser than a good screen. So treetops and rough stone
// are drawn into the near part of it as it is seen: how bright they are, and which
// way they lean. The nearer they are, the larger.
vec3 grain(vec2 uv,float far){
  float less=smoothstep(1500.,6500.,far);
  const vec2 big=vec2(90.,9.4), small=vec2(210.,21.9);
  vec3 a=textureGrad(ripple,uv*big,dx*big,dy*big).bag, b=textureGrad(ripple,uv*small+.37,dx*small,dy*small).bag;
  return (mix(a,b,.35+.65*less)+.5*b-.75)*(1.-smoothstep(6000.,12000.,far));
}
// Shadows of clouds that drift over land and sea.
float shadeAt(vec2 p){
  vec2 q=p/15000.+seconds*vec2(.00045,-.00018);
  float n=textureLod(ripple,q,1.5).r+.5*(textureLod(ripple,q*2.7+.3,1.5).g-.5);
  return 1.-.90*smoothstep(.40,.55,n);
}
vec3 keyLight(){return dayPart()>.4 ? normalize(vec3(daylight.solar.x,max(daylight.solar.y,-.02),daylight.solar.z)) : daylight.direction;}
// The land is not lit as the game is. A painter decides where the light falls:
// on a few chosen places, and all around them lets the land sink into the dark.
// Which way, how high, how wide and how tall.
const vec4 chosen[8]=vec4[8](
  vec4(-.335,.245,.150,.110), vec4(.055,.150,.085,.070), vec4(.205,.005,.050,.040), vec4(-.66,.120,.090,.045),
  vec4(-1.40,.205,.210,.095), vec4(-2.30,.150,.130,.070), vec4(2.92,.085,.120,.055), vec4(.56,.030,.060,.040));
float lightOn(float az,float rise,float far){
  // The edge of the light is ragged, for it fell through clouds.
  vec2 rag=textureLod(ripple,vec2(az*8./tau+seconds*.0006,rise*2.6),1.).rg-.5;
  float much=0.;
  for(int i=0;i<8;i++){
    vec4 c=chosen[i];
    float a=az-c.x; a-=tau*floor(a/tau+.5);
    vec2 d=(vec2(a,rise-c.y)+rag*vec2(.16,.10))/c.zw;
    much=max(much,(1.-smoothstep(.40,1.6,length(d)))*(.86+.14*sin(seconds*.07+float(i)*2.1)));
  }
  // The clouds go by before the sun, and their shadows over the mountains.
  float passing=textureLod(ripple,vec2(az*4./tau+beam.w*.0085,rise*1.1-beam.w*.0020)+rag*.08,1.).g;
  much*=mix(.16,1.12,smoothstep(.40,.58,passing))*(1.-.80*smoothstep(.25,.95,act.y));
  // Over the low land it goes in long pools, with sharp borders.
  // How far it is is only known in steps, so it may count for little.
  vec2 q=vec2(az*9./tau+beam.w*.0100,log2(far/1000.)*.34-beam.w*.0032)+rag*.10;
  float fine=clamp(1.7*log2(far/1800.),0.,3.), n=.68*textureLod(ripple,q,1.+.6*fine).g+.32*textureLod(ripple,q*3.+.4,1.+fine).r;
  float shut=.16*smoothstep(.2,.9,act.y);
  return max(much,smoothstep(.49+shut-.035*fine,.63+shut+.045*fine,n)*(1.-smoothstep(9500.,12500.,far))*(1.-.7*smoothstep(.5,1.,act.y)));
}
// However dark it gets, far out over the sea the sky stands open below the clouds.
float gapAt(float az,float rise){
  float a=az-.66; a-=tau*floor(a/tau+.5);
  float rag=textureLod(ripple,vec2(az*6./tau-beam.w*.0006,rise*2.+.4),0.).g-.5;
  return smoothstep(.45,1.,act.y)*exp(-a*a*3.2)*(1.-smoothstep(.030,.115,rise+.10*rag+.05*a*a));
}
// The one shaft that the storm lets through goes over the land like a finger.
float shaftOn(float az,float rise){
  if(beam.z<=0.)return 0.;
  vec2 rag=textureLod(ripple,vec2(az*13./tau+seconds*.0015,rise*3.1),1.).rg-.5;
  vec2 d=(vec2(az-beam.x,rise-beam.y)+rag*vec2(.10,.07))/vec2(.125,.085);
  return beam.z*(1.-smoothstep(.35,1.45,length(d)));
}
// In the air it is a slanting column, from the hole in the clouds down to where it
// falls. The air below the clouds is full of rain that glitters in it.
vec3 column(float az,float rise){
  if(beam.z<=0.)return vec3(0.);
  float up=rise-beam.y+.02, key=atan(daylight.solar.x,-daylight.solar.z)-beam.x;
  key-=tau*floor(key/tau+.5);
  float x=az-beam.x-.42*sign(key)*min(1.,abs(key))*up, wide=.085-.07*up;
  float t=x/max(.02,wide), streak=.6*textureLod(ripple,vec2(t*.085+.2,seconds*.004),1.).r+.4*textureLod(ripple,vec2(t*.31,up*.3-seconds*.006),1.).g;
  float cut=textureLod(ripple,vec2(az*8./tau-beam.w*.0012,rise*1.9),1.).b;
  return sunColor*vec3(1.04,.98,.88)*beam.z*exp(-t*t*2.2)*smoothstep(.30,.72,streak)*smoothstep(-.05,.07,up)*(1.-smoothstep(.16,.44,up+.5*(cut-.5)))*.36;
}
// The land was painted in summer. The other seasons change what grows there and
// what lies on it. Larger patches are whole woods, and smaller ones single trees.
// Back come the color, how leafy it still is, and what the sunlight makes of it.
const vec3 eyeful=vec3(.25,.62,.13);
void dress(vec2 uv,float high,float up,float far,inout vec3 a,inout float leafy,inout vec3 glow,inout vec3 n){
  float gray=dot(a,eyeful), fine=max(0.,log2(length(dx*vec2(6144.,640.)))), near=1.-smoothstep(9000.,26000.,far);
  vec3 stand=textureLod(ripple,uv*vec2(17.,3.1),max(0.,fine-3.)).rgb, tree=textureLod(ripple,uv*vec2(71.,9.3),max(0.,fine-1.)).rgb;
  float pick=clamp(.5+1.5*(stand.r-.5)+1.7*(tree.g-.5)*near,0.,1.), pine=smoothstep(850.,1500.,high+900.*(stand.b-.5));
  if(land.x>0.){
    // Young leaves, and here and there a whole wood in flower.
    vec3 young=mix(vec3(.80,1.13,.30),vec3(1.12,1.22,.42),pick)*gray*1.35;
    float bloom=land.x*leafy*(1.-pine)*smoothstep(.56,.70,.55*stand.g+.45*tree.r+.05)*smoothstep(.02,.07,gray);
    a=mix(a,young,land.x*leafy*(1.-.75*pine));
    glow=mix(glow,vec3(1.22,1.34,.40),land.x);
    a=mix(a,mix(vec3(.96,.93,.86),vec3(.98,.84,.76),tree.b)*(.22+3.6*gray),.80*bloom);
    glow=mix(glow,vec3(1.45,1.20,1.0),bloom); leafy*=1.-.6*bloom;
  }
  if(land.y>0.){
    // Gold, amber and brown. Firs stay dark, and some trees are still green.
    vec3 turned=pick<.5 ? mix(vec3(.72,.98,.24),vec3(1.95,1.30,.20),smoothstep(.22,.46,pick)) : mix(vec3(1.95,1.30,.20),mix(vec3(1.90,.86,.16),vec3(1.06,.66,.30),smoothstep(.75,1.,pick)),smoothstep(.52,.74,pick));
    float much=land.y*leafy;
    a=mix(a,turned*gray*1.12,much*(1.-.85*pine));
    a=mix(a,a*vec3(.75,.86,.95),much*pine*.6);
    glow=mix(glow,mix(turned*vec3(1.12,1.05,.9),vec3(.9,1.05,.5),pine),land.y);
  }
  // Snow lies on whatever isn't too steep. In spring only the heights still have it.
  float deep=max(land.z,land.x*smoothstep(1350.,2100.,high+700.*(stand.r-.5)));
  if(deep>0.){
    float around_=dot(textureLod(tone,uv,3.).rgb,eyeful), crown=smoothstep(.75,1.45,gray/max(.012,around_));
    float lies=smoothstep(.30,.62,up+.34*(tree.r-.5)+.22*(stand.g-.5)+.10*smoothstep(900.,2600.,high));
    // Firs wear the snow on their tops. The other woods are bare: a soft haze of
    // gray and brown twigs, through which the white ground shines.
    float fir=max(pine,smoothstep(.60,.72,stand.g)), twigs=textureLod(ripple,uv*vec2(211.,8.),fine+2.5).b;
    vec3 soft=textureLod(shape,uv,fine+3.5).rgb*2.-1.;
    n=normalize(mix(n,vec3(soft.x,sqrt(max(.1,1.-dot(soft.xy,soft.xy))),-soft.y),mix(.85,.45,fir)*leafy*deep));
    vec3 needles=mix(gray*vec3(.62,.86,.84)*.85,vec3(.74,.80,.90),.46*crown*smoothstep(.2,.6,up+.3*tree.r));
    vec3 twig=mix(vec3(.17,.145,.150),vec3(.60,.62,.68),clamp(.34+1.5*(twigs-.5)+.9*(stand.r-.5)+.25*up,.06,.80));
    vec3 open_=mix(a,vec3(.80,.85,.93)*(.82+.30*tree.g),lies*deep);
    a=mix(open_,mix(twig,needles,fir),smoothstep(.15,.6,leafy)*deep);
    leafy*=1.-deep;
  }
}
// It rakes over the land from the sun's side, at every hour, so that each ridge
// has a bright and a dark side.
vec3 raking(vec3 ray,float remote){
  vec2 key=normalize(keyLight().xz+1e-4), view=normalize(ray.xz), side=vec2(-view.y,view.x);
  float ahead=dot(key,view), across=dot(key,side);
  return normalize(vec3(view*min(ahead,mix(-.25,-.85,remote))*.8+side*(across<0. ? -1. : 1.)*max(.75,abs(across)),.62).xzy);
}
// Where the sky opens: around the sun, and behind the great mountain.
float opening(float az,float rise,float toward){
  float a=az+.12, b=az+1.05, rag=textureLod(ripple,vec2(az*3./tau+seconds*.0005,rise*.9),1.).r-.5;
  a-=tau*floor(a/tau+.5); b-=tau*floor(b/tau+.5);
  float gap=max(exp(-a*a*9.-pow((rise-.22)/.20,2.)),.8*exp(-b*b*14.-pow((rise-.20)/.17,2.)));
  return smoothstep(.12,.72,max(gap,pow(toward,5.))+rag*.9);
}
// Warm where it is light, cool where it is dark, and far apart.
vec3 painted(vec3 c){
  float y=dot(c,vec3(.25,.62,.13)), day=dayPart();
  c*=mix(vec3(1.),mix(vec3(.91,.93,1.09),mix(vec3(1.05,1.,.93),vec3(1.14,.98,.80),varnish),smoothstep(.04,.62,y)),.35+.65*day);
  c*=mix(.66,1.16,smoothstep(0.,mix(.16,.50,day),y))*mix(1.35,1.,day);
  // What is brightest keeps its color.
  c/=1.+.62*max(0.,y-.42);
  // Old varnish: blue leans to a grayer green, above all where it is strong.
  float blue=max(0.,c.b-max(c.r,c.g));
  c+=blue*vec3(.16,.10,-.42)*(.4+.6*day);
  // Red and pink lean to orange and rose. Pure red is for blood alone.
  c.g+=.34*max(0.,min(c.r,c.b*1.25)-c.g)+.22*max(0.,.52*c.r-c.g);
  // And yellow to gold.
  c.g-=.25*varnish*max(0.,min(c.r,c.g)-c.b)*smoothstep(.15,.6,y);
  return max(vec3(0.),mix(vec3(dot(c,vec3(.25,.62,.13))),c,1.08));
}
// A storm goes round over the sea, the bay and the range. Another one stands far
// away and stays there.
float storm(float az){
  float a=az-storming.x, b=az+1.75;
  a-=tau*floor(a/tau+.5); b-=tau*floor(b/tau+.5);
  a+=.22*(textureLod(ripple,vec2(az*2./tau,beam.w*.0014),0.).r-.5);
  return max(max(storming.y*exp(-a*a*3.6),.55*exp(-b*b*9.)),.62*smoothstep(.7,1.,act.y));
}
// Rain hangs from them in curtains.
float rainAt(float az,float rise){
  float s=storm(az), n=.68*textureLod(ripple,vec2(az*6./tau+rise*(.34+.7*act.x)+beam.w*.0016,rise*.10+seconds*.004),1.5).r+.32*textureLod(ripple,vec2(az*23./tau+rise*(1.36+2.8*act.x)+beam.w*.005,rise*.22+seconds*.018),1.5).g;
  return s*max(act.z,.45*(1.-act.y)*(1.-land.y))*smoothstep(.30,.74,n)*smoothstep(-.06,.02,rise)*(1.-smoothstep(.16,.34,rise));
}
vec3 gloom(){return daylight.ambient*.20+daylight.horizon*.07+daylight.direct*.022;}
// What falls from them is gray rain, or white snow.
vec3 falling(){return mix(gloom(),daylight.ambient*.66+daylight.horizon*.34+daylight.direct*.10,land.z);}
// Shafts fan out from the sun through the gaps in the clouds. The more air lies
// in between, the more of them is seen.
vec3 shafts(float az,float rise,float far){
  vec3 key=keyLight();
  vec2 d=vec2(az-atan(key.x,-key.z),rise-asin(key.y));
  d.x-=tau*floor(d.x/tau+.5);
  float away=length(d);
  vec2 way=d/max(.001,away);
  float n=.62*textureLod(ripple,way*.42+seconds*vec2(.0009,.0006),0.).r+.38*textureLod(ripple,way*1.25-seconds*vec2(.0012,-.0010),0.).g;
  float beam=smoothstep(.47,.66,n), low=1.-smoothstep(.15,.75,key.y);
  float much=exp(-away*mix(1.15,1.7,low))*smoothstep(.02,.16,away)*(1.-exp(-far/15000.))*(1.-.7*smoothstep(.20,.48,rise));
  return daylight.direct*beam*much*mix(.50,.62,low)*(1.-.65*smoothstep(.3,1.,act.y))*max(.30*(1.-dayPart()),smoothstep(.015,.11,daylight.solar.y));
}
// Banks of cloud hang before the summits, and mist lies on the low land when the
// sun is low. Light, and how much is hidden.
vec4 mist(float az,float rise,float reached){
  float high=eyeHigh+13000.*tan(rise), turn=az/tau;
  vec2 warp=textureLod(ripple,vec2(turn*19./tau+beam.w*.0030,high/9000.),0.).rg-.5;
  vec2 q=vec2(turn*6.+beam.w*.0065,high/3600.)+warp*.13;
  float n=.60*textureLod(ripple,q,0.).r+.28*textureLod(ripple,q*vec2(3.,2.6)+warp*.4-beam.w*vec2(.0110,0.),0.).g+.12*textureLod(ripple,q*vec2(8.,7.)+warp,0.).b;
  float over=.60*textureLod(ripple,q+vec2(0.,.045),0.).r+.28*textureLod(ripple,(q+vec2(0.,.045))*vec2(3.,2.6)+warp*.4-beam.w*vec2(.0110,0.),0.).g+.12*n;
  float a=(high-2150.-900.*(textureLod(ripple,vec2(turn*13./tau+.3,.21),0.).g-.5))/(780.+900.*smoothstep(.5,.7,warp.y+.5)), b=(high-420.)/330., low=1.-smoothstep(.10,.55,daylight.solar.y);
  float much=smoothstep(.49,.66,n)*exp(-a*a)*.92;
  much=max(much,smoothstep(.40,.62,n)*exp(-b*b)*max(mix(.25,.85,low),.95*storming.z));
  float lit=clamp(.55+6.*(n-over),.12,1.25);
  return vec4(daylight.direct*reached*lit*mix(.40,.66,dayPart())+daylight.ambient*.62+daylight.horizon*.16,much);
}
// The air takes the far blue first, and glows with the horizon.
vec3 through(float far,float high){
  float thick=haze*(1.-exp(-high/1500.))/(max(high,40.)/1500.);
  return exp(-far*thick*vec3(.62,.84,1.18));
}
vec3 air(vec3 ray,float lit){
  vec3 low=skyLight(normalize(vec3(ray.x,max(.030,ray.y*.5+.02),ray.z)));
  // It is not empty: it takes up the light, most of all towards the sun.
  float toward=max(0.,dot(ray,keyLight()));
  // In the shadow of a mountain it is violet, but glows where the sun stands behind.
  vec3 shaded=low*mix(vec3(.66,.64,.92),vec3(1.06,.96,.90),pow(toward,3.))+daylight.direct*.10*pow(toward,8.)*vec3(1.05,.80,.55)*dayPart();
  return mix(shaded,low,lit)+lit*daylight.direct*(.05+.34*pow(toward,4.))*mix(.25,1.,dayPart())*vec3(1.05,.88,.66);
}
// From up here one looks down on the fog. It is a sea with long slow waves, and
// the heights stand in it as islands. How high it stands at most, in metres.
vec4 fogSea(vec3 ray,float high){
  if(land.w<.01)return vec4(0.);
  float level=mix(-260.,455.,land.w), sink=max(-ray.y,.0009), t=min((eyeHigh-level)/sink,260000.);
  vec2 p=ray.xz*t, drift=beam.w*vec2(9.,-5.);
  float foot=t*fwidth(ray.y)/sink, lod=max(0.,log2(foot/24.));
  vec2 bend=textureLod(ripple,p/31000.+drift/90000.,max(0.,lod-2.5)).rg-.5, q=p/9200.+drift/12000.+bend*.5;
  vec2 sunward=normalize(keyLight().xz+1e-4)*.035;
  float wave=.66*textureLod(ripple,q,lod).r+.34*textureLod(ripple,q*3.-drift/9000.,lod+1.6).g, next=.66*textureLod(ripple,q+sunward,lod).r+.34*textureLod(ripple,(q+sunward)*3.-drift/9000.,lod+1.6).g;
  float top=level+330.*(wave-.5), much=smoothstep(-25.,120.,top-high)*smoothstep(.0,.12,land.w);
  if(ray.y>0.)much*=1.-smoothstep(0.,.022,ray.y);
  float side=clamp(.52+7.*(wave-next),0.,1.), toward=max(0.,dot(ray,keyLight()));
  vec3 lit=daylight.direct*(.10+.62*side*side+.55*pow(toward,5.)*side)+daylight.ambient*(.42+.50*wave)+daylight.horizon*.26;
  lit*=mix(.72,1.16,smoothstep(.34,.66,wave));
  vec3 T=through(t*.45,420.);
  return vec4(lit*T+air(ray,1.)*(1.-T),much);
}
// Vapor lies in the air in drifts, thicker here than there.
float vapor(float az,float rise){return .68+.64*smoothstep(.30,.70,textureLod(ripple,vec2(az*3./tau+seconds*.0004,rise*2.1+.1*sin(az*3.)),2.).g);}
vec3 landAt(vec2 uv,vec3 ray,out float share){
  // How far it is decides how soft it is. At the skyline that is known from below.
  float soft=softness(1000.*pow(50.,max(around(when,uv,1.).b,textureLod(when,uv-vec2(0.,.010),0.).b)));
  uv+=(textureLod(ripple,uv*vec2(150.,15.),0.).rg-.5)*soft*vec2(1.5,1.1)/vec2(6144.,640.);
  float side=atan(ray.x,-ray.z), gust=act.x*smoothstep(.42,.72,textureLod(ripple,vec2(side*16./tau-beam.w*.008*(.88*cos(side)-.47*sin(side)),ray.y*4.+beam.w*.002),0.).g);
  uv.x+=sin(seconds*3.1+side*1400.+ray.y*900.)*gust*.55/6144.;
  vec3 a=softly(tone,uv,soft), b=softly(shape,uv,soft), c=softly(when,uv,min(soft,1.5));
  share=smoothstep(.05,.95,b.b);
  // The blue of no stone or leaf marks the rivers.
  float wet=smoothstep(.10,.34,a.b-a.r), frozen=wet*land.z;
  a.b=min(a.b,1.2*max(a.r,a.g));
  a=mix(a,vec3(.03,.05,.05),wet);
  vec2 lean=b.rg*2.-1.;
  float far=1000.*pow(50.,c.b), crisp=1.-smoothstep(5000.,11000.,far);
  // Woods are rough, and open grass and bare rock much less so.
  vec3 around_=textureLod(tone,uv,2.5).rgb;
  float woods=smoothstep(.10,.34,(around_.g-max(around_.r,around_.b))/max(.01,around_.g))*(1.-smoothstep(.09,.20,dot(around_,eyeful)));
  vec3 rough=grain(uv,far)*(1.-wet)*mix(.22,1.,woods);
  a=max(a*.35,a+(a-textureLod(tone,uv,1.8).rgb)*.8*crisp);
  a*=max(.3,1.+1.9*rough.x);
  lean=clamp(lean+.85*rough.yz,-.95,.95);
  vec3 n=normalize(vec3(lean.x,sqrt(max(.0,1.-dot(lean,lean))),-lean.y));
  float high=max(0.,eyeHigh+far*ray.y);
  vec2 p=ray.xz*far;
  float from=5.6+c.r*6.4, until=12.+c.g*6.4;
  float shone=smoothstep(from-.10,from+.14,hour)*(1.-smoothstep(until-.14,until+.10,hour));
  // A mountain's shadow fills the air before it as well. Only where the sun
  // comes over the ridge are there beams, and glowing mist. The moon has no such
  // hours of its own.
  vec2 wide=textureLod(when,uv,5.5).rg*6.4+vec2(5.6,12.);
  float reached=mix(1.,smoothstep(wide.x-.9,wide.x+.9,hour)*(1.-smoothstep(wide.y-.9,wide.y+.9,hour)),smoothstep(-.06,.02,daylight.solar.y));
  float sun=max(0.,dot(n,daylight.solar))*shone*dayPart(), az=atan(ray.x,-ray.z), rise=asin(ray.y);
  // At a ridge the distance runs over from this hill to the one behind. What is
  // lit there goes by what lies just below.
  float nearer=1000.*pow(50.,min(textureLod(when,uv,2.).b,min(textureLod(when,uv-vec2(0.,.007),2.).b,textureLod(when,uv-vec2(0.,.015),2.).b)));
  // Where the sun is behind the mountains they stand black, but it still finds
  // its way down into the valleys.
  float high01=smoothstep(600.,1800.,high), on=lightOn(az,rise,nearer)*mix(mix(.70,.10,high01),1.,reached);
  float remote=smoothstep(10500.,18000.,far), face=smoothstep(mix(-.05,-.25,remote),mix(.98,.80,remote),dot(n,raking(ray,remote))), gold=on*face, shaft=shaftOn(az,rise), struck=shaft*face;
  float moon=max(0.,dot(n,daylight.direction))*(1.-dayPart());
  // Just before the sun comes and after it has gone, the heights glow.
  float glow=daylight.twilight*smoothstep(1100.,3600.,high)*(.35+.65*max(0.,dot(normalize(n.xz+1e-4),normalize(daylight.solar.xz))))*(1.-smoothstep(.10,.30,daylight.solar.y))*smoothstep(-.16,-.02,daylight.solar.y);
  vec3 sky=daylight.ambient*(.55+.45*n.y)+.10*daylight.horizon*(1.-n.y);
  vec3 bounce=daylight.direct*dayPart()*.055*(1.-.5*n.y);
  // Falling water never stands still.
  float falls=smoothstep(mix(.62,.50,land.x),.80,min(a.r,a.b))*(1.-smoothstep(1900.,2300.,high));
  // Spray hides them here and there.
  float whole=falls;
  falls*=.35+.65*smoothstep(.35,.6,textureLod(ripple,vec2(az*195./tau,high/900.),1.).g);
  a*=1.-.6*(whole-falls);
  a*=1.+falls*(.9*textureLod(ripple,vec2(az*119./tau,high/420.+seconds*.055*step(land.z,.5)),0.).b-.25);
  // In the dark the land is one mass, and hides what is in it.
  float gray=dot(a,vec3(.25,.62,.13)), leafy=smoothstep(.02,.24,(a.g-max(a.r,a.b))/max(.01,a.g))*(1.-smoothstep(.16,.42,gray));
  vec3 leaf=leafLight;
  // Where water fell there is ice now, blue and still.
  if(land.x+land.y+land.z>0.){
    vec3 ice=vec3(.52,.74,.88)*(.75+.5*whole);
    dress(uv,high,n.y,far,a,leafy,leaf,n);
    a=mix(a,ice,.7*whole*land.z);
    a=mix(a,vec3(.60,.70,.78),.75*frozen);
    gray=dot(a,eyeful);
  }
  // A gust runs through the woods and turns up the pale side of the leaves.
  a=mix(a,(gray*1.6+.014)*vec3(.94,1.08,.82),.60*gust*leafy);
  vec3 mass=mix(a*(1.+.6*leafy),mix(textureLod(tone,uv,3.).rgb,a,max(land.z,max(land.x,land.y)*.8)),.55-.30*leafy);
  mass=mix(vec3(dot(mass,vec3(.25,.62,.13))),mass,.45);
  vec3 shaded=mass*(sky*mix(vec3(.30,.29,.26),vec3(.66,.74,.92),remote)+daylight.direct*(sun*.10+.015));
  // And light is a color: the green of summer turns fresh and yellow in it, the
  // woods of autumn turn to gold, and snow and rock only grow warm.
  vec3 gilt=mix(a*vec3(1.10,1.,.84),gray*leaf,.45*leafy)*mix(1.,.55+13.*gray,leafy)*(1.-.42*smoothstep(.34,.80,gray));
  vec3 lit=shaded+gilt*((daylight.direct*gold+sunColor*struck*1.25)*mix(2.3,1.75,dayPart())+sky*.35*max(on,shaft))+a*(bounce*.3+moon*daylight.direct*.25+glow*vec3(1.10,.40,.30)*.95+falls*daylight.ambient*.35);
  vec3 mirrored=skyLight(normalize(vec3(ray.x,.10+.10*a.g,ray.z)));
  lit=mix(lit,mirrored*mix(.45,.85,on)+daylight.direct*.35*pow(max(0.,dot(normalize(vec3(ray.x,0.,ray.z)),normalize(vec3(daylight.solar.x,0.,daylight.solar.z)))),10.)*dayPart(),wet-.8*frozen);
  // What is near is dark and full of color, what is far pales, and the farthest
  // peaks all but melt into the sky. More so than the air alone would do it.
  vec3 T=pow(through(far,high),vec3(vapor(az,rise)*mix(.28,mix(1.,6.,smoothstep(800.,3800.,high)),remote)));
  // Mist gathers in the low land when the sun is low.
  float pool=.30*daylight.twilight*exp(-high/260.)*smoothstep(2200.,9000.,far)*(.6+.8*textureLod(ripple,p/9000.+seconds*vec2(.0006,0.),1.).b);
  T*=1.-min(.8,pool);
  lit=lit*T+mix(air(ray,reached),skyLight(ray),.75*remote)*(1.-T);
  vec4 cloud=mist(az,rise,mix(.22,1.,reached));
  cloud.rgb=cloud.rgb*mix(.50,1.12,on)+sunColor*.16*shaft;
  lit=mix(lit,cloud.rgb,cloud.a*mix(.45,1.,max(on,shaft))*smoothstep(8200.,12500.,far));
  lit=mix(lit,falling()*1.25,.72*rainAt(az,rise)*smoothstep(7000.,15000.,far));
  vec4 fog=fogSea(ray,high);
  lit=mix(lit,fog.rgb,fog.a);
  return lit+shafts(az,rise,far)*reached;
}
// How far it is to the shore from here in metres, and how much of it is rock.
vec2 coastAt(vec2 p){
  vec2 q=p/52000.+.5;
  if(any(lessThan(q,vec2(0.)))||any(greaterThan(q,vec2(1.))))return vec2(4000.,0.);
  vec2 c=textureLod(coast,q,0.).rg;
  return vec2(4000.*c.x*c.x,c.y);
}
struct Wave { float high, front, back, much, surf, shore, rock; };
// Across one wave, going with it: the long back, the crest, and the steep front.
float swellShape(float u){return .93*(u<.26 ? pow(1.-u/.26,1.35) : pow((u-.26)/.74,2.3));}
// Like the trees they are larger than life, and the larger the farther away.
Wave waveAt(vec2 p,float octave){
  const vec2 dir=vec2(-.62,.785);
  vec3 wide=textureLod(ripple,p/11000.+seconds*vec2(-.00035,.0005),0.).rgb-.5, bend=textureLod(ripple,p/3100.+.31,0.).rgb-.5;
  vec2 shore=coastAt(p);
  float crooked=1.5*wide.r+.42*bend.g, surfing=1.-smoothstep(700.,2000.,shore.x), part=smoothstep(.15,.85,fract(octave));
  // They come in groups.
  float much=clamp(.62+1.9*(.6*wide.g+.5*bend.r),.18,1.15), high=0., crest=0., back=0.;
  for(int i=0;i<2;i++){
    float level=floor(octave)+float(i), size=820.*exp2(level), share=i==0 ? 1.-part : part;
    if(share<=0.)continue;
    float u=fract(dot(p,dir)/size-seconds/(15.*exp2(.5*level))+crooked*exp2(-.5*level)), h=swellShape(u);
    float v=.5+.5*sin(tau*(dot(p,vec2(-.20,.98))/(size*.61)-seconds/(11.*exp2(.5*level))+bend.b));
    high+=share*(.84*h*much+.20*v*v);
    crest+=share*(u<.26 ? smoothstep(.26,.03,u) : 0.);
    back+=share*(u<.26 ? 0. : smoothstep(.30,.95,u));
  }
  // Near the shore they turn towards it and stand up.
  float u=fract(-(shore.x/560.+seconds/11.5)+.9*bend.g+.35*wide.r), surf=swellShape(u)*smoothstep(0.,110.,shore.x)*(.62+.9*clamp(.5+1.6*bend.r,0.,1.));
  high=mix(high,surf*.95,surfing);
  return Wave(high,mix(crest,u<.26 ? smoothstep(.26,.03,u) : 0.,surfing),mix(back,u<.26 ? 0. : smoothstep(.3,.95,u),surfing),mix(much,1.,surfing),surf*surfing,shore.x,shore.y);
}
vec3 seaAt(vec2 uv,vec3 ray){
  float s=max(-ray.y,.0135), far=round*(s-sqrt(max(0.,s*s-2.*eyeHigh/round)));
  vec2 way=normalize(ray.xz);
  Wave wave=Wave(0.,0.,0.,0.,0.,4000.,0.);
  // The waves have a height, and the near ones hide what is behind them. Go along
  // the ray until it meets one.
  float octave=max(0.,log2(far/5600.)), tall=118.*exp2(.55*octave)*act.w, size=820.*exp2(octave), fall=max(.006,s-far/round);
  if(far<30000.){
    // No wave is steeper than this, so it is safe to go as far as it is high above
    // the nearest one.
    float r=far-min(tall*1.5/fall,2.1*size), was=r, steep=fall+1.15*tall/(.26*size);
    for(int i=0;i<24;i++){
      float over=(far-r)*fall-waveAt(way*r,octave).high*tall;
      if(over<.02*tall){
        for(int j=0;j<3;j++){float mid=.5*(was+r); if((far-mid)*fall-waveAt(way*mid,octave).high*tall<.02*tall)r=mid; else was=mid;}
        break;
      }
      was=r; r+=max(1.25*over/steep,.022*size);
      if(r>far)break;
    }
    far=min(r,far);
  }
  vec2 p=way*far;
  wave=waveAt(p,octave);
  float e=.05*size;
  vec2 lean=far<30000. ? vec2(waveAt(p+vec2(e,0.),octave).high-wave.high,waveAt(p+vec2(0.,e),octave).high-wave.high)*tall/e : vec2(0.);
  vec3 a=around(tone,uv,1.).rgb;
  // Gusts roughen the water in lanes, and the swell crosses them.
  float foot=clamp(log2(max(1.,far/900.)),0.,6.);
  vec3 lanes=textureLod(ripple,vec2(p.x*.8+p.y*.35,p.y)/5200.+seconds*vec2(.0011,.0005),foot*.35).rgb;
  vec3 chop=textureLod(ripple,p/vec2(760.,520.)+seconds*vec2(.0045,-.0028),foot*.8).rgb;
  vec3 small=textureLod(ripple,p/vec2(150.,110.)-seconds*vec2(.011,.017),foot*.8+.6).rgb;
  float rough=.55+.9*smoothstep(.35,.65,lanes.r);
  vec2 slope=(.21*(chop.rg-.5)+.15*(small.gb-.5)*(1.-.10*foot))*rough;
  // Each wave has a dark back, a front that the light shines through, and a crest
  // that breaks in places.
  float near=exp(-far/14000.), front=wave.front*wave.high, breaks=0.;
  slope=slope*mix(.8,1.25,act.x)-lean*.85;
  vec3 n=normalize(vec3(slope.x,1.,slope.y));
  // Seen this flat, the near faces of the waves are what shows.
  float facing=clamp(s+.115*rough+dot(slope,-normalize(ray.xz))*.9,0.,1.), mirror=.02+.98*pow(1.-facing,5.);
  vec3 back=normalize(vec3(ray.x,s+.17*rough,ray.z)+vec3(slope.x,0.,slope.y)*.8);
  vec3 sky=skyLight(back);
  // The mountains beyond stand in it, drawn out and dim.
  vec2 up=vec2(uv.x+slope.x*.03,(s*.62+.012+slope.y*.05-landSpan.x)/(landSpan.y-landSpan.x));
  vec3 wall=textureLod(tone,up,4.5).rgb;
  float stands=textureLod(shape,up,4.5).b;
  vec3 dim=wall*(daylight.direct*.30*dayPart()+daylight.ambient*.8);
  sky=mix(sky,mix(dim,sky,.42),stands*.8);
  float turn=atan(ray.x,-ray.z), shaft=shaftOn(turn,asin(ray.y));
  float gap=gapAt(turn,0.);
  float shade=max(shadeAt(p)*(1.-.85*smoothstep(.3,1.,act.y)),max(shaft,.8*gap*smoothstep(7000.,26000.,far))), day=dayPart();
  vec3 sunny=mix(daylight.direct,sunColor,max(shaft,.8*gap)), key0=keyLight();
  float against=pow(max(0.,dot(normalize(vec3(ray.x,0.,ray.z)),normalize(vec3(key0.x,0.,key0.z)))),2.);
  vec3 down=sunny*max(.16,daylight.direction.y)*mix(.30,1.15,shade)+daylight.ambient*mix(1.,.8,act.y);
  // In the cold half of the year it is grayer, like slate.
  float cold=max(land.z,.45*land.y);
  vec3 deep=mix(mix(vec3(.006,.040,.062),vec3(.010,.060,.078),lanes.g),vec3(.016,.034,.050),cold), shoal=mix(vec3(.050,.330,.290),vec3(.075,.190,.205),cold);
  vec3 body=down*mix(deep,shoal,smoothstep(.01,.70,a.r))*(.55+.95*chop.r);
  body*=mix(.42,1.25,wave.high)*mix(vec3(1.),vec3(1.05,1.75,1.45),smoothstep(.3,1.,act.y));
  sky*=mix(vec3(1.),vec3(.58,.74,.72),smoothstep(.3,1.,act.y)*(1.-gap));
  // Thin near the crest, where the light comes through.
  body+=(down*.55+sunny*(.25+.9*against)*mix(.35,1.,shade))*vec3(.015,.300,.225)*front*wave.high*(.45+1.1*chop.g);
  vec3 color=mix(body,sky,mirror*mix(.92,.62,near));
  // The road of light under the sun or the moon.
  vec3 key=day>.5 ? daylight.solar : daylight.direction, h=normalize(key-ray);
  vec2 tilt=h.xz/max(.05,h.y)-slope*2.4;
  float wide=.030+.026*rough, road=exp(-dot(tilt,tilt)/(2.*wide))/(wide*9.);
  // Single waves catch it for a moment each, as small as the picture can show.
  float grain=exp2(floor(log2(max(4.,far*.0042)))), spark=0.;
  for(float i=0.;i<2.;i++){
    float size=grain*(1.+i), row=floor(far*.16/size);
    vec2 cell=vec2(uv.x*tau*(row+.5)/.16,far*.16/size), id=floor(cell), f=cell-id-.5;
    vec3 own=dropHash(id+i*71.);
    float beat=max(0.,sin(seconds*(1.1+2.3*own.x)+own.y*44.));
    spark+=pow(beat,7.)*smoothstep(.5,.1,length((f-.5*(own.yz-.5))*vec2(1.,1.25)));
  }
  color+=daylight.direct*road*(.80+2.6*spark*rough*exp(-far/9000.))*mix(.15,1.,shade)*(.06+mirror)*(day>.5 ? day*smoothstep(-.02,.06,daylight.solar.y) : .5);
  // Where the sky is open, the water shines all the way to it, and the backs of
  // the waves stand dark before it.
  float shine=gap*smoothstep(5500.,24000.,far)*(.30+.95*smoothstep(.30,.72,wave.high*.5+.6*lanes.g));
  color=mix(color,sunColor*vec3(1.,.84,.62)*.95,min(.9,shine));
  // Foam: on the crests that the wind tears, as lace on the backs that they leave
  // behind, and all white where the swell stumbles over the ground.
  float px=abs(dy.y)*(landSpan.y-landSpan.x)*far, patch_=620.*exp2(octave*.85);
  vec2 aside=vec2(-way.y,way.x)*px/patch_, along=way*px/(patch_*max(.05,s));
  vec3 web=textureGrad(ripple,p/patch_+(chop.rg-.5)*.10,aside,along).rgb, fine=textureGrad(ripple,p*3./patch_+seconds*vec2(.004,.003),aside*3.,along*3.).rgb;
  float lace=1.-smoothstep(.0,.075,abs(web.r-.5))*(1.-.5*fine.g), ragged=.55*web.b+.45*fine.r;
  float torn=.92*smoothstep(mix(1.02,.68,act.x*act.w),1.20,wave.high*wave.much+.75*(ragged-.5));
  float white=max(torn,.75*lace*wave.back*smoothstep(.25,.8,act.w)*smoothstep(.35,.62,lanes.r+.2*act.x));
  // Breakers.
  float ground=smoothstep(1150.,450.,wave.shore)*smoothstep(.15,.6,act.w+.25);
  white=max(white,ground*smoothstep(.50,.86,wave.surf+.5*(ragged-.5)));
  white=max(white,smoothstep(300.,50.,wave.shore)*max(lace,smoothstep(.40,.62,ragged+.25*sin(seconds*.5+chop.b*17.))));
  vec3 froth=down*mix(.62,1.,.5+.5*clamp(wave.high+wave.front*.4,0.,1.))*vec3(.93,.98,.97)+sunny*.20*shaft;
  color=mix(color,froth,clamp(white,0.,.96));
  // White water at the shore comes and goes.
  float wash=a.g*(.55+.45*sin(seconds*.55+chop.b*19.+p.x*.011));
  color=mix(color,down*.92,clamp(wash*2.3*(.6+.8*small.b),0.,.97));
  vec3 T=pow(through(far,60.),vec3(vapor(atan(ray.x,-ray.z),asin(ray.y))));
  color*=1.-.40*storm(turn)*(1.-.9*min(1.,shine+road))*(1.-shaft)*(1.-.6*white);
  color*=mix(mix(.42,.62,act.y),1.12,max(max(smoothstep(.40,.85,shade),.45*white),min(1.,road*.5+shine)));
  color=color*T+air(ray,1.)*(1.-T);
  color=mix(color,falling()*1.25,.6*rainAt(turn,asin(ray.y))*smoothstep(7000.,16000.,far));
  vec4 fog=fogSea(ray,0.);
  color=mix(color,fog.rgb,fog.a);
  return color+shafts(atan(ray.x,-ray.z),asin(ray.y),far)*.8;
}
// Heaped cloud: round above, with creases between.
float heap(vec2 q){
  vec2 bend=textureLod(ripple,q*.05,0.).gb-.5; q+=bend*.9;
  vec3 a=textureLod(ripple,q*.075,0.).rgb, b=textureLod(ripple,q*.19+.3,0.).rgb, c=textureLod(ripple,q*.47+.6,0.).rgb;
  return .46*a.r+.30*(1.-abs(2.*b.r-1.)*1.5)+.17*(1.-abs(2.*c.g-1.)*1.5)+.05*c.b;
}
// From within, lightning shows what the clouds are made of.
vec3 lightning(float az,float rise){
  if(bolt.y<=0.)return vec3(0.);
  vec2 d=vec2(az-bolt.x,rise-.40)/vec2(.42,.26);
  return vec3(.80,.86,1.20)*bolt.y*1.15*exp(-dot(d,d)*1.6);
}
// A low sun behind the rain's back paints a bow. It may stand higher here than
// it should.
vec3 rainbow(vec3 ray){
  if(storming.w<=0.)return vec3(0.);
  vec3 middle=normalize(vec3(-daylight.solar.x,-clamp(daylight.solar.y,.02,.20),-daylight.solar.z));
  float t=(acos(clamp(dot(ray,middle),-1.,1.))*57.2958-40.6)/2.3;
  if(t<-6. || t>2.5)return vec3(0.);
  vec3 q=(vec3(t)-vec3(.90,.50,.10))/vec3(.42,.40,.40);
  float part=.45+.75*textureLod(ripple,ray.xy*.7+beam.w*.0008,2.).g;
  return storming.w*sunColor*part*(.060*exp(-q*q)*vec3(1.,.92,1.05)+.016*(1.-smoothstep(-.1,.2,t)))*smoothstep(-.05,.01,ray.y);
}
vec3 heavens(vec3 ray,float az){
  vec3 color=skyLight(ray);
  float night=nightFall();
  if(night>0.){
    // Stars, fainter towards the horizon.
    vec2 g=vec2(az/tau*900.*sqrt(max(.05,1.-ray.y*ray.y)),asin(clamp(ray.y,-1.,1.))*143.), cell=floor(g), f=g-cell-.5;
    vec3 own=dropHash(cell+17.);
    float r=length(f-.6*(own.xy-.5)), bright=pow(own.z,14.);
    color+=night*smoothstep(.02,.22,ray.y)*bright*exp(-90.*r*r)*(.75+.25*sin(seconds*(2.+5.*own.x)+40.*own.y))*mix(vec3(.75,.85,1.25),vec3(1.2,.95,.75),own.y)*1.5;
  }
  vec3 key=keyLight();
  float toward=max(0.,dot(ray,key)), low=1.-smoothstep(.12,.70,key.y), rise=asin(clamp(ray.y,-1.,1.));
  // The air around the sun burns, and along the horizon below it. So does the
  // moon's, and the moon is larger than it has any right to be.
  color+=daylight.direct*dayPart()*(.30*pow(toward,7.)+.42*low*pow(toward,2.5)*exp(-abs(ray.y)*6.))*mix(vec3(1.05,.84,.58),vec3(1.12,.60,.26),low);
  color+=dayPart()*vec3(3.2,2.9,2.5)*smoothstep(.99972,.99984,toward);
  color+=(1.-dayPart())*daylight.direct*(.34*pow(toward,14.)*vec3(1.5,1.1,.66)+1.25*vec3(1.2,1.05,.80)*smoothstep(.99975,.99983,toward));
  // Curtains of green light on clear winter nights, with violet hems.
  if(rare.y>0. && ray.y>.03){
    float sway=textureLod(ripple,vec2(az*2./tau+seconds*.0009,.13),1.).r-.5, glow=0., high_=0.;
    for(int i=0;i<3;i++){
      float f=float(i), foot=.10+.085*f+.20*(textureLod(ripple,vec2(az*3./tau+seconds*(.0011-.0007*f)+f*.37,f*.31+seconds*.0007),0.).g-.5)+.10*sway;
      float up_=(rise-foot)/(.20+.05*f), rays=textureLod(ripple,vec2(az*25./tau+seconds*.0040*(1.-f),f*.19+rise*.10),0.).b;
      float there=smoothstep(.40,.64,textureLod(ripple,vec2(az*2./tau-seconds*.0013+f*.23,.71),1.).r+.05);
      float band=smoothstep(-.06,.05,up_)*exp(-max(0.,up_)*2.3)*(.55+.95*smoothstep(.30,.74,rays))*there*(1.-.25*f);
      glow+=band; high_+=band*clamp(up_,0.,1.2);
    }
    color+=rare.y*(glow*vec3(.10,.72,.36)+high_*vec3(.24,.06,.52))*.62;
  }
  // Ice clouds, high and combed by the wind.
  if(ray.y>.02){
    vec2 q=ray.xz/(ray.y+.11);
    vec2 bend=textureLod(ripple,q*.045+beam.w*.0006,0.).rg-.5;
    vec2 w=vec2(q.x*.75+q.y*.66,(q.y*.75-q.x*.66)*.28)+bend*.5;
    float comb=textureLod(ripple,w*vec2(.05,.34)+beam.w*vec2(.0022,.0007),0.).b, where=textureLod(ripple,q*.038+.37-beam.w*.0006,0.).r;
    float ice=smoothstep(.40,.86,comb+.55*(where-.42))*smoothstep(.03,.17,ray.y);
    color=mix(color,daylight.direct*(.24+.5*pow(toward,6.))+daylight.ambient*.75+daylight.horizon*.25,.62*ice);
  }
  // A heavy deck hangs over it all. It is dark, and burns at its edges.
  float gale=storm(az);
  color=mix(color,gloom()*1.7,.78*gale*smoothstep(-.01,.10,rise));
  if(ray.y>.035){
    vec2 q=ray.xz/(ray.y+.26)+beam.w*vec2(.0330,-.0175), sunward=normalize(key.xz+1e-4)*.20;
    float more=.12*smoothstep(.16,.52,ray.y)-.05+.20*gale+.17*act.y;
    float d=heap(q)+more, before=heap(q+sunward)+more;
    float deck=smoothstep(.47,.60,d)*smoothstep(mix(.10,.04,gale),mix(.27,.13,gale),ray.y), thick=smoothstep(.50,.72,d);
    // Each heap has a side to the sun and a side in shadow.
    float side=clamp(.50+4.2*(d-before),0.,1.);
    vec3 lit=daylight.direct*(1.-.72*thick)*(.12+.95*side*side)*(.55+1.2*pow(toward,5.))+(daylight.ambient*.55+daylight.zenith*.26)*(.55+.45*side)*(1.-.40*thick)+daylight.horizon*.13*low;
    // The heart of the storm is nearly black, and its rags are edged with gold.
    vec3 black=gloom()*mix(.50,1.9,side)+daylight.direct*.10*side*side+daylight.direct*pow(toward,3.)*.5*(1.-thick);
    lit=mix(lit,black,gale*thick)*mix(vec3(1.),vec3(.66,.76,.80),act.y);
    // From below, the gap shines on the deck.
    lit+=sunColor*vec3(1.,.72,.42)*.42*side*gapAt(az,rise*.22)*smoothstep(.55,.05,rise);
    lit+=lightning(az,rise)*(.25+.75*side)*(.35+.65*thick);
    color=mix(color,lit,mix(.90,.97,gale)*deck);
  }
  float up=(rise-cloudSpan.x)/(cloudSpan.y-cloudSpan.x);
  if(up>0. && up<1.){
    vec2 uv=vec2(az/tau+.5-beam.w*.00085,up);
    // They swell and turn very slowly.
    vec2 boil=textureLod(ripple,uv*vec2(34.,4.2)+(seconds*.5+beam.w)*vec2(.0060,-.0100),0.).rg-.5;
    uv+=boil*vec2(.0017,.0160)*smoothstep(0.,.10,up);
    float blur=mix(3.2,1.6,smoothstep(.0,.5,up));
    vec3 a=textureGrad(cloudA,uv,dx*blur,dy*blur).rgb, b=textureGrad(cloudB,uv,dx*blur,dy*blur).rgb;
    vec3 flat_=normalize(vec3(ray.x,0.,ray.z));
    vec3 l=vec3(dot(key,vec3(-flat_.z,0.,flat_.x)),key.y,dot(key,flat_)), w=l*l;
    float sun=w.x*(l.x<0. ? a.g : a.b)+w.y*(l.y>0. ? b.r : .35*b.r)+w.z*(l.z<0. ? b.g : b.b);
    float thin=a.r*(1.-a.r)*4.;
    sun=pow(sun,1.45)*1.95+thin*.95*pow(toward,7.)+.25*a.r*pow(toward,40.);
    vec3 lit=daylight.direct*sun*mix(.62,1.18,dayPart())+mix(daylight.horizon*.50,daylight.ambient*1.05+daylight.zenith*.25,.25+.75*b.r)*(.12+.86*b.r*sqrt(b.r));
    // Before the sun they are dark bodies with a burning edge.
    lit*=1.-.52*pow(toward,2.)*low*smoothstep(.55,1.,a.r);
    // In the storm only their edges are still bright.
    lit*=1.-gale*(.80-.45*thin);
    // The farthest of them fade into the air.
    float T=exp(-haze*mix(30000.,7000.,smoothstep(0.,.35,up)));
    lit=mix(air(ray,1.),lit,T);
    color=mix(color,lit,smoothstep(.02,.95,a.r)*smoothstep(0.,.045,up)*(1.-.35*gale*smoothstep(.45,.9,up)));
  }
  // Ice in the air bends the light: a ring around the sun, and a second sun on
  // either side of it.
  if(rare.x>0.){
    float away=acos(clamp(dot(ray,key),-1.,1.))*57.2958, ring=exp(-pow((away-22.)/.75,2.))+.22*smoothstep(22.,23.,away)*exp(-(away-22.)/6.);
    float beside=exp(-pow((rise-asin(key.y))*57.2958/1.3,2.))*exp(-pow((away-22.6)/1.2,2.)), pillar=exp(-pow(atan(ray.x*key.z-ray.z*key.x,ray.x*key.x+ray.z*key.z)*57.2958/.8,2.))*exp(-away/9.);
    vec3 tint=mix(vec3(1.15,.92,.68),vec3(.80,.94,1.15),smoothstep(21.4,23.,away));
    color+=rare.x*dayPart()*sunColor*tint*(.085*ring+.62*beside+.20*pillar*low);
  }
  float gap=gapAt(az,rise);
  if(gap>0.){
    float bars=smoothstep(.50,.70,textureLod(ripple,vec2(az*7./tau-beam.w*.0009,rise*13.+.2),0.).r+.25*smoothstep(.02,.10,rise));
    vec3 open_=sunColor*mix(vec3(1.02,.93,.76)*1.02,vec3(1.,.66,.46)*.72,smoothstep(.005,.085,rise))+daylight.horizon*.22;
    color=mix(color,mix(open_,open_*vec3(.50,.44,.50),.75*bars),.92*gap);
  }
  // The sky is dark as well, but for where it opens.
  float open=max(gap,opening(az,rise,toward)), bright=dot(color,vec3(.25,.62,.13));
  color*=mix(mix(.46,.84,smoothstep(.25,1.1,bright)),1.12,open);
  if(bolt.y>0. && rise>-.03 && rise<.62){
    // The bolt itself, with one branch.
    float at=bolt.x+.050*(textureLod(ripple,vec2(bolt.z*.137,rise*1.1),0.).r-.5)+.020*(textureLod(ripple,vec2(bolt.z*.071,rise*5.),0.).g-.5);
    float off=abs(az-at), other=abs(az-at-(.40-rise)*.38*step(rise,.40)-.012*(textureLod(ripple,vec2(bolt.z*.21,rise*6.),0.).b-.5));
    color+=vec3(.92,.94,1.25)*bolt.y*(.0030/(off+.0006)*smoothstep(.030,.0,off)+.0011/(other+.0008)*smoothstep(.02,0.,other)*step(rise,.40)*smoothstep(.20,.34,rise))*1.6*smoothstep(.62,.40,rise);
  }
  vec4 cloud=mist(az,rise,1.);
  cloud.rgb*=mix(.45,1.,open);
  color=mix(color,cloud.rgb,cloud.a*.8);
  color=mix(color,falling()*1.15,.80*rainAt(az,rise));
  vec4 fog=fogSea(ray,0.);
  color=mix(color,fog.rgb,fog.a);
  // With the sun low they stand up from behind the ridges.
  return color+shafts(az,rise,60000.)*mix(.75,1.9,low);
}
// The wind tears snow off the heights and carries it along in banners. Where the
// skyline is, a small picture tells for every direction.
float banners(float az,float rise){
  float wind=act.x;
  if(rise<.05 || rise>.52)return 0.;
  float lat=downwind.x*cos(az)+downwind.y*sin(az), along=smoothstep(.03,.34,abs(lat)); lat=(lat<0. ? -1. : 1.)*max(.40,abs(lat));
  // Looking along the wind one sees none: there they turn from one side to the other.
  if(along<=0.)return 0.;
  float reach=mix(.080,.23,wind), run=beam.w*.022*lat, sum=0.;
  // It rolls as it goes, in large waves and small ones.
  float roll=.030*(textureLod(ripple,vec2(az*9./tau-run*.6,rise*1.2+beam.w*.003),1.).g-.5)+.011*(textureLod(ripple,vec2(az*31./tau-run*2.2,rise*4.),1.).r-.5);
  float powder=textureLod(ripple,vec2(az*195./tau-run*9.,rise*47.),0.).b;
  for(int i=0;i<12;i++){
    float d=(float(i)+powder)/12., from=az-lat*reach*d;
    vec3 line=textureLod(skyline,vec2(from/tau+.5,.5),0.).rgb;
    float top=line.r*.471239-.034907, wide=.0032+.020*d*(.6+wind), off=rise-top-.034*d-roll*(.3+2.*d);
    // It does not come from everywhere at once.
    float source=smoothstep(.40,.66,textureLod(ripple,vec2(from*2.1,beam.w*.006),1.).b+.14*wind);
    sum+=line.g*source*smoothstep(.10,.17,top)*exp(-off*off/(wide*wide))*(1.-d)*(1.-.5*d);
  }
  // Combed by the wind into long threads.
  float y=rise-roll*2.-lat*sin(az)*.16, threads=.55*textureLod(ripple,vec2(az*8./tau-run*1.1,y*11.),1.).r+.45*textureLod(ripple,vec2(az*21./tau-run*2.6,y*25.),1.).g;
  return along*clamp(sum*.62*mix(.42,1.15,smoothstep(.34,.62,threads))*mix(.55,1.,smoothstep(.15,.5,wind)),0.,.92);
}
// An avalanche: a cloud of snow that grows on its way down.
float avalanche(float az,float rise){
  if(slide.z<0.)return 0.;
  float f=(slide.y-rise)/slideFall, part=slide.z, head=1.12*part*(1.6-.6*part);
  if(f<-.15 || f>1.2)return 0.;
  vec3 b=textureLod(ripple,vec2(az*44./tau,rise*7.+seconds*.030),0.).rgb-.5, c=textureLod(ripple,vec2(az*132./tau-seconds*.01,rise*21.+seconds*.06),0.).rgb-.5;
  float x=az-slide.x-slide.w*f+.016*b.r, wide=.006+.050*max(0.,f)*(.45+.55*part);
  float body=1.-smoothstep(.35,1.15,abs(x)/wide+1.1*b.g+.7*c.g);
  return .95*body*smoothstep(head+.03,head-.06,f+.18*b.b+.06*c.r)*smoothstep(head-1.1,head-.35,f)*(1.-smoothstep(.72,1.,part));
}
// Where the swell meets rock it goes up as spray. Which way, how high, and how
// tall it gets.
const vec4 rocks[${rocks.length}]=vec4[${rocks.length}](${rocks.map(([az, rise, high, wide]) => `vec4(${[az * Math.PI / 180, rise * Math.PI / 180, high, wide].map(n => n.toFixed(5)).join()})`).join()});
float spray(float az,float rise){
  float sum=0.;
  if(rise>.06 || rise<-.12)return 0.;
  for(int i=0;i<${rocks.length};i++){
    vec4 c=rocks[i];
    float x=(az-c.x)/c.w, y=(rise-c.y)/c.z;
    if(abs(x)>1.9 || y<-.25 || y>1.5)continue;
    float own=fract(float(i)*.618), t=fract(seconds/(7.5+4.*own)+own), up=1.15*sqrt(t)*(1.-t)*2.1*act.w*act.w*(.7+.6*own);
    float leanTo=(downwind.x*cos(az)+downwind.y*sin(az))*act.x;
    vec3 n=textureLod(ripple,vec2(x*.16-leanTo*y*.25+own,y*.16-t*.35+own*3.),0.).rgb, m=textureLod(ripple,vec2(x*.55-leanTo*y*.7,y*.5-t*.9+own),0.).rgb;
    float xx=x-leanTo*max(0.,y)*.9*t, top=up*(.35+1.3*n.r)*exp(-xx*xx*1.6)+.001;
    float body=exp(-xx*xx*1.4)*(1.-smoothstep(.0,1.,max(0.,y)/top+.9*(m.g-.45)));
    sum=max(sum,1.25*body*smoothstep(-.20,0.,y)*smoothstep(.25,.62,m.r+.35*body)*smoothstep(1.,.35,t)*smoothstep(0.,.05,t)*smoothstep(.02,.14,up));
    // It never quite stops to boil at its foot.
    sum=max(sum,.8*exp(-y*y*90.)*exp(-x*x*1.5)*smoothstep(.35,.7,m.r+.25*act.w));
  }
  return min(.95,sum);
}
void main(){
  vec3 ray=normalize(skyRay);
  float az=atan(ray.x,-ray.z), rise=asin(clamp(ray.y,-1.,1.));
  vec2 uv=vec2(az/tau+.5,(rise-landSpan.x)/(landSpan.y-landSpan.x));
  dx=dFdx(uv); dy=dFdy(uv);
  dx.x-=floor(dx.x+.5); dy.x-=floor(dy.x+.5);
  uv.y=clamp(uv.y,.002,.998);
  float horizon=-sqrt(2.*eyeHigh/round), soft=max(.0004,fwidth(ray.y)*.7), share=0.;
  vec3 color;
  // The land covers what is behind it, and the sea ends in a line of haze.
  float sea=1.-smoothstep(horizon-soft,horizon+soft,ray.y);
  // The picture was made from the brow of the hill, and the slope right below it is
  // only a smear. While the camera comes up it looks down there for a moment. So
  // the woods of the western slope go on there, and sink into mist.
  float below=-.146-rise, more=0.;
  vec3 land=uv.y<.99 && below<.030 ? landAt(uv,ray,share) : vec3(0.);
  if(below>0.){
    // Back and forth over one piece of forest, and larger the nearer it is.
    // The same number of times all around at every height, or else it is drawn out sideways.
    vec2 q=vec2(az*8./tau,log(1.+2.5*below)/2.5/.074), fold=abs(fract(q*.5)*2.-1.);
    vec2 from=vec2((mix(-1.95,-1.33,fold.x))/tau+.5,(mix(-.098,-.036,fold.y)-landSpan.x)/(landSpan.y-landSpan.x));
    float turned=az+1.1*textureLod(ripple,vec2(az*6./tau,rise*3.),2.).r;
    vec3 wood=landAt(from,vec3(sin(turned),-.13,-cos(turned)),more);
    land=mix(land,wood,smoothstep(0.,.030,below));
    share=max(share,smoothstep(0.,.012,below));
    float wisps=textureLod(ripple,vec2(az*11./tau+beam.w*.004,rise*5.),1.).g;
    vec3 vale=(daylight.ambient*.16+daylight.horizon*.24+daylight.direct*.05)*mix(.72,1.3,textureLod(ripple,vec2(az*7./tau+beam.w*.006,rise*3.2),1.).r);
    land=mix(land,vale,clamp(smoothstep(.0,.19,below+.14*(wisps-.5))*.94,0.,1.));
  }
  if(share>.995)color=land;
  else{
    vec3 behind=vec3(0.);
    if(sea>0.)behind+=sea*seaAt(uv,ray);
    if(sea<1.)behind+=(1.-sea)*heavens(ray,az);
    color=mix(behind,land,share);
  }
  float snow=max(banners(az,rise),avalanche(az,rise)), foam=spray(az,rise);
  if(snow>0. || foam>0.){
    vec3 key=keyLight();
    float toward=max(0.,dot(ray,key)), shaft=shaftOn(az,rise), lightHere=max(mix(.55,.20,act.y),max(shaft,act.y<.9 ? lightOn(az,rise,16000.) : 0.));
    vec3 lit=mix(daylight.direct,sunColor,shaft)*lightHere*(.50+1.5*pow(toward,4.))+daylight.ambient*.72+daylight.horizon*.10;
    color=mix(color,lit*vec3(.97,.985,1.),snow);
    color=mix(color,lit*vec3(.90,.97,.96),foam);
  }
  color+=rainbow(ray)+column(az,rise);
  color=painted(color);
  gl_FragColor=vec4(color,1.);
  #include <colorspace_fragment>
}`;

const summerLeaf = new T.Vector3(1.06, 1.27, .44);

// The far land is painted into a picture of its own, for it costs a lot. Each frame
// paints only a part of it. While the camera moves it is smaller than the screen. Once
// it holds still the picture is as fine as the screen, and only takes more frames. The sky in the scene then shows the last whole picture, turned to
// where the camera looks by now.
const margin = 1.08, usual = .8, least = .34, halves = 2, mostParts = 8;
class Picture {
  readonly view = new T.Matrix4();
  // How much of the target is painted.
  readonly part = new T.Vector2(1, 1);
  // Nothing is painted below this height, from -1 to 1. The near land covers it.
  foot = -1;
  constructor(readonly target = new T.WebGLRenderTarget(1, 1, { depthBuffer: false, generateMipmaps: false })) { target.texture.colorSpace = T.SRGBColorSpace; }
}

export class Vista {
  readonly mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  readonly painting: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  // Seconds that the storm is ahead of the clock. The test page moves it.
  ahead = 0;
  drama: Drama;
  // How large the picture is against the screen. It shrinks on a slow device.
  detail = usual;
  private readonly uniforms;
  private readonly pane = { picture: { value: null as T.Texture | null }, seen: { value: new T.Matrix4() }, part: { value: new T.Vector2() } };
  private shown = new Picture();
  private next = new Picture();
  private done = halves;
  // In how many parts it is painted, and when the latest one was.
  private parts = halves;
  private latest = NaN;
  // The moment that it shows.
  private moment = NaN;
  private lit = false;
  private readonly looked = new T.Quaternion();
  private zoom = 0;
  private fresh = false;
  private readonly size = new T.Vector2();
  private readonly eye = new T.PerspectiveCamera();
  private readonly easel = new T.Scene();
  private readonly calm = matchMedia("(prefers-reduced-motion: reduce)");
  private constructor([tone, shape, when, cloudA, cloudB, coast, skyline]: T.Texture[]) {
    const of = (value: T.Texture) => ({ value });
    skyline.generateMipmaps = coast.generateMipmaps = false;
    skyline.minFilter = coast.minFilter = T.LinearFilter;
    this.drama = dramaAt(0);
    this.uniforms = { daylight: dayNight.uniform, tone: of(tone), shape: of(shape), when: of(when), cloudA: of(cloudA), cloudB: of(cloudB), coast: of(coast), skyline: of(skyline), ripple: of(noiseTile()),
      hour: { value: 12 }, seconds: { value: 0 }, haze: { value: 0 }, leafLight: { value: new T.Vector3() }, varnish: { value: 0 },
      act: { value: new T.Vector4() }, storming: { value: new T.Vector4() }, beam: { value: new T.Vector4() }, bolt: { value: new T.Vector3() }, slide: { value: new T.Vector4() }, slideFall: { value: 1 }, land: { value: new T.Vector4() }, rare: { value: new T.Vector2() }, sunColor: { value: new T.Color() } };
    const sphere = new T.SphereGeometry(1, 48, 24), sky = (uniforms: Record<string, T.IUniform>, fragmentShader: string) => {
      const mesh = new T.Mesh(sphere, new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, uniforms, fragmentShader,
        vertexShader: `varying vec3 skyRay;
        void main(){skyRay=position; vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
          gl_Position=clip.xyww;}` }));
      mesh.frustumCulled = false;
      return mesh;
    };
    this.painting = sky(this.uniforms, fragment);
    this.painting.material.depthTest = false;
    this.easel.add(this.painting);
    this.mesh = sky(this.pane, `varying vec3 skyRay; uniform sampler2D picture; uniform mat4 seen; uniform vec2 part;
      // A curve through four pixels each way, and not a line between two. What is near
      // stays crisp when the smaller picture is drawn larger. The corners hardly count.
      vec3 drawn(vec2 uv){
        vec2 size=vec2(textureSize(picture,0)), p=uv*size, mid=floor(p-.5)+.5, f=p-mid, last=part-.5/size;
        vec2 a=f*(-.5+f*(1.-.5*f)), b=1.+f*f*(-2.5+1.5*f), c=f*(.5+f*(2.-1.5*f)), d=f*f*(-.5+.5*f), both=b+c;
        vec2 near=(mid-1.)/size, at=(mid+c/both)/size, far=min((mid+2.)/size,last);
        vec4 sum=vec4(texture2D(picture,vec2(at.x,near.y)).rgb,1.)*both.x*a.y+vec4(texture2D(picture,vec2(near.x,at.y)).rgb,1.)*a.x*both.y
          +vec4(texture2D(picture,at).rgb,1.)*both.x*both.y+vec4(texture2D(picture,vec2(far.x,at.y)).rgb,1.)*d.x*both.y+vec4(texture2D(picture,vec2(at.x,far.y)).rgb,1.)*both.x*d.y;
        return max(vec3(0.),sum.rgb/sum.a);
      }
      void main(){vec4 at=seen*vec4(skyRay,1.); vec2 uv=clamp(at.xy/max(at.w,1e-4)*.5+.5,.002,.998)*part;
        gl_FragColor=vec4(drawn(uv),1.);
        #include <colorspace_fragment>
      }`);
    this.mesh.name = "Vista";
    this.mesh.renderOrder = 100;
  }
  static async load() {
    return new Vista(await Promise.all([load(toneURL, true), load(shapeURL), load(whenURL), load(cloudAURL), load(cloudBURL), load(coastURL), load(skylineURL)]));
  }
  // The storm goes on by the clock alone, or else with this fight.
  fight?: Fight;
  private storm?: WaveStorm;
  private then = NaN;
  private told = NaN;
  // What the meadow gets of it, a little later than the far land, and the thunder.
  reach(seconds: number, sky: Sky, seen = 1) {
    const { drama, storm, pace } = this, now = seconds + this.ahead;
    const late = storm ? { ...drama } : dramaAt(now - 1.6, false, now - 1.6, this.story), thunder = storm ? storm.thunder : thunderBetween(this.told, now, this.story);
    this.told = now;
    if (!storm) late.wind = windAt(late.wind, pace);
    onMeadow(late, sky, seen);
    return { flash: .8 * drama.flash, thunder };
  }
  // How fast the air goes by also depends on the hour and the season, and on
  // `haste`, which the test page sets. So its way is added up, and never jumps.
  haste = 1;
  pace = 1;
  private blown = 0;
  // The season, and which of its weathers is told now.
  season: SeasonName = "summer";
  get story() { return this.fight?.story ?? storyOf(this.season, dayNight.hour); }
  // A change of season goes out from the fighter, and comes to the far land last.
  private readonly dress = new T.Vector3();
  private dressed = false;
  private turn(dt: number) {
    const { dress, season } = this, near = this.dressed ? -Math.expm1(-.9 * dt) : 1;
    this.dressed = true;
    for (const [part, name] of [["x", "spring"], ["y", "autumn"], ["z", "winter"]] as const) {
      const wanted = Number(season === name);
      dress[part] += (wanted - dress[part]) * near;
      if (Math.abs(dress[part] - wanted) < .004) dress[part] = wanted;
    }
  }
  // All of it at once, for a land that is laid out anew.
  settle(season: SeasonName) { this.season = season; this.dressed = false; }
  follow(seconds: number) {
    const was = this.drama.carried, dt = T.MathUtils.clamp(seconds - this.then || 0, 0, .25);
    this.then = seconds;
    this.turn(dt);
    this.storm = this.fight && (this.storm ?? new WaveStorm());
    const now = this.fight && this.storm ? this.storm.step(dt, this.fight, this.calm.matches, this.story) : dramaAt(seconds + this.ahead, this.calm.matches, undefined, this.story), way = now.carried - was;
    this.pace = this.haste * paceOf(dayNight.hour, year.look.value.x, year.look.value.y, winter.cover.value);
    if (way > 0 && way < 20) this.blown += way * this.pace;
    now.wind = windAt(now.wind, this.pace);
    return this.drama = now;
  }
  // All of it once, before anybody looks, so that nothing has to be built or sent
  // to the graphics card then.
  async ready(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera) {
    const was = renderer.getRenderTarget();
    renderer.setRenderTarget(this.next.target);
    const built = renderer.compileAsync(this.easel, camera);
    renderer.setRenderTarget(was);
    await built;
    // Three keeps quiet about a shader that a graphics card refuses.
    const gl = renderer.getContext();
    for (const { program } of renderer.info.programs ?? []) if (gl.isProgram(program) && !gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const error = new Error(gl.getProgramInfoLog(program) || "A shader doesn't link");
      error.name = "ShaderError";
      throw error;
    }
    this.update(0);
    do this.paint(renderer, camera); while (this.done < this.parts);
    this.fresh = false;
    this.done = this.parts;
  }
  // The view has gone down. The next one starts with a new picture.
  rest() { this.fresh = false; this.done = this.parts; }
  paint(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera, foot = -1) {
    const { size, eye, pane } = this, moment = this.uniforms.seconds.value + this.ahead;
    // While the camera turns, all of a smaller picture is painted each time. It costs
    // the same, and nothing at the edges comes too late.
    const moving = this.looked.angleTo(camera.quaternion) > .012 || Math.abs(camera.zoom - this.zoom) > .004 || foot < this.shown.foot + .02;
    this.zoom = camera.zoom;
    this.looked.copy(camera.quaternion);
    const lit = this.drama.flash > .01 || this.lit;
    this.lit = this.drama.flash > .01;
    // After a jump nothing of the old picture is of use, and a flash waits for none.
    if (Math.abs(moment - this.latest) > .25 || lit || moving && this.parts > halves) this.rest();
    this.latest = moment;
    if (this.done >= this.parts) {
      const { next } = this;
      renderer.getDrawingBufferSize(size);
      const wide = size.x, high = size.y, still = !moving && !lit && this.fresh, share = still ? 1 : (moving ? .72 : 1) * this.detail;
      // Each part costs as much as before.
      this.parts = still ? Math.min(mostParts, Math.ceil(halves / this.detail ** 2)) : halves;
      if (next.target.width !== wide || next.target.height !== high) next.target.setSize(wide, high);
      next.part.set(Math.round(wide * share) / wide, Math.round(high * share) / high);
      camera.updateMatrixWorld();
      eye.copy(camera);
      const tall = Math.tan(camera.fov * Math.PI / 360) * margin / camera.zoom;
      eye.zoom = 1;
      eye.fov = Math.atan(tall) * 360 / Math.PI;
      eye.updateProjectionMatrix();
      next.view.extractRotation(eye.matrixWorldInverse).premultiply(eye.projectionMatrix);
      // A little more than one sees now, as the land may sink before the next picture.
      next.foot = Math.max(-1, foot - .10);
      this.done = 0;
    }
    const was = renderer.getRenderTarget(), clears = renderer.autoClear;
    renderer.autoClear = false;
    do {
      const { next: { target, part, foot: low } } = this, wide = Math.round(target.width * part.x), high = Math.round(target.height * part.y), from = Math.round(wide * this.done / this.parts), to = Math.round(wide * ++this.done / this.parts);
      target.viewport.set(0, 0, wide, high);
      const bottom = T.MathUtils.clamp(Math.floor(high * (low / margin * .5 + .5)), 0, high - 1);
      target.scissor.set(from, bottom, to - from, high - bottom);
      target.scissorTest = true;
      renderer.setRenderTarget(target);
      renderer.render(this.easel, eye);
      // Lightning would leave a seam between two halves.
    } while ((!this.fresh || lit || moving) && this.done < this.parts);
    renderer.setRenderTarget(was);
    renderer.autoClear = clears;
    if (this.done < this.parts) return;
    [this.shown, this.next] = [this.next, this.shown];
    this.fresh = true;
    pane.picture.value = this.shown.target.texture;
    pane.seen.value.copy(this.shown.view);
    pane.part.value.copy(this.shown.part);
  }
  // A frame took this many milliseconds while the view was up. When most of them
  // come late, the picture gets smaller.
  private readonly late: number[] = [];
  timed(ms: number) {
    const { late } = this;
    late.push(ms);
    if (late.length < 90) return;
    const middle = late.sort((a, b) => a - b)[45];
    late.length = 0;
    if (middle > 21) this.detail = Math.max(least, this.detail * .86);
  }
  update(seconds: number) {
    // All parts of a picture show the same moment, or the clouds would have moved on
    // between them. Only a flash, or a jump in time, doesn't wait.
    if (this.fresh && this.done < this.parts && !this.lit && this.drama.flash <= .01 && Math.abs(seconds - this.moment) < .25) return;
    this.moment = seconds;
    const { hour, haze, seconds: clock, leafLight, varnish, act, storming, beam, bolt, slide, slideFall, sunColor, land, rare } = this.uniforms, { drama } = this, { left, uniform: { value: light } } = dayNight;
    hour.value = dayNight.hour;
    // Small numbers keep the noise smooth on a phone.
    clock.value = seconds % 7200;
    act.value.set(drama.wind, drama.cover, drama.rain, drama.swell);
    storming.value.set(drama.front, drama.strength, drama.steam, drama.bow * (1 - light.twilight * .3));
    beam.value.set(drama.beamAt, drama.beamUp, drama.beam, this.blown % 20000);
    bolt.value.set(drama.bolt.az, drama.bolt.light, drama.bolt.seed);
    slide.value.set(drama.slide.az, drama.slide.rise, drama.slide.part, drama.slide.drift);
    slideFall.value = drama.slide.fall;
    const { dress } = this, dark = 1 - T.MathUtils.smoothstep(light.solar.y, -.18, -.06);
    land.value.set(dress.x, dress.y, dress.z, drama.sea);
    rare.value.set(drama.glitter * dress.z, dress.z * dark * (1 - T.MathUtils.smoothstep(drama.cover, .2, .7)));
    sunColor.value.setRGB(light.direct.r / Math.max(.05, left.direct.r), light.direct.g / Math.max(.05, left.direct.g), light.direct.b / Math.max(.05, left.direct.b));
    leafLight.value.copy(summerLeaf);
    varnish.value = Math.max(dress.y, .7 * light.twilight);
    // Clear at noon, and deep in the evening and the morning.
    // Snow that falls takes most of the sight.
    const clear = T.MathUtils.lerp(25000, 15000, T.MathUtils.smoothstep(dayNight.fog.density, .0025, .011));
    haze.value = 1 / T.MathUtils.lerp(clear * (1 + .25 * dress.z), 6500, dress.z * drama.rain);
  }
}
