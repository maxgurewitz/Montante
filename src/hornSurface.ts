import { type Quaternion, Vector3 } from "three";
import type { Splat } from "./splats";

// Horn, teeth and claws let light in. What tells them from painted wood is that
//
//   ─ the tip glows when the sun is behind it, and the thick root does not,
//   ─ the streaks lie a little way under the surface, and shift as it turns,
//   ─ it shines twice: a soft sheen across the fibres, and a hard wet glint on top.
//
// They are still drawn as solid. The glow is the cheap one of Barré-Brisebois and
// Bouchard (GDC 2011), with the nearness of the tip for a thickness.
//
//   sculpt ──► Splat.horn = [the way it grows, what it is + how near the tip]
//          ──► attribute hornGrain ──► define HORN_GRAIN ──► hornLighting

// Two apart, so that the nearness of the tip fits in between.
const kinds = { horn: 2, tooth: 4, claw: 6 } as const;
export type HornKind = keyof typeof kinds;
export type HornGrain = [x: number, y: number, z: number, what: number];
export const hornGrain = (kind: HornKind, way: Vector3, tip: number): HornGrain => {
  const { x, y, z } = way.normalize();
  return [x, y, z, kinds[kind] + .98 * Math.min(1, Math.max(0, tip))];
};
const along = new Vector3();
// Whatever is swept along a curve has splats whose second axis follows it.
export const sweptHorn = (kind: HornKind, q: Quaternion, tip: number) => hornGrain(kind, along.set(0, 1, 0).applyQuaternion(q), tip);
const start = new Vector3(), step = new Vector3(), spot = new Vector3();
// Finds the nearest place on a line from the root to the tip.
export function growAlong(splats: readonly Splat[], kind: HornKind, line: readonly (readonly number[])[], tip = (t: number) => t) {
  for (const s of splats) {
    let best = Infinity, at = 0;
    const way = new Vector3();
    for (let i = 0; i < line.length - 1; i++) {
      start.set(line[i][0], line[i][1], line[i][2]); step.set(line[i + 1][0], line[i + 1][1], line[i + 1][2]).sub(start); spot.set(...s.p).sub(start);
      const t = Math.min(1, Math.max(0, spot.dot(step) / step.lengthSq())), far = spot.addScaledVector(step, -t).lengthSq();
      if (far < best) { best = far; at = (i + t) / (line.length - 1); way.copy(step); }
    }
    s.horn = hornGrain(kind, way, tip(at));
  }
}
export function growHorn(splats: readonly Splat[], kind: HornKind, tip: (splat: Splat) => number, way?: (splat: Splat) => Vector3) {
  for (const s of splats) s.horn = way ? hornGrain(kind, way(s), tip(s)) : sweptHorn(kind, s.q!, tip(s));
}
export const grainOf = (splats: readonly Splat[]) => splats.flatMap(s => s.horn ?? [0, 0, 0, 0]);

// 0 shows the surface from before, to compare in the study of horns.
export const hornShine = { value: 1 };
// Of a ram that is about to charge the tips grow warm. Its eyes bring their own.
export const coldHorn = { value: 0 };

