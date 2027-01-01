import * as T from "three";
import { dayNight, daylightShader, skyShader } from "../dayNight";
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
uniform sampler2D tone,shape,when,cloudA,cloudB,ripple;
uniform float hour,seconds,haze;
varying vec3 skyRay;
const float eyeHigh=640., round=7.3e6, tau=6.2831853;
const vec2 landSpan=vec2(${(-15 * Math.PI / 180).toFixed(6)},${(25 * Math.PI / 180).toFixed(6)}), cloudSpan=vec2(${(-Math.PI / 180).toFixed(6)},${(30 * Math.PI / 180).toFixed(6)});
// What the sun gives beyond the hours at which it shines on the meadow: it
// reaches the summits first and leaves them last.
float dayPart(){return smoothstep(-.10,.05,daylight.solar.y);}
vec2 dx,dy;
vec4 around(sampler2D map,vec2 uv,float across){return textureGrad(map,uv,dx*vec2(1.,across),dy*vec2(1.,across));}
// Nothing far away is sharp. The eye rests on what is near, and a painter lets
// the rest go: soft edges, in dabs rather than in points.
vec3 softly(sampler2D map,vec2 uv,float wide){
  const vec2 texel=1./vec2(6144.,640.);
  float across=max(wide,length(dx/texel)*.9), lod=max(0.,log2(across));
  vec2 a=texel*across*vec2(.62,.22), b=texel*across*vec2(-.22,.62);
  return .25*(textureLod(map,uv+a,lod).rgb+textureLod(map,uv-a,lod).rgb+textureLod(map,uv+b,lod).rgb+textureLod(map,uv-b,lod).rgb);
}
float softness(float far){return clamp(log2(far/5000.),0.,2.8);}
// Shadows of clouds that drift over land and sea.
float shadeAt(vec2 p){
  vec2 q=p/15000.+seconds*vec2(.00045,-.00018);
  float n=textureLod(ripple,q,1.5).r+.5*(textureLod(ripple,q*2.7+.3,1.5).g-.5);
  return 1.-.90*smoothstep(.40,.55,n);
}
// The eye of the painter: two places that the sun always finds, the great
// summit and the needles by the bay.
float chosen(float az,float rise){
  vec2 peak=(vec2(az,rise)-vec2(-.345,.235))/vec2(.15,.13), crag=(vec2(az,rise)-vec2(.209,.0))/vec2(.07,.05);
  // And behind the fighter, the broad wall of the second mountain.
  vec2 wall=(vec2(az,rise)-vec2(-1.42,.20))/vec2(.17,.12);
  return max(max(exp(-dot(peak,peak)),.9*exp(-dot(crag,crag))),.9*exp(-dot(wall,wall)));
}
// Warm where it is light, cool where it is dark, and far apart.
vec3 painted(vec3 c){
  float y=dot(c,vec3(.25,.62,.13)), day=dayPart();
  c*=mix(vec3(1.),mix(vec3(.91,.93,1.09),vec3(1.14,.98,.80),smoothstep(.04,.62,y)),.35+.65*day);
  c*=mix(.66,1.16,smoothstep(0.,mix(.16,.50,day),y))*mix(1.35,1.,day);
  // What is brightest keeps its color.
  c/=1.+.62*max(0.,y-.42);
  // Old varnish: blue leans to a grayer green, above all where it is strong.
  float blue=max(0.,c.b-max(c.r,c.g));
  c+=blue*vec3(.16,.10,-.42)*(.4+.6*day);
  // And yellow to gold.
  c.g-=.25*max(0.,min(c.r,c.g)-c.b)*smoothstep(.15,.6,y);
  return max(vec3(0.),mix(vec3(dot(c,vec3(.25,.62,.13))),c,1.08));
}
// Two storms stand over the land, one of them beyond the bay.
float storm(float az){
  float a=az-.60, b=az+1.75;
  a-=tau*floor(a/tau+.5); b-=tau*floor(b/tau+.5);
  a+=.22*(textureLod(ripple,vec2(az*.35,seconds*.0008),0.).r-.5);
  return max(exp(-a*a*6.5),.85*exp(-b*b*9.));
}
// Rain hangs from them in curtains.
float rainAt(float az,float rise){
  float s=storm(az), n=.68*textureLod(ripple,vec2(az*.9+rise*.34+seconds*.0009,rise*.10),1.5).r+.32*textureLod(ripple,vec2(az*3.6+rise*1.36+seconds*.003,rise*.22),1.5).g;
  return s*smoothstep(.30,.74,n)*smoothstep(-.06,.02,rise)*(1.-smoothstep(.16,.34,rise));
}
vec3 gloom(){return daylight.ambient*.20+daylight.horizon*.07+daylight.direct*.022;}
vec3 keyLight(){return dayPart()>.4 ? normalize(vec3(daylight.solar.x,max(daylight.solar.y,-.02),daylight.solar.z)) : daylight.direction;}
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
  return daylight.direct*beam*much*mix(.50,.62,low)*max(.30*(1.-dayPart()),smoothstep(.015,.11,daylight.solar.y));
}
// Banks of cloud hang before the summits, and mist lies on the low land when the
// sun is low. Light, and how much is hidden.
vec4 mist(float az,float rise,float reached){
  float high=eyeHigh+13000.*tan(rise), turn=az/tau;
  vec2 warp=textureLod(ripple,vec2(turn*3.+seconds*.00035,high/9000.),0.).rg-.5;
  vec2 q=vec2(turn*6.+seconds*.0007,high/3600.)+warp*.13;
  float n=.60*textureLod(ripple,q,0.).r+.28*textureLod(ripple,q*vec2(3.,2.6)+warp*.4-seconds*vec2(.0013,0.),0.).g+.12*textureLod(ripple,q*vec2(8.,7.)+warp,0.).b;
  float over=.60*textureLod(ripple,q+vec2(0.,.045),0.).r+.28*textureLod(ripple,(q+vec2(0.,.045))*vec2(3.,2.6)+warp*.4-seconds*vec2(.0013,0.),0.).g+.12*n;
  float a=(high-2150.-900.*(textureLod(ripple,vec2(turn*2.+.3,.21),0.).g-.5))/(780.+900.*smoothstep(.5,.7,warp.y+.5)), b=(high-420.)/330., low=1.-smoothstep(.10,.55,daylight.solar.y);
  float much=smoothstep(.49,.66,n)*exp(-a*a)*.92;
  much=max(much,smoothstep(.40,.62,n)*exp(-b*b)*mix(.25,.85,low));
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
// Vapor lies in the air in drifts, thicker here than there.
float vapor(float az,float rise){return .68+.64*smoothstep(.30,.70,textureLod(ripple,vec2(az*.55+seconds*.0004,rise*2.1+.1*sin(az*3.)),2.).g);}
vec3 landAt(vec2 uv,vec3 ray,out float share){
  // How far it is decides how soft it is. At the skyline that is known from below.
  float soft=softness(1000.*pow(50.,max(around(when,uv,1.).b,textureLod(when,uv-vec2(0.,.010),0.).b)));
  uv+=(textureLod(ripple,uv*vec2(150.,15.),0.).rg-.5)*soft*vec2(1.5,1.1)/vec2(6144.,640.);
  vec3 a=softly(tone,uv,soft), b=softly(shape,uv,soft), c=softly(when,uv,min(soft,1.5));
  share=smoothstep(.05,.95,b.b);
  // The blue of no stone or leaf marks the rivers.
  float wet=smoothstep(.10,.34,a.b-a.r);
  a.b=min(a.b,1.2*max(a.r,a.g));
  a=mix(a,vec3(.03,.05,.05),wet);
  vec2 lean=b.rg*2.-1.;
  vec3 n=normalize(vec3(lean.x,sqrt(max(.0,1.-dot(lean,lean))),-lean.y));
  float far=1000.*pow(50.,c.b), high=max(0.,eyeHigh+far*ray.y);
  vec2 p=ray.xz*far;
  float from=5.6+c.r*6.4, until=12.+c.g*6.4;
  float shone=smoothstep(from-.10,from+.14,hour)*(1.-smoothstep(until-.14,until+.10,hour));
  // A mountain's shadow fills the air before it as well. Only where the sun
  // comes over the ridge are there beams, and glowing mist. The moon has no such
  // hours of its own.
  vec2 wide=textureLod(when,uv,4.).rg*6.4+vec2(5.6,12.);
  float reached=mix(1.,smoothstep(wide.x-.15,wide.x+.35,hour)*(1.-smoothstep(wide.y-.35,wide.y+.15,hour)),smoothstep(-.06,.02,daylight.solar.y));
  float sun=max(0.,dot(n,daylight.solar))*shone*dayPart(), az=atan(ray.x,-ray.z), rise=asin(ray.y);
  sun*=max(shadeAt(p)*(1.-.75*storm(az)),chosen(az,rise));
  float moon=max(0.,dot(n,daylight.direction))*(1.-dayPart());
  // Just before the sun comes and after it has gone, the heights glow.
  float glow=daylight.twilight*smoothstep(1100.,3600.,high)*(.35+.65*max(0.,dot(normalize(n.xz+1e-4),normalize(daylight.solar.xz))))*(1.-smoothstep(.10,.30,daylight.solar.y))*smoothstep(-.16,-.02,daylight.solar.y);
  vec3 sky=daylight.ambient*(.55+.45*n.y)+.10*daylight.horizon*(1.-n.y);
  vec3 bounce=daylight.direct*dayPart()*.055*(1.-.5*n.y);
  // Falling water never stands still.
  float falls=smoothstep(.62,.80,min(a.r,a.b))*(1.-smoothstep(1900.,2300.,high));
  // Spray hides them here and there.
  float whole=falls;
  falls*=.35+.65*smoothstep(.35,.6,textureLod(ripple,vec2(az*31.,high/900.),1.).g);
  a*=1.-.6*(whole-falls);
  a*=1.+falls*(.9*textureLod(ripple,vec2(az*19.,high/420.+seconds*.055),0.).b-.25);
  vec3 lit=a*(daylight.direct*(sun*1.62+moon*2.1)*mix(vec3(1.),vec3(1.10,1.,.84),dayPart())+sky*.80+bounce+glow*vec3(1.10,.40,.30)*.95+falls*daylight.ambient*.9);
  vec3 mirrored=skyLight(normalize(vec3(ray.x,.10+.10*a.g,ray.z)));
  lit=mix(lit,mirrored*.80+daylight.direct*.35*pow(max(0.,dot(normalize(vec3(ray.x,0.,ray.z)),normalize(vec3(daylight.solar.x,0.,daylight.solar.z)))),10.)*dayPart(),wet);
  vec3 T=pow(through(far,high),vec3(vapor(az,rise)));
  // Mist gathers in the low land when the sun is low.
  float pool=.55*daylight.twilight*exp(-high/260.)*smoothstep(2200.,9000.,far)*(.6+.8*textureLod(ripple,p/9000.+seconds*vec2(.0006,0.),1.).b);
  T*=1.-min(.8,pool);
  lit=lit*T+air(ray,reached)*(1.-T);
  vec4 cloud=mist(az,rise,mix(.22,1.,reached));
  lit=mix(lit,cloud.rgb,cloud.a*smoothstep(8200.,12500.,far));
  lit=mix(lit,gloom()*1.25,.72*rainAt(az,rise)*smoothstep(7000.,15000.,far));
  return lit+shafts(az,rise,far)*reached;
}
vec3 seaAt(vec2 uv,vec3 ray){
  float s=max(-ray.y,.0135), far=round*(s-sqrt(max(0.,s*s-2.*eyeHigh/round)));
  vec2 p=ray.xz*far;
  vec3 a=around(tone,uv,1.).rgb;
  // Gusts roughen the water in lanes, and the swell crosses them.
  float foot=clamp(log2(max(1.,far/900.)),0.,6.);
  vec3 lanes=textureLod(ripple,vec2(p.x*.8+p.y*.35,p.y)/5200.+seconds*vec2(.0011,.0005),foot*.35).rgb;
  vec3 chop=textureLod(ripple,p/vec2(760.,520.)+seconds*vec2(.0045,-.0028),foot*.8).rgb;
  vec3 small=textureLod(ripple,p/vec2(150.,110.)-seconds*vec2(.011,.017),foot*.8+.6).rgb;
  float rough=.55+.9*smoothstep(.35,.65,lanes.r);
  vec2 slope=(.21*(chop.rg-.5)+.15*(small.gb-.5)*(1.-.10*foot))*rough;
  // Long swell rolls in. Each wave has a dark back, a front that the light
  // shines through, and a crest that breaks in places.
  float roll=(p.y*.82-p.x*.57)/mix(330.,900.,smoothstep(3000.,12000.,far))+2.6*(lanes.g-.5)+1.1*(chop.b-.5)+seconds*.075, wave=fract(roll);
  float near=exp(-far/11000.), front=smoothstep(.45,.93,wave)*(1.-smoothstep(.95,1.,wave)), breaks=smoothstep(.80,.95,wave)*(1.-smoothstep(.975,1.,wave))*smoothstep(.46,.60,.6*textureLod(ripple,p/vec2(1500.,1100.)+floor(roll)*.37+seconds*.0016,foot*.5).r+.4*small.g);
  slope+=normalize(vec2(-.57,.82))*(.16*front-.05)*near;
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
  float shade=shadeAt(p), day=dayPart();
  vec3 down=daylight.direct*max(.06,daylight.direction.y)*mix(.35,1.,shade)+daylight.ambient;
  vec3 deep=mix(vec3(.006,.040,.062),vec3(.010,.060,.078),lanes.g), shoal=vec3(.050,.330,.290);
  vec3 body=down*mix(deep,shoal,smoothstep(.01,.70,a.r))*(.55+.95*chop.r);
  body+=down*vec3(.012,.250,.205)*front*near*(.5+chop.g);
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
  // Crests break in the wind.
  float crest=smoothstep(.60,.72,.55*chop.r+.45*small.g)*smoothstep(.42,.62,lanes.r)*exp(-far/16000.);
  color=mix(color,down*.74,.8*crest);
  color=mix(color,down*.90,.92*breaks*min(1.,near*1.7));
  // Breakers come up to the beach one behind the other.
  float line=fract(a.r*5.5-seconds*.06+.9*(chop.r-.5));
  color=mix(color,down*.88,.85*smoothstep(.62,.9,line)*(1.-smoothstep(.93,1.,line))*smoothstep(.06,.22,a.r)*smoothstep(.36,.56,small.r*.5+chop.g*.5));
  // White water at the shore comes and goes.
  float wash=a.g*(.55+.45*sin(seconds*.55+chop.b*19.+p.x*.011));
  color=mix(color,down*.92,clamp(wash*2.3*(.6+.8*small.b),0.,.97));
  vec3 T=pow(through(far,60.),vec3(vapor(atan(ray.x,-ray.z),asin(ray.y))));
  float turn=atan(ray.x,-ray.z);
  color*=1.-.55*storm(turn)*(1.-.8*road);
  color=color*T+air(ray,1.)*(1.-T);
  color=mix(color,gloom()*1.25,.6*rainAt(turn,asin(ray.y))*smoothstep(7000.,16000.,far));
  return color+shafts(atan(ray.x,-ray.z),asin(ray.y),far)*.8;
}
// Heaped cloud: round above, with creases between.
float heap(vec2 q){
  vec2 bend=textureLod(ripple,q*.05,0.).gb-.5; q+=bend*.9;
  vec3 a=textureLod(ripple,q*.075,0.).rgb, b=textureLod(ripple,q*.19+.3,0.).rgb, c=textureLod(ripple,q*.47+.6,0.).rgb;
  return .46*a.r+.30*(1.-abs(2.*b.r-1.)*1.5)+.17*(1.-abs(2.*c.g-1.)*1.5)+.05*c.b;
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
  // Ice clouds, high and combed by the wind.
  if(ray.y>.02){
    vec2 q=ray.xz/(ray.y+.11);
    vec2 bend=textureLod(ripple,q*.045+seconds*.00006,0.).rg-.5;
    vec2 w=vec2(q.x*.75+q.y*.66,(q.y*.75-q.x*.66)*.28)+bend*.5;
    float comb=textureLod(ripple,w*vec2(.05,.34)+seconds*vec2(.00016,.00005),0.).b, where=textureLod(ripple,q*.038+.37-seconds*.00005,0.).r;
    float ice=smoothstep(.40,.86,comb+.55*(where-.42))*smoothstep(.03,.17,ray.y);
    color=mix(color,daylight.direct*(.24+.5*pow(toward,6.))+daylight.ambient*.75+daylight.horizon*.25,.62*ice);
  }
  // A heavy deck hangs over it all. It is dark, and burns at its edges.
  float gale=storm(az);
  color=mix(color,gloom()*1.7,.78*gale*smoothstep(-.01,.10,rise));
  if(ray.y>.035){
    vec2 q=ray.xz/(ray.y+.26)+seconds*vec2(.0011,-.0006), sunward=normalize(key.xz+1e-4)*.20;
    float more=.12*smoothstep(.16,.52,ray.y)-.03+.24*gale;
    float d=heap(q)+more, before=heap(q+sunward)+more;
    float deck=smoothstep(.47,.60,d)*smoothstep(mix(.10,.04,gale),mix(.27,.13,gale),ray.y), thick=smoothstep(.50,.72,d);
    // Each heap has a side to the sun and a side in shadow.
    float side=clamp(.50+4.2*(d-before),0.,1.);
    vec3 lit=daylight.direct*(1.-.72*thick)*(.12+.95*side*side)*(.55+1.2*pow(toward,5.))+(daylight.ambient*.55+daylight.zenith*.26)*(.55+.45*side)*(1.-.40*thick)+daylight.horizon*.13*low;
    // The heart of the storm is nearly black, and its rags are edged with gold.
    vec3 black=gloom()*mix(.50,1.9,side)+daylight.direct*.10*side*side+daylight.direct*pow(toward,3.)*.5*(1.-thick);
    lit=mix(lit,black,gale*thick);
    color=mix(color,lit,mix(.90,.97,gale)*deck);
  }
  float up=(rise-cloudSpan.x)/(cloudSpan.y-cloudSpan.x);
  if(up>0. && up<1.){
    vec2 uv=vec2(az/tau+.5+seconds*.0000045,up);
    // They swell and turn very slowly.
    vec2 boil=textureLod(ripple,uv*vec2(34.,4.2)+seconds*vec2(.0007,-.0011),0.).rg-.5;
    uv+=boil*vec2(.0009,.0085)*smoothstep(0.,.10,up);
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
  vec4 cloud=mist(az,rise,1.);
  color=mix(color,cloud.rgb,cloud.a*.8);
  color=mix(color,gloom()*1.15,.80*rainAt(az,rise));
  // With the sun low they stand up from behind the ridges.
  return color+shafts(az,rise,60000.)*mix(.75,1.9,low);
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
  vec3 land=uv.y<.99 ? landAt(uv,ray,share) : vec3(0.);
  if(share>.995)color=land;
  else{
    vec3 behind=vec3(0.);
    if(sea>0.)behind+=sea*seaAt(uv,ray);
    if(sea<1.)behind+=(1.-sea)*heavens(ray,az);
    color=mix(behind,land,share);
  }
  color=painted(color);
  gl_FragColor=vec4(color,1.);
  #include <colorspace_fragment>
}`;

export class Vista {
  readonly mesh: T.Mesh<T.BufferGeometry, T.ShaderMaterial>;
  private readonly uniforms;
  private constructor([tone, shape, when, cloudA, cloudB]: T.Texture[]) {
    const of = (value: T.Texture) => ({ value });
    this.uniforms = { daylight: dayNight.uniform, tone: of(tone), shape: of(shape), when: of(when), cloudA: of(cloudA), cloudB: of(cloudB), ripple: of(noiseTile()),
      hour: { value: 12 }, seconds: { value: 0 }, haze: { value: 0 } };
    this.mesh = new T.Mesh(new T.SphereGeometry(1, 48, 24), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, uniforms: this.uniforms, fragmentShader: fragment,
      vertexShader: `varying vec3 skyRay;
        void main(){skyRay=position; vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
          gl_Position=clip.xyww;}` }));
    this.mesh.name = "Vista";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 100;
  }
  static async load() {
    return new Vista(await Promise.all([load(toneURL, true), load(shapeURL), load(whenURL), load(cloudAURL), load(cloudBURL)]));
  }
  update(seconds: number) {
    const { hour, haze, seconds: clock } = this.uniforms;
    hour.value = dayNight.hour;
    clock.value = seconds;
    // Clear at noon, and deep in the evening and the morning.
    haze.value = 1 / T.MathUtils.lerp(25000, 15000, T.MathUtils.smoothstep(dayNight.fog.density, .0025, .011));
  }
}
