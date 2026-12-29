import * as T from "three";
import { bestiary, greatbow, jackalForm, jackalMelee, type JackalMelee, type JackalMove } from "./bestiary";
import { type Columns, num, vec3 } from "./rules/columns";
import { Joint } from "./skeleton";

const ease = T.MathUtils.smootherstep;
const pulse = (t:number,a:number,b:number,c:number,d:number) => ease(t,a,b)*(1-ease(t,c,d));

// The rear leg drives before contact. A smaller second displacement lets the
// body run onto the catching paw instead of stopping when the hand or foot hits.
export function jackalMeleeTravel(move:JackalMelee,t:number) {
  return move==="backhand"
    ? .73*ease(t,.29,.54)+.27*ease(t,.48,.77)
    : .30*ease(t,.12,.44)+.70*ease(t,.51,.72);
}

export function jackalGesture(move:JackalMove|undefined,t:number) {
  const bow=move==="bow" ? t : 0, foot=move==="stomp" ? t : 0, slap=move==="backhand" ? t : 0;
  const release=greatbow.release, impact=jackalMelee.stomp.contact;
  const set=pulse(bow,.015,.29,.81,.995);
  // The rear foot drives the body up into the pull. The head and arms
  // continue past release, then sag as the strain comes off the back.
  const heave=pulse(bow,.17,.365,.405,.665);
  const recoil=pulse(bow,release,release+.031,release+.042,.90);
  const slump=pulse(bow,.875,.938,.945,1);
  // Overlap taking up slack with the long pull through the shoulders. The
  // last few inches slow under tension, but the nock never stops en route.
  const pull=.50*ease(bow,.13,.51)+.38*ease(bow,.29,.67)+.12*ease(bow,.47,release);
  const strain=pulse(bow,.28,.71,release,release+.064);
  // The paw is still accelerating when the floor arrests it. The knees
  // and pelvis continue down through the contact and take up the impact.
  const dropStart=jackalMelee.stomp.release;
  const drop=T.MathUtils.clamp((foot-dropStart)/(impact-dropStart),0,1);
  // The cord unloads almost instantly. The ribs and shoulder girdle
  // are much heavier and unwind over several more frames.
  const brace=pull*(1-ease(bow,release,release+.092));
  return {set,heave,recoil,slump,pull,brace,tension:pull*(1-ease(bow,release,release+.016)),strain,
    tremor:strain*(.64*Math.sin(bow*103)+.36*Math.sin(bow*147+.9)),
    drawLoad:pulse(bow,.03,.28,.28,.72),press:pulse(bow,.28,.74,release,.94),
    follow:pulse(bow,release,release+.05,release+.065,.98),
    bowSettle:pulse(bow,release+.038,.88,.89,1),
    braceStep:pulse(bow,.025,.205,.86,.998),
    braceLift:pulse(bow,.02,.09,.105,.207)+.75*pulse(bow,.856,.91,.924,1),
    weight:pulse(foot,0,.235,.49,impact+.01),knee:ease(foot,.14,.485)*(1-drop*drop),
    stompGrip:foot>=impact ? 1-ease(foot,.80,.87) : 0,
    plant:pulse(foot,.47,impact,.81,1),absorb:pulse(foot,impact-.018,impact+.075,.755,.965),
    stompTravel:pulse(foot,.41,.665,.765,1),stompRecover:pulse(foot,.79,.885,.90,1),
    rear:pulse(foot,.20,.49,.53,.684),crumple:pulse(foot,.615,.744,.764,.956),
    coil:pulse(slap,.015,.345,jackalMelee.backhand.release,.54),hipTurn:pulse(slap,.266,.523,.605,.93),
    trail:pulse(slap,.486,.648,.679,.949),
    sweep:pulse(slap,.375,.598,.68,.955),sweepThrough:ease(slap,.433,.677),
    catchStep:pulse(slap,.22,.49,.805,1),slapWeight:pulse(slap,.04,.36,.737,.98),
    backStep:pulse(slap,.59,.80,.84,1),
    footLift:pulse(slap,.19,.30,.35,.50)+.62*pulse(slap,.80,.88,.91,1)};
}
export type JackalGesture=ReturnType<typeof jackalGesture>;
export const gestureNames=Object.keys(jackalGesture(undefined,0)) as (keyof JackalGesture)[];