export const hornVaryings = /* glsl */`
#ifdef HORN_GRAIN
varying vec4 hornAt;
varying vec3 hornWay, hornEye;
#endif
`;
export const hornAttribute = /* glsl */`
#ifdef HORN_GRAIN
attribute vec4 hornGrain;
#endif
${hornVaryings}`;
// `posed` is where this bit is on the part.
export const hornVertex = /* glsl */`
  #ifdef HORN_GRAIN
  hornAt=hornGrain;
  hornWay=mat3(modelMatrix)*hornGrain.xyz;
  hornEye=transpose(mat3(modelMatrix))*(cameraPosition-(modelMatrix*vec4(posed,1.)).xyz);
  #endif
`;
export const hornMaterial = /* glsl */`
#ifdef HORN_GRAIN
uniform float hornShine, hornHeat;
${hornVaryings}
#endif
`;
// Before any blood falls on it.
export const hornLighting = /* glsl */`
  #ifdef HORN_GRAIN
  if(hornShine>0. && hornAt.w>1.5){
    float what=floor(hornAt.w*.5), tip=clamp((hornAt.w-2.*what)/.98,0.,1.);
    float horn=float(what==1.), tooth=float(what==2.);
    vec3 n=normalWorld, way=normalize(hornWay+vec3(1e-5)), halfway=normalize(key+viewDirection);
    float facing=clamp(dot(n,viewDirection),0.,1.), edge=1.-facing;
    // Fibres run its whole length. They are told apart by which way they face, and
    // lie under the surface, so they slide against its outline as it turns.
    #ifdef FOLK_SPLAT
    vec3 rounded=normalize(restNormal);
    #else
    vec3 rounded=vec3(0.,0.,1.);
    rounded+=2.*cross(splatRotation.xyz,cross(splatRotation.xyz,rounded)+splatRotation.w*rounded);
    #endif
    vec3 threads=(rounded-.22*normalize(hornEye))*7.+hornAt.xyz*tip*3.;
    float seen=1.-smoothstep(.4,1.2,length(fwidth(threads)));
    float fibre=mix(.5,.6*paintField(threads)+.4*paintField(threads*2.3+7.),seen);
    // Dark and dense at the root, clear at the tip.
    vec3 body=hornPigment*mix(mix(vec3(.62,.60,.58),vec3(.74,.58,.40),tooth),
      mix(vec3(1.55,1.30,.98),vec3(1.14,1.10,1.03),tooth),mix(tip,.6*tip,1.-horn-tooth));
    body*=1.+(fibre-.5)*mix(.22,1.15,horn);
    // The deeper one looks into it, the warmer.
    body*=mix(vec3(1.),mix(vec3(1.14,.90,.62),vec3(1.05,.97,.84),tooth),facing*(.35+.65*tip));
    float clear=mix(.10,1.,tip*tip)*mix(.45,1.,horn+tooth), soft=.12+.40*clear;
    float sunny=cloud*clamp((dot(n,key)+soft)/(1.+soft),0.,1.), struck=cloud*smoothstep(-.05,.35,dot(n,key));
    vec3 result=body*(1.22*fillLight+.66*sunny*daylight.direct+emberColor*(.16+.5*fireDiffuse));
    // Light that went in at the back.
    vec3 amber=mix(vec3(1.,.52,.20),vec3(1.,.86,.68),tooth);
    float behind=pow(clamp(dot(viewDirection,-normalize(key+.35*n)),0.,1.),3.);
    float through=mix(.50,.42,tooth)*clear*(.80*behind+.26*smoothstep(.15,-.85,dot(n,key))+.20*edge*edge);
    result+=amber*sqrt(max(hornPigment,vec3(0.)))*through*(cloud*daylight.direct+.35*skyHere);
    result+=amber*body*emberColor*clear*1.4*max(0.,-dot(n,emberLight.xyz));
    // A sheen across the fibres, and the glint of a polished skin over them.
    float bend=dot(way,halfway), silk=pow(sqrt(max(0.,1.-bend*bend)),26.);
    float shine=max(0.,dot(n,halfway));
    result+=struck*daylight.direct*mix(vec3(.90,.94,1.),vec3(1.),tooth)*silk*pow(shine,3.)*mix(.05,.035,horn)*(.55+.9*fibre);
    result+=struck*daylight.direct*(mix(.42,.62,tooth)*pow(shine,mix(120.,90.,tooth))+mix(.05,.34,tooth)*pow(shine,22.))*(.6+.4*tooth)*mix(1.,.25+1.7*fibre,horn);
    vec3 mirrored=reflect(-viewDirection,n);
    result+=skyHere*(.05+.15*tooth+mix(.85,.45,horn)*edge*edge*edge*edge)*smoothstep(-.25,.65,mirrored.y)*mix(.75,1.,tooth);
    lit=mix(lit,result*hornOpen+hornHeat*horn*tip*tip*vec3(.040,.013,.003)*(.6+.8*fibre),hornShine);
  }
  #endif
`;
