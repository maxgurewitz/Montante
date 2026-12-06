import * as T from "three";
import { greatbow, jackalMelee, type JackalMove } from "./bestiary";

const ease = T.MathUtils.smootherstep;
const pulse = (t:number,a:number,b:number,c:number,d:number) => ease(t,a,b)*(1-ease(t,c,d));

export function jackalGesture(move:JackalMove|undefined,t:number) {
  const bow=move==="bow" ? t : 0, foot=move==="stomp" ? t : 0, slap=move==="backhand" ? t : 0;
  const release=greatbow.release, impact=jackalMelee.stomp.contact;
  const set=pulse(bow,0,.20,.84,1);
  // The first pull takes up slack. The hunter catches its breath under load
  // before pushing the stave away and squeezing out the last part of the draw.
  const pull=.60*ease(bow,.18,.44)+.31*ease(bow,.43,.64)+.09*ease(bow,.63,release);
  const loose=ease(bow,release,release+.042);
  const strain=pulse(bow,.35,.68,release,release+.05);
  return {set, pull, tension:pull*(1-ease(bow,release,release+.015)), strain,
    tremor:strain*(.64*Math.sin(bow*121)+.36*Math.sin(bow*176+.9)),
    follow:loose*(1-ease(bow,.86,1)),
    braceStep:pulse(bow,.02,.20,.86,1), braceLift:Math.sin(Math.PI*set),
    weight:pulse(foot,.015,.22,.53,impact), knee:pulse(foot,.16,.48,.55,impact),
    plant:pulse(foot,.52,impact, .78,1), absorb:pulse(foot,.59,.70,.73,.94),
    coil:pulse(slap,0,.39,.42,.61), sweep:pulse(slap,.42,.67,.76,1),
    sweepThrough:ease(slap,.42,.68), slapWeight:pulse(slap,0,.36,.77,1)};
}
export type JackalGesture=ReturnType<typeof jackalGesture>;

export function poseJackalTrunk(g:JackalGesture,time:number,beat:number,gait:number,
  hip:T.Group,spine:T.Group,head:T.Group,jaw:T.Group) {
  const shift=Math.sin(beat)*gait, push=Math.cos(beat)*gait;
  const breath=Math.sin(time*2.05+.5*Math.sin(time*.81))*(1-.8*g.strain);
  hip.position.x+=.064*shift-.22*g.weight+.10*g.plant-.14*g.coil+.13*g.sweep+.11*g.set-.18*g.follow;
  hip.position.y+=.018*breath-.065*gait-.12*g.set-.085*g.tension-.14*g.weight+.20*g.knee
    -.32*g.absorb-.23*g.coil-.31*g.sweep;
  hip.position.z+=.16*g.tension-.13*g.follow+.13*g.weight-.20*g.plant+.18*g.coil-.23*g.sweep;
  hip.rotation.set(.07*push-.12*g.coil+.13*g.sweep,
    -.17*push-.34*g.set-.15*g.tension+.45*g.coil-.66*g.sweep,
    .092*shift-.15*g.weight+.10*g.plant+.07*g.set-.12*g.sweep);
  spine.rotation.x+=-.12-.15*gait+.034*breath+.24*g.tension-.18*g.follow-.21*g.weight
    +.30*g.knee-.45*g.absorb+.13*g.coil-.39*g.sweep;
  spine.rotation.y+=.17*push-.43*g.set-.48*g.tension+.20*g.follow+.72*g.coil-.91*g.sweep;
  spine.rotation.z+=-.09*shift+.15*g.tension+.017*g.tremor-.12*g.follow+.24*g.weight-.18*g.plant-.26*g.coil+.26*g.sweep;
  // Counter-turn the skull so the muzzle stays on the target as the back opens.
  head.rotation.x+=-.18+.11*gait-.18*g.tension+.14*g.follow-.20*g.knee+.14*g.absorb;
  head.rotation.y+=-.12*push+.69*g.set+.56*g.tension-.27*g.follow-.72*g.coil+.84*g.sweep;
  head.rotation.z+=.06*shift-.13*g.tension-.21*g.weight+.17*g.plant;
  jaw.rotation.x=-(.021+.024*(1+breath)+.11*gait+.11*g.tension-.08*g.strain+.18*g.follow+.38*g.weight+.30*g.coil);
}

export function placeJackalPaw(aim:T.Vector3,side:number,g:JackalGesture,move:JackalMove|undefined,stance:number) {
  aim.z+=side*.095;
  aim.x+=side*(.05+.10*g.set+.16*g.sweep);
  if (side<0) {
    aim.x-=.19*g.braceStep;
    aim.y+=.24*g.braceLift;
    aim.z-=.42*g.braceStep+.12*g.coil+.24*g.sweep;
  } else {
    aim.z+=.22*g.set+.29*g.coil-.11*g.sweep-.65*g.knee-.48*g.plant;
    aim.y+=1.02*g.knee;
  }
  // A planted support point persists in world space until it is unloaded.
  // Free the stepping paw completely so it can establish a new anchor.
  switch (move) {
    case "bow": return side>0 ? g.set : ease(g.braceStep,.92,1);
    case "stomp": return side<0 ? g.weight : ease(g.plant,.94,1);
    case "backhand": return side>0 ? g.coil : g.sweep;
    default: return stance;
  }
}