// Measure the motion of the tail socket in world space. The brush lags a
// braking or sidestepping pelvis even in between strides or after a hit.
const sample=new T.Vector3();
export const jackalTail = {turn:num(),lateral:num(),lift:num(),previous:vec3(),velocity:vec3(),heading:num(NaN)};
export type JackalTail = Columns<typeof jackalTail>;

export function advanceJackalTail(tail: JackalTail, e: number, base:T.Vector3, heading:number, scale:number, dt:number) {
  const step=sample.subVectors(base,tail.previous.at(e)).divideScalar(scale);
  tail.previous.at(e).copy(base);
  const angle=heading-tail.heading[e];
  tail.heading[e] = heading;
  if(!Number.isFinite(angle) || !(dt>0 && dt<=.2) || step.lengthSq()>1){
    if(dt===0 && Number.isFinite(angle) && step.lengthSq()===0)return;
    tail.velocity.at(e).set(0,0,0);tail.turn[e] = tail.lateral[e] = tail.lift[e] = 0;return;
  }
  const blend=-Math.expm1(-12*dt), c=Math.cos(heading), s=Math.sin(heading);
  step.divideScalar(dt);
  // The difference from the trailing mean velocity picks out acceleration.
  const dx=step.x-tail.velocity.x[e], dy=step.y-tail.velocity.y[e], dz=step.z-tail.velocity.z[e];
  tail.velocity.at(e).lerp(step,-Math.expm1(-5*dt));
  tail.lateral[e] += (T.MathUtils.clamp(-.40*(dx*c-dz*s),-1,1)-tail.lateral[e])*blend;
  tail.lift[e] += (T.MathUtils.clamp(.31*dy+.18*(dx*s+dz*c),-.8,.8)-tail.lift[e])*blend;
  const yawSpeed=Math.atan2(Math.sin(angle),Math.cos(angle))/dt;
  tail.turn[e] += (T.MathUtils.clamp(-yawSpeed*.23,-1,1)-tail.turn[e])*blend;
}


