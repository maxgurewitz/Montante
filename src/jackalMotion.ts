import * as T from "three";
import { bestiary, greatbow, jackalForm, jackalMelee, type JackalMelee, type JackalMove } from "./bestiary";

const ease = T.MathUtils.smootherstep;
const pulse = (t:number,a:number,b:number,c:number,d:number) => ease(t,a,b)*(1-ease(t,c,d));
const tau=2*Math.PI;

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
  // Overlap taking up slack with the long pull through the shoulders. The
  // last few inches slow under tension, but the nock never stops en route.
  const pull=.50*ease(bow,.13,.51)+.38*ease(bow,.29,.67)+.12*ease(bow,.47,release);
  const strain=pulse(bow,.28,.71,release,release+.064);
  // The paw is still accelerating when the floor arrests it. The knees
  // and pelvis continue down through the contact and take up the impact.
  const drop=T.MathUtils.clamp((foot-.505)/(impact-.505),0,1);
  return {set,pull,tension:pull*(1-ease(bow,release,release+.016)),strain,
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
    coil:pulse(slap,.015,.33,.33,.57),hipTurn:pulse(slap,.30,.54,.64,.94),
    sweep:pulse(slap,.37,.62,.705,.975),sweepThrough:ease(slap,.425,.682),
    catchStep:pulse(slap,.22,.49,.805,1),slapWeight:pulse(slap,.04,.36,.737,.98),
    backStep:pulse(slap,.59,.80,.84,1),
    footLift:pulse(slap,.19,.30,.35,.50)+.62*pulse(slap,.80,.88,.91,1)};
}
export type JackalGesture=ReturnType<typeof jackalGesture>;

// Measure the motion of the tail socket in world space. The brush lags a
// braking or sidestepping pelvis even in between strides or after a hit.
export class JackalTail {
  turn=0;
  lateral=0;
  lift=0;
  private previous=new T.Vector3();
  private velocity=new T.Vector3();
  private sample=new T.Vector3();
  private heading=NaN;
  advance(base:T.Vector3,heading:number,scale:number,dt:number) {
    const step=this.sample.subVectors(base,this.previous).divideScalar(scale);
    this.previous.copy(base);
    const angle=heading-this.heading;
    this.heading=heading;
    if(!Number.isFinite(angle) || !(dt>0 && dt<=.2) || step.lengthSq()>1){
      if(dt===0 && Number.isFinite(angle) && step.lengthSq()===0)return;
      this.velocity.set(0,0,0);this.turn=this.lateral=this.lift=0;return;
    }
    const blend=-Math.expm1(-12*dt), c=Math.cos(heading), s=Math.sin(heading);
    step.divideScalar(dt);
    // The difference from the trailing mean velocity picks out acceleration.
    const dx=step.x-this.velocity.x, dy=step.y-this.velocity.y, dz=step.z-this.velocity.z;
    this.velocity.lerp(step,-Math.expm1(-5*dt));
    this.lateral+=(T.MathUtils.clamp(-.40*(dx*c-dz*s),-1,1)-this.lateral)*blend;
    this.lift+=(T.MathUtils.clamp(.31*dy+.18*(dx*s+dz*c),-.8,.8)-this.lift)*blend;
    const yawSpeed=Math.atan2(Math.sin(angle),Math.cos(angle))/dt;
    this.turn+=(T.MathUtils.clamp(-yawSpeed*.23,-1,1)-this.turn)*blend;
  }
}

export function poseJackalTrunk(g:JackalGesture,time:number,beat:number,gait:number,sideways:number,lope:number,
  hip:T.Group,spine:T.Group,head:T.Group,jaw:T.Group) {
  // Left supports the body during the first half of the stride. The pelvis
  // crosses onto that paw, compresses on contact and rises over midstance.
  const support=-Math.sin(beat+.16)*gait, stride=Math.cos(beat)*gait;
  const carry=Math.sin(2*beat-.68)*gait;
  const breath=Math.sin(time*2.05+.5*Math.sin(time*.81))*(1-.72*g.strain);
  hip.position.set(.105*support+.052*sideways*gait+.11*g.drawLoad-.11*g.press-.06*g.follow
      -.22*g.weight+.09*g.stompTravel+.16*g.coil-.22*g.hipTurn,
    bestiary[jackalForm].hip-.06+.012*breath-.055*gait-.060*carry
      -.08*g.set-.075*g.drawLoad+.07*g.press-.06*g.bowSettle
      -.16*g.weight+.20*g.knee-.17*g.plant-.24*g.absorb-.18*g.coil-.19*g.catchStep+.13*g.hipTurn,
    .062*carry+.12*g.drawLoad-.105*g.press+.085*g.follow+.11*g.weight-.25*g.stompTravel
      +.13*g.coil-.26*g.hipTurn-.06*g.sweep);
  hip.rotation.set(-.055*gait-.055*carry-.08*g.drawLoad+.09*g.press+.10*g.knee-.15*g.absorb-.13*g.coil+.13*g.hipTurn,
    -.21*stride-.30*g.set-.16*g.press+.11*g.follow+.53*g.coil-.80*g.hipTurn,
    -.095*support-.17*g.weight+.14*g.plant+.07*g.drawLoad-.12*g.press+.12*g.coil-.17*g.hipTurn);
  const ribStride=Math.cos(beat-.32)*gait;
  spine.rotation.set(-.21-.17*gait+.052*carry+.034*breath-.22*g.drawLoad+.21*g.press-.19*g.follow+.08*g.bowSettle
      -.21*g.weight+.29*g.knee-.46*g.absorb+.16*g.coil-.34*g.sweep,
    .34*ribStride-.43*g.set-.48*g.tension+.24*g.follow+.64*g.coil-.92*g.sweep,
    .12*support-.08*sideways*gait+.17*g.tension+.013*g.tremor-.14*g.follow
      +.28*g.weight-.25*g.absorb-.25*g.coil+.28*g.sweep);
  head.rotation.set(.28+.15*gait-.043*Math.sin(2*beat-.98)*gait-.19*g.press+.15*g.follow
      -.23*g.knee+.23*g.absorb+.09*g.coil+.13*g.sweep,
    -.19*ribStride+.67*g.set+.55*g.tension-.26*g.follow-.81*g.coil+1.07*g.sweep,
    -.055*support-.14*g.tension-.21*g.weight+.19*g.plant+.11*g.coil-.16*g.sweep);
  // Gather over the first hind paw, drive past the leading paw and extend
  // during suspension. The shoulder and muzzle follow the pelvis in sequence.
  const compression = (.5+.5*Math.cos(beat-.83))**3;
  const catchLead = (.5+.5*Math.cos(beat-2.82))**6;
  const suspended = (.5+.5*Math.cos(beat-5.42))**4;
  hip.position.x -= .064*support*lope;
  hip.position.y += lope*(-.115-.152*compression-.066*catchLead+.159*suspended);
  hip.position.z += lope*(.105*compression-.12*suspended);
  hip.rotation.x += lope*(.20*compression-.16*suspended);
  spine.rotation.x += lope*(-.32-.30*compression+.16*suspended);
  spine.rotation.y -= .14*ribStride*lope;
  head.rotation.x += lope*(.28+.13*compression-.055*suspended);
  jaw.rotation.x=-(.025+.027*(1+breath)+.09*gait+.10*g.tension-.08*g.strain+.21*g.follow+.33*g.weight+.28*g.coil);
}

export function placeJackalPaw(aim:T.Vector3,side:number,g:JackalGesture,stance:number) {
  aim.z+=side*.095;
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
