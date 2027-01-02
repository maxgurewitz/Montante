import { trial } from "./looks";
import { Vector3 } from "three";
import { hideUniforms } from "./cyclopsSurface";
import { enemyAtlas } from "./enemyAtlases";

// The skin of the beastfolk. As on the Minotaur and the jackal, what
// one sees up close is painted: a study of the animal from the front, the side
// and behind, laid on the body by folkStudy.ts, and the photographed skin of an
// old man, which has the pores, veins and creases of whatever is bare. The clay
// underneath only says which way it faces and how dark it is there.
type V = [number, number, number];
const plates: Record<string, Parameters<typeof enemyAtlas>[0]> = {
  hyena: "./creatures/hyena.webp", wolf: "./creatures/wolf.webp", goat: "./creatures/goat.webp",
  monkey: "./creatures/monkey.webp", crocodile: "./creatures/crocodile.webp",
};
// The average of each painting, row by row. What is painted lighter or darker
// than that shows on the skin, which keeps its own colour.
const means: Record<string, V[]> = {
  hyena: [[.146, .089, .056], [.162, .101, .064], [.159, .097, .063], [.157, .096, .061]],
  wolf: [[.095, .085, .079], [.105, .091, .083], [.124, .107, .101], [.105, .090, .083]],
  goat: [[.104, .082, .068], [.151, .098, .077], [.192, .107, .084], [.151, .100, .075]],
  monkey: [[.201, .121, .083], [.215, .146, .102], [.206, .144, .105], [.216, .147, .103]],
  crocodile: [[.098, .087, .069], [.097, .086, .065], [.077, .069, .055], [.073, .065, .052]],
};
export const folkUniforms = (species: string, row: number) => ({
  // A cherub has hardly a crease in his skin.
  folkAge: { value: species === "monkey" ? .22 : 1 },
  // The crocodile has just come out of the water.
  folkWet: { value: species === "crocodile" ? 1 : 0 },
  folkMean: { value: new Vector3(...means[species][row]) },
  humanPlate: enemyAtlas("./creatures/centipede.webp"), folkPlate: enemyAtlas(plates[species]), folkRow: { value: row }, hideRelief: hideUniforms().hideRelief,
});
// Which of its rows a part is painted in. A face is that of the old man.
export const studyRow = (kind: string) => kind === "head" || kind === "jaw" ? 0 : /arm/.test(kind) ? 2 : /thigh|shin|foot/.test(kind) ? 3 : 1;