export function poseJackalTrunk(g:JackalGesture,time:number,beat:number,gait:number,sideways:number,lope:number,
  hip:Joint,spine:Joint,neck:Joint,head:Joint,jaw:Joint) {
  // Left supports the body during the first half of the stride. The pelvis
  // crosses onto that paw, compresses on contact and rises over midstance.
  const support=-Math.sin(beat+.16)*gait, stride=Math.cos(beat)*gait;
  const carry=Math.sin(2*beat-.68)*gait;
  const prowl=(1-Math.max(g.set,g.weight,g.plant,g.coil,g.sweep,g.catchStep))*(1-lope);
  const listen=prowl*Math.pow(.5+.5*Math.sin(2.83*time+.69*Math.sin(1.64*time)),5);
  const breath=Math.sin(time*2.05+.5*Math.sin(time*.81))*(1-.72*g.strain);
  hip.position.set(.105*support+.052*sideways*gait+.11*g.drawLoad-.11*g.press-.06*g.follow
      -.22*g.weight+.09*g.stompTravel+.16*g.coil-.22*g.hipTurn,
    bestiary[jackalForm].hip-.06+.023*breath-.055*gait-.041*carry-.11*prowl
      -.08*g.set-.119*g.drawLoad+.074*g.press-.078*g.bowSettle-.066*g.slump
      -.221*g.weight+.24*g.rear-.17*g.plant-.24*g.absorb-.18*g.coil-.19*g.catchStep+.13*g.hipTurn,
    .062*carry+.12*g.drawLoad-.105*g.press+.085*g.follow+.11*g.weight-.25*g.stompTravel
      +.13*g.coil-.26*g.hipTurn-.06*g.sweep);
  hip.rotation.set(-.055*gait-.055*carry-.08*g.drawLoad+.09*g.press+.10*g.rear-.13*g.absorb-.13*g.coil+.13*g.hipTurn,
    -.21*stride-.30*g.set-.16*g.press+.11*g.follow+.53*g.coil-.80*g.hipTurn,
    -.095*support-.17*g.weight+.14*g.plant+.07*g.drawLoad-.12*g.press+.12*g.coil-.17*g.hipTurn);
  const ribStride=Math.cos(beat-.32)*gait;
  spine.rotation.set(-.21-.17*gait+.041*carry+.043*breath-.252*prowl-.22*g.drawLoad+.21*g.press-.19*g.follow+.08*g.bowSettle
      -.24*g.weight+.31*g.rear-.37*g.absorb-.105*g.crumple-.092*g.coil-.34*g.sweep
      +.066*g.heave+.092*g.recoil-.167*g.slump-.135*g.trail,
    .34*ribStride-.43*g.set-.48*g.brace+.24*g.follow+.64*g.coil-.92*g.sweep,
    .12*support-.08*sideways*gait-.095*prowl+.17*g.brace+.013*g.tremor-.14*g.follow
      +.28*g.weight-.25*g.absorb-.25*g.coil+.28*g.sweep);
  head.rotation.set(.058+.15*gait+.146*prowl-.043*Math.sin(2*beat-.98)*gait-.19*g.press+.15*g.follow
      -.23*g.rear+.19*g.absorb+.09*g.coil+.13*g.sweep,
    -.19*ribStride+.67*g.set+.55*g.brace-.26*g.follow-.81*g.coil+1.07*g.sweep,
    -.055*support-.14*g.brace-.21*g.weight+.19*g.plant+.11*g.coil-.16*g.sweep);
  // Gather over the first hind paw, drive past the leading paw and extend
  // during suspension. The shoulder and muzzle follow the pelvis in sequence.
  const compression = Math.pow(.5+.5*Math.cos(beat-.83),3);
  const catchLead = Math.pow(.5+.5*Math.cos(beat-2.82),6);
  const suspended = Math.pow(.5+.5*Math.cos(beat-5.42),4);
  hip.position.x -= .064*support*lope;
  hip.position.y += lope*(-.129-.137*compression-.083*catchLead+.154*suspended);
  hip.position.z += lope*(.105*compression-.12*suspended);
  hip.rotation.x += lope*(.20*compression-.16*suspended);
  spine.rotation.x += lope*(-.34-.258*compression+.105*suspended);
  spine.rotation.y -= .14*ribStride*lope;
  head.rotation.x += lope*(.36+.13*compression-.055*suspended);
  // Flex the throat separately from the dorsal hump. Lift the muzzle as
  // the chest sinks into a landing. Lead a turn with the head, then let
  // the ribs and pelvis pass under it as the sweeping arm follows through.
  const nod=lope*(.24*compression+.088*catchLead-.156*suspended);
  const look=.14*listen-.17*sideways*gait-.16*g.coil+.19*g.hipTurn-.22*g.trail;
  const yaw=.43*head.rotation.y;
  const load=.15*g.heave-.183*g.strain+.13*g.follow-.31*g.slump;
  neck.rotation.set(.07+.053*breath+nod+load+.25*g.rear-.21*g.crumple-.14*g.trail+.128*listen,
    yaw+.46*look,-.115*g.heave+.13*g.strain+.088*support-.07*listen);
  head.rotation.y+=look-yaw;
  head.rotation.z+=.23*listen+.055*Math.sin(time*2.28)*prowl-.115*g.rear+.23*g.trail;
  head.rotation.x+=.049*listen-.65*nod-.84*load-.128*g.rear+.115*g.crumple+.17*g.trail-.085*g.recoil;
  const gasp=.079+.042*(1+breath)+.101*gait+.19*g.follow+.18*g.rear+.174*g.coil;
  jaw.rotation.x=-Math.max(gasp,.028);
  neck.swell.set(1,1,1);
  const inhale=.029*breath+.037*g.heave+.026*g.rear-.048*g.crumple;
  spine.swell.set(1+.5*inhale,1,1+inhale);
}

export function placeJackalPaw(aim:T.Vector3,side:number,g:JackalGesture,stance:number) {
  aim.z+=side*.095;
  aim.x+=side*(.065+.052*g.set+.051*g.weight);
  if(side<0){
    const lift=.26*g.braceLift+.29*g.footLift;
    aim.x-=.25*g.braceStep+.18*g.catchStep;
    aim.z-=.46*g.braceStep+.48*g.catchStep;
    aim.y+=lift;
    return Math.max(ease(g.braceStep,.94,1),ease(g.catchStep,.95,1),g.weight+g.plant*(1-g.weight),
      stance*(1-ease(lift,0,.04)));
  }
  const lift=1.03*g.knee+.23*g.stompRecover+.20*Math.sin(Math.PI*g.backStep);
  aim.z+=.15*g.coil-.32*g.backStep-.54*g.knee-.59*g.plant;
  aim.x+=.10*g.plant;
  aim.y+=lift;
  return Math.max(g.set,g.stompGrip,g.coil,stance*(1-ease(lift,0,.04)));
}