export const folkMaterial = /* glsl */`
#ifdef FOLK_SPLAT
uniform sampler2D humanPlate, folkPlate, hideRelief;
uniform float folkRow, folkAge, folkWet;
uniform vec3 folkMean;
vec4 folkView(float column,vec2 uv){
  uv=clamp(uv,vec2(.01),vec2(.99));
  return texture2D(folkPlate,vec2((column+uv.x)/3.,1.-(folkRow+uv.y)*.25));
}
// The same without its hairs, for the relief.
vec3 folkSoft(float column,vec2 uv){
  uv=clamp(uv,vec2(.03),vec2(.97));
  return texture2D(folkPlate,vec2((column+uv.x)/3.,1.-(folkRow+uv.y)*.25),2.2).rgb;
}
vec2 folkFold(vec2 uv){return 1.-abs(mod(uv,2.)-1.);}
// The skin of a limb, and that of a forehead, without the light on them.
vec3 folkPores(vec2 at){return texture2D(humanPlate,vec2((1.24+folkFold(at).x*.47)/3.,1.-(2.37+folkFold(at).y*.42)*.25)).rgb/vec3(.46,.37,.27);}
vec3 folkCreases(vec3 p,vec3 w,float size,inout vec3 slope){
  p+=.05*size*sin(p.yzx*(2.6/size)+1.3*sin(p.zxy*(1.7/size)));
  vec3 a=texture2D(hideRelief,vec2(p.z,p.y)/size).rgb,b=texture2D(hideRelief,vec2(p.x,p.z)/size+.37).rgb,c=texture2D(hideRelief,vec2(p.x,p.y)/size+.71).rgb;
  vec2 da=2.*a.rg-1.,db=2.*b.rg-1.,dc=2.*c.rg-1.;
  slope+=w.x*vec3(0.,da.y,da.x)+w.y*vec3(db.x,0.,db.y)+w.z*vec3(dc.x,dc.y,0.);
  return vec3(w.x*a.b+w.y*b.b+w.z*c.b);
}
#endif
`;
export const folkLighting = /* glsl */`
  vec3 rest=normalize(restNormal), w=pow(abs(rest),vec3(4.));
  w/=w.x+w.y+w.z;
  float footprint=length(fwidth(surface)), near=1.-smoothstep(.002,.009,footprint);
  float horny=1.-smoothstep(.34,.42,roughness), wet=horny*(1.-smoothstep(.20,.24,roughness));
  // Creases, large and small.
  vec3 slope=vec3(0.),finer=vec3(0.);
  float open=folkCreases(surface,w,.30,slope).x;
  float pore=mix(.8,folkCreases(surface.zxy+3.1,w.zxy,.085,finer).x,near);
  slope=folkAge*(slope+.55*near*finer.yzx);
  open=mix(.70,open,folkAge);pore=mix(.86,pore,folkAge);
  vec3 skin=folkPores(surface.zy*2.1)*w.x+folkPores(surface.xz*2.1)*w.y+folkPores(surface.xy*2.1)*w.z;
  vec3 pigment=baseColor*mix(vec3(1.),clamp(skin,.45,1.7),mix(.35,.85,folkAge)*(1.-horny));
  float blotch=paintField(surface*7.+2.);
  pigment*=mix(vec3(.80,.76,.76),vec3(1.08,1.04,1.),blotch);
  pigment*=mix(1.,mix(.42,1.06,smoothstep(.12,.75,open))*mix(.72,1.08,smoothstep(.4,.9,pore)),1.-.7*horny);
  // The painting, seen from wherever this bit of skin faces.
  if(studySpot.w>.003){
    vec3 at=studySpot.xyz;
    float back=smoothstep(-.30,.30,rest.z), side=smoothstep(.42,.86,abs(rest.x));
    vec4 front=folkView(0.,at.xy), profile=folkView(1.,at.zy), rear=folkView(2.,vec2(1.-at.x,at.y));
    vec3 share=vec3((1.-side)*(1.-back),side,(1.-side)*back)*vec3(front.a,profile.a,rear.a)+1e-4;
    vec3 painted=(front.rgb*share.x+profile.rgb*share.y+rear.rgb*share.z)/(share.x+share.y+share.z);
    float sure=smoothstep(.15,.6,share.x+share.y+share.z)*studySpot.w;
    vec3 told=painted/folkMean;
    told=mix(vec3(dot(told,vec3(.35,.45,.2))),told,.45);
    pigment*=mix(vec3(1.),pow(clamp(told,.16,2.4),vec3(.72)),sure);
    // What is painted light stands out a little.
    float height=dot(folkSoft(0.,at.xy)*share.x+folkSoft(1.,at.zy)*share.y+folkSoft(2.,vec2(1.-at.x,at.y))*share.z,vec3(.3,.5,.2))/(share.x+share.y+share.z)*mix(.040,.012,folkWet)*sure;
    vec3 dx=dFdx(surface),dy=dFdy(surface),r1=cross(dy,rest),r2=cross(rest,dx);
    float det=dot(dx,r1);
    slope+=clamp(sign(det)*(dFdx(height)*r1+dFdy(height)*r2)/max(abs(det),1e-9),-.7,.7);
  }
  slope-=rest*dot(slope,rest);
  vec3 tilt=transpose(mat3(viewMatrix))*(mat3(modelViewMatrix)*slope)/length(modelViewMatrix[1].xyz);
  vec3 bumped=normalize(normalWorld-mix(.62,.18,horny)*tilt);
  float sunlit=cloud*skyDiffuse(dot(bumped,key)), shut=mix(.30,1.,openSkin);
  // What light gets under the skin comes back red at the edge of a shadow, but
  // hardly through scales.
  vec3 sun=daylight.direct*mix(vec3(sunlit),vec3(cloud*skyDiffuse(dot(normalWorld,key)*.8+.12),sunlit,sunlit),.6*(1.-.85*folkWet)*(1.-horny));
  lit=pigment*(1.24*fillLight*shut+.62*sun*mix(.5,1.,openSkin)+emberColor*(.16+.5*fireDiffuse)*shut);
  vec3 halfway=normalize(viewDirection+key);
  float gloss=pow(max(0.,dot(bumped,halfway)),mix(16.,mix(44.,90.,wet),horny));
  float facingUs=clamp(dot(bumped,viewDirection),0.,1.);
  lit+=sunlit*daylight.direct*gloss*mix(.045*open,mix(.12,.30,wet),horny)*openSkin;
  lit+=pigment*pow(1.-facingUs,4.)*.35*fillLight*shut;
  lit+=skyHere*wet*.05*pow(1.-facingUs,2.)*openSkin;
  if(folkWet>0.){
    // Water stands on whatever faces the sky, and shines scale by scale.
    float film=folkWet*smoothstep(.10,.80,normalWorld.y)*openSkin*(1.-.6*horny)*(.25+.75*smoothstep(.55,.95,pore));
    lit+=film*(sunlit*daylight.direct*(.24*pow(max(0.,dot(bumped,halfway)),60.)+.012*pow(max(0.,dot(bumped,halfway)),8.))+skyHere*(.015+.12*pow(1.-facingUs,3.)));
  }
  ${trial(/* glsl */`
  if(daylight.through>0. && folkRow<.5){
    // The ears stand up beside the skull. Blood in them makes the light red.
    float ear=smoothstep(.335,.395,surface.y)*smoothstep(.095,.125,abs(surface.x))*(1.-horny);
    float behind=pow(clamp(dot(viewDirection,-normalize(key+.35*normalWorld)),0.,1.),2.);
    float thin=.35+.65*smoothstep(.37,.47,surface.y);
    lit+=daylight.through*ear*thin*cloud*daylight.direct*vec3(1.,.25,.11)*(.55+.45*blotch)*(.04+.40*behind+.16*max(0.,-dot(normalWorld,key)));
  }`)}
  litPigment=pigment*shut;
`;
