import * as T from "three";
import { boundLandingTravel, boundLocalTravel, boundSpeed, boundTakeoff, boundTouchdown, boundTravelYaw, boundYawChange, poseBound } from "../chimeraTactics";
import { HangingHead, serpentSections, SerpentSpine, TrunkContact } from "../chimeraDynamics";
import { bendWithBlow, blowDuration, carryBlowPose, impactPulse } from "../chimeraImpact";
import { lionShoulder } from "../chimeraModel";
import { poseRamNeck, ramHeadCenter, ramJoint } from "../chimeraRam";
import { ChimeraRig, chimeraSize, chimeraSkeleton, pasternLength, shinLength } from "../chimeraRig";
import { sampleSweep, wideSweep } from "../chimeraSweep";
import { heavyAttacks } from "../heavyAttack";
import { lionMounts } from "../lionSkin";
import { claimRows, Joints, placeJoints } from "../skeleton";
import { missing, putRow } from "./columns";
import { fx } from "./effects";
import { Bounding, chimera, ChimeraBlow, ChimeraEntrance, ChimeraPose, Facing, Hanging, headAt, Health, Legs, Lion, Mind,
  Position, Ram, RamNeck, Serpent, Spine } from "./schema";
import { now } from "./time";

// How the Chimera stands and moves, from its columns.
//
//   poseChimera     body, legs, necks and jaws, then the tail
//   settleHeads     severed heads swing, and what they weigh is noted
//
// The skeleton is rows of the table that every pose is worked out in. Where
// its joints were is in ChimeraPose, since the next pose starts from there.
const v = (x=0,y=0,z=0) => new T.Vector3(x,y,z);
const identityRotation = new T.Quaternion();
const up = v(0,1,0), tau = Math.PI*2, ease = T.MathUtils.smootherstep;
const massCenters = [v(0,-.16,-.30),v(0,-.025,-.16)];

// ---- What its attacks are like
export const headProfiles = [
  { hp: 15.4, wind: 1.08, rush: 0.72, rest: 1.2, speed: 8.4, damage: 21 },
  { hp: 18.2, wind: 1.22, rush: 0.96, rest: 1.45, speed: 9.8, damage: 28 },
  { hp: 11.2, wind: 0.95, rush: 0.34, rest: 1.6, speed: 0, damage: 25 },
];
const lionBite = { ...headProfiles[Lion], wind: headProfiles[Lion].wind + heavyAttacks.pounce.windupExtra };
const ramCharge = { ...headProfiles[Ram], wind: headProfiles[Ram].wind + heavyAttacks.charge.windupExtra };
export function profileOf() {
  const head = Mind.attackHead[chimera], move = Mind.move.of(chimera);
  return head === Ram ? ramCharge : head === Lion && move === "bite" ? lionBite : head === Lion && move === "sweep" ? wideSweep : headProfiles[head];
}
// A weaker beast leaves longer openings. Its tells keep their timing.
export const restSeconds = () => profileOf().rest / Mind.strength[chimera];
// The roar that ends its entrance.
export const roarStart = 1.25, roarEnd = roarStart+1.65;

// ---- What it still has
export const hasHead = (i: number) => Health.has(headAt(i));
export const hangs = (i: number) => Hanging.has(headAt(i));
// Seconds since it came into the game.
export const chimeraAge = () => now-Mind.since[chimera];

// ---- Its skeleton
class PosedChimera extends ChimeraRig {
  readonly trunk = new TrunkContact();
  readonly snake = new SerpentSpine(.334*chimeraSize, Spine, chimera);
  // The lion and the ram, for when their necks are cut.
  readonly hanging = [Lion,Ram].map(i => new HangingHead(Hanging,headAt(i),this.parts.necks[i],this.parts.heads[i],
    i===Ram ? ramJoint : v(0,.18,-.38),massCenters[i],i===Ram,chimeraSize,this.trunk,this.parts.jaws[i]));
  readonly snakeContact = (p: T.Vector3, i: number) => {
    if(i>2) this.trunk.outside(p,.075);
    const floor=chimeraSize*(i===serpentSections ? .16 : .105);
    p.y=Math.max(floor,p.y);
  };
  constructor() {
    super(Joints,claimRows(chimeraSkeleton.length));
    this.snake.minBendDot=.57;
  }
}
// There is one, and it poses for whichever game is being played. Making it
// takes a while, so that waits until it is wanted.
let built: PosedChimera | undefined;
export const chimeraRig = () => built ??= new PosedChimera();

// Leave the pose in the columns for the next tick.
export function keepPose() {
  const {joints}=chimeraRig().bones, {at,turn,stretch}=ChimeraPose.joints, first=chimera*(joints.length-1);
  for(let i=1;i<joints.length;i++) {
    const {position,quaternion,scale}=joints[i], k=first+i-1;
    at.at(k).copy(position); turn.at(k).copy(quaternion); stretch[k]=scale.z;
  }
}
// Stand as this game's Chimera stood at the end of the last tick.
export function takePose() {
  const {bones,solid}=chimeraRig(), {joints}=bones, {at,turn,stretch}=ChimeraPose.joints, first=chimera*(joints.length-1);
  placeRoot();
  for(let i=1;i<joints.length;i++) {
    const {position,quaternion,scale}=joints[i], k=first+i-1;
    position.copy(at.at(k)); quaternion.copy(turn.at(k)); scale.z=stretch[k];
  }
  placeSkin();
  solid.capturePose();
}
// Position and Facing hold the root. Anything measured from the body as it moves
// has to bring the joint along first.
export function placeRoot() {
  const {root}=chimeraRig();
  root.position.copy(Position.at(chimera));
  root.rotation.set(0,Facing.yaw[chimera],0);
  return root;
}
// Every joint has moved. Place them, and bend the skin between them to match.
export function placeSkin() {
  const {bones,bend}=chimeraRig();
  placeJoints(bones);
  bend.update();
}

// ---- The pose
// `wind` is how far it has loaded an attack, and `rush` how far that has come.
// In the last scene it has the boot of the fallen by `grip`, and lifts it.
export function poseChimera(dt: number, pace: number, wind: number, rush: number, player?: T.Vector3, grip=0, liftBoot=0) {
  const {body,shoulders,ribs,pelvis,legs,necks,heads,jaws}=chimeraRig().parts, {hanging,trunk}=chimeraRig(), root=placeRoot();
  const impact = ChimeraBlow.has(chimera), leap = Bounding.has(chimera), bound=(leap ? poseBound(Bounding, chimera, Mind.timer[chimera]) : undefined);
  const driver=(Mind.state.of(chimera)==="stalk" || leap)
    ? (hasHead(Lion) ? Lion : hasHead(Ram) ? Ram : Serpent)
    : Mind.attackHead[chimera];
  const serpentStrike = driver===Serpent && Mind.state.of(chimera)!=="stalk" && !leap;
  const ramRun = driver===Ram && Mind.state.of(chimera) === "rush";
  const stalk = Mind.state.of(chimera) === "stalk";
  const entrance = ChimeraEntrance.has(chimera), still=(entrance ? ChimeraEntrance.still[chimera] : 0);
  const approaching = (stalk && Mind.stagger[chimera]<=0 && !still) || (Mind.attackHead[chimera]===Lion && Mind.state.of(chimera)==="wind" && wind<0.30 && pace>0.18);
  // Lower the muzzle to watch the player, draw a breath, then throw the
  // head up from the shoulders. The jaw trails the first heave of the ribs.
  const stare=ease(still,0,.33)*(1-ease(still,roarStart-.19,roarStart+.12));
  const inhale=ease(still,roarStart-.47,roarStart)*(1-ease(still,roarStart,roarStart+.32));
  const roar=ease(still,roarStart,roarStart+.28)*(1-ease(still,roarEnd-.75,roarEnd));
  const bellow=roar*(.91+.065*Math.sin(18*still)+.025*Math.sin(58*still));
  const desiredLope = hasHead(Lion) && approaching && !grip ? ease(pace,2.3,4.25) : 0;
  Mind.lope[chimera] = T.MathUtils.damp(Mind.lope[chimera],desiredLope,7,dt);
  const stride = ramRun ? 1.50 : 0.65+0.39*Mind.lope[chimera];
  const duty = ramRun ? 0.49 : 0.71-0.28*Mind.lope[chimera];
  const cadence = approaching || ramRun ? pace / chimeraSize + Math.abs(Mind.turnRate[chimera])*0.85 : 0;
  const lastGait = Mind.gaits[chimera];
  Mind.gaits[chimera] = (Mind.gaits[chimera] + dt*cadence*duty/stride) % 1;
  const beat = tau*Mind.gaits[chimera];
  const effort = Math.min(1,cadence/0.95);
  const running = Mind.lope[chimera]*effort;
  // A canter carries the hips over the hind contacts, then the chest
  // over the staggered fore contacts, with one suspension per stride.
  const suspension = Math.sin(beat-0.85)*running;
  const rock = Math.cos(beat-0.85)*running;
  const rest = Mind.state.of(chimera) === "rest";
  const settle = rest ? 1-ease(Mind.timer[chimera],0.09,restSeconds()*0.85) : 0;
  const breath = Math.sin(chimeraAge()*2.3);
  const lion = driver===Lion;
  const swipe = lion && Mind.move.of(chimera)==="swipe";
  const sweeping = lion && Mind.move.of(chimera)==="sweep";
  const sweep = sweeping && (Mind.state.of(chimera)==="wind" || Mind.state.of(chimera)==="rush")
    ? sampleSweep(Mind.state.of(chimera)==="wind" ? wind : 1,rush,Mind.sweepReach[chimera]) : undefined;
  const pouncing = lion && Mind.move.of(chimera)==="bite";
  const rake = swipe ? ease(rush,0.24,0.71) : 0;
  const sweepArc = Math.PI*rake;
  const release = 1-ease(rush,0.72,1);
  const raisedPaw = sweep?.raised ?? (swipe ? wind + (1-wind)*ease(rush,0,0.20)*(1-ease(rush,0.67,1)) : 0);
  const flight = T.MathUtils.clamp((rush-0.055)/0.84,0,1);
  const airborne = pouncing ? 4*flight*(1-flight)*T.MathUtils.lerp(.64,1,ease(Mind.lionTravel[chimera],.05,.45)) : 0;
  const gather = lion ? wind : 0;
  const gallop = ramRun ? Math.sin(Math.PI*rush)**0.5 : 0;
  // The forequarters catch the landing first. The hips follow through, then the
  // animal pushes its chest back up while its planted paws remain on the soil.
  const catchWeight = lion ? (sweeping ? .42 : swipe ? 0.6 : 1)*(ease(rush,0.65,1)+settle) : 0;
  const punch = serpentStrike ? (Mind.state.of(chimera)==="rush" ? ease(rush,0.16,0.62) : settle) : 0;
  const twist = sweep ? Mind.lead[chimera]*sweep.twist : serpentStrike ? 0.37*wind-0.30*punch :
    Mind.lead[chimera]*(swipe ? -0.41*raisedPaw+0.56*rake*(1-ease(rush,0.72,1)) : lion ? 0.16*gather-0.18*airborne-0.12*catchWeight : 0.12*wind-0.14*gallop);
  Mind.sink[chimera] = T.MathUtils.damp(Mind.sink[chimera],serpentStrike ? 0.60 : driver===Ram ? 0.10 : 0,4,dt);
  Mind.standingHeight[chimera] = T.MathUtils.damp(Mind.standingHeight[chimera],stalk?.155:0,7,dt);
  body.position.set(
    0.049*Math.cos(beat)*effort+Mind.lead[chimera]*((sweep ? -.22*sweep.raised : (swipe ? -0.20 : 0.06)*gather)-0.10*catchWeight),
    1.14+Mind.standingHeight[chimera]-Mind.sink[chimera]+0.017*breath+0.034*Math.cos(2*beat)*effort*(1-Mind.lope[chimera])+0.12*suspension-0.065*running +
      0.98*airborne+.13*(sweep?.raised ?? 0)-(pouncing ? 0.37 : 0.30)*wind-0.26*catchWeight-0.13*gallop,
    0.20*wind-0.31*airborne-0.15*catchWeight-0.12*punch);
  body.rotation.set(
    0.043*Math.sin(2*beat)*effort*(1-Mind.lope[chimera])+0.115*rock + (lion ? -0.44*gather+0.58*airborne*(1-2*rush)-0.25*catchWeight : -0.25*wind-0.19*gallop),
    twist+0.073*Math.sin(beat)*effort,
    0.083*Math.cos(beat)*effort-0.12*Mind.turnRate[chimera]+Mind.lead[chimera]*(0.10*catchWeight+0.17*raisedPaw));
  if(grip && hasHead(Lion)) {
    body.position.y-=grip*(.36-.12*liftBoot);
    body.rotation.x-=grip*(.31-.08*liftBoot);
  }
  if(still) {
    body.position.y+=.055*inhale-.055*stare-.062*roar;
    body.position.z+=.10*inhale-.085*roar;
    body.rotation.x+=.105*roar-.085*stare;
  }
  if (bound && leap) {
    // Load into the direction of the push, fold over the hips in flight,
    // then let the chest follow the first paws into the landing.
    const {arc, u, height, gather, catchWeight} = bound;
    const travel=boundLocalTravel(Bounding, chimera);
    body.position.y += height/chimeraSize - .34*gather - .27*catchWeight;
    body.position.addScaledVector(travel,-.12*gather).addScaledVector(boundLandingTravel(Bounding, chimera),.12*catchWeight);
    if (Bounding.kind.of(chimera)==="turnaround") body.rotation.y+=Math.sign(boundYawChange(Bounding, chimera))*(.20*arc-.17*gather);
    const pitch=.19*gather + .30*arc*(1-2*u) - .23*catchWeight;
    body.rotation.x += travel.z*pitch;
    body.rotation.z -= travel.x*pitch;
    if (Bounding.kind.of(chimera)==="sidestep") {
      // Dip over the pushing pair, then bank the rib cage over the catching pair.
      body.position.x+=travel.x*(-.16*gather+.13*catchWeight);
      body.rotation.z+=travel.x*(.16*gather-.21*arc+.10*catchWeight);
    }
  }
  if (Mind.bracedClaw[chimera] && (Mind.state.of(chimera)==="wind" || Mind.state.of(chimera)==="rush")) {
    // Set the far shoulder behind the paw driving the counter.
    body.position.y-=.14*wind;
    body.position.x-=Mind.lead[chimera]*.12*wind;
    body.rotation.z+=Mind.lead[chimera]*.12*wind;
  }
  if (impact) {
    carryBlowPose(ChimeraBlow, chimera, body);
    const give=ChimeraBlow.force[chimera]*impactPulse(ChimeraBlow.age[chimera],0.042,blowDuration(ChimeraBlow, chimera));
    const legHit=ChimeraBlow.region.of(chimera)==="foreleg" || ChimeraBlow.region.of(chimera)==="hindleg";
    body.position.x += give*(0.14*ChimeraBlow.direction.x[chimera]-(legHit ? 0.10*Math.sign(ChimeraBlow.point.x[chimera]) : 0));
    body.position.y += give*(0.08*ChimeraBlow.direction.y[chimera]-(legHit ? 0.22 : 0.08));
    body.position.z += give*0.13*ChimeraBlow.direction.z[chimera];
  }
  // Fore and hind girdles counter-rotate under alternating paw loads.
  // In flight the lumbar arch lengthens as the hind legs finish extending.
  const strideBend = Math.sin(beat)*effort*(1-0.66*Mind.lope[chimera]);
  const bank = Math.cos(beat)*effort*(1-0.55*Mind.lope[chimera]);
  const flex = 0.19*wind - 0.26*airborne + 0.20*catchWeight + 0.10*gallop + 0.16*suspension - .10*inhale - .09*bellow
    + (bound ? .20*bound.gather-.22*bound.arc+.17*bound.catchWeight : 0);
  const turn = T.MathUtils.clamp(Mind.turnRate[chimera],-1,1);
  shoulders.rotation.set(-flex+0.05*bank,0.14*strideBend+0.16*turn+0.43*twist,
    0.10*bank+0.10*Mind.lead[chimera]*raisedPaw);
  ribs.rotation.set(0.04*breath+0.30*flex,0.055*strideBend+0.09*turn,0.03*bank);
  pelvis.rotation.set(0.74*flex-0.05*bank,-0.14*strideBend-0.18*turn-0.36*twist,-0.09*bank);
  // Rotate around each anatomical center while retaining body-space bind coordinates.
  for (const [frame,z] of [[shoulders,-0.72],[ribs,0],[pelvis,0.77]] as const) {
    if (impact) bendWithBlow(ChimeraBlow, chimera, frame, z);
    frame.position.set(0,0,-z).applyQuaternion(frame.quaternion);
    frame.position.z+=z;
    frame.updateMatrix();
  }
  // A deep serpent crouch can put the shoulder so low that even a fully
  // folded neck cannot clear the lion's jaw. Carry the weight on the
  // forelegs here, before solving planted paws and skinning the rib cage.
  if(hangs(Lion)) {
    const rise=hanging[Lion].minimumMountHeight-shoulders.localToWorld(lionShoulder.clone()).y;
    if(rise>0) {
      const lift=v(0,rise*ease(rise,0,.15)/chimeraSize,0)
        .applyQuaternion(body.getWorldQuaternion(new T.Quaternion()).invert());
      shoulders.position.add(lift);
      ribs.position.addScaledVector(lift,.48);
      shoulders.updateMatrix();
      ribs.updateMatrix();
    }
  }
  const unpitch = body.quaternion.clone().invert();
  root.updateWorldMatrix(true,false);
  // Where this bound goes is the same for all four paws.
  const travel=(leap ? boundLocalTravel(Bounding, chimera) : undefined), landing=(leap ? boundLandingTravel(Bounding, chimera) : undefined);
  for (const {i,hip,knee,ankle,paw,rear,side,offset:gaitOffset} of legs) {
    const k=chimera*4+i, planted=Legs.planted.at(k), from=Legs.from.at(k), to=Legs.to.at(k), {stepping,landed,brace,pivotStep}=Legs;
    // The hind pair initiates the bound; the leading forepaw lands last.
    const canterOffset = rear ? (side<0 ? -0.03 : 0.81) : (side<0 ? -0.46 : 0.65);
    const cycle = (1+Mind.gaits[chimera]+T.MathUtils.lerp(gaitOffset,canterOffset,Mind.lope[chimera]))%1;
    const mount=lionMounts[i];
    hip.position.copy(mount);
    const home = v(mount.x+side*(rear?.018:.048),.044,mount.z+(rear?.115:.025));
    const anchor = root.localToWorld(home.clone());
    if (!Legs.initialized[k] || planted.distanceToSquared(anchor)>36) {
      planted.copy(anchor);
      stepping[k]=0;
      Legs.initialized[k]=Number(dt>0);
    }
    if (approaching && !(raisedPaw>0 && !rear && side===Mind.lead[chimera]) && !stepping[k] && cycle>=duty && (Legs.previousCycle[k]<duty || planted.distanceTo(anchor)>0.26)) {
      from.copy(planted);
      const swingTime = (1-cycle)*stride/(duty*Math.max(0.25,cadence));
      const ahead = home.clone().applyAxisAngle(up,T.MathUtils.clamp(Mind.turnRate[chimera]*swingTime,-0.42,0.42));
      const advance = pace*swingTime/chimeraSize;
      ahead.z -= (grip ? -1 : 1)*(advance + 0.5*stride*Math.min(1,pace/1.5));
      to.copy(root.localToWorld(ahead));
      stepping[k]=1;
    }
    let plantedStep = false;
    let lift = 0;
    if (stepping[k] && still) {
      // Finish the last suspended step even though travel has ceased.
      planted.lerpVectors(from,to,ease(still,0,.22));
      if(still>=.22) { stepping[k]=0; plantedStep=true; }
    } else if (stepping[k]) {
      if (cycle<duty || !approaching) {
        if (approaching) {
          planted.copy(to);
          plantedStep = true;
        }
        stepping[k]=0;
      } else {
        const t = (cycle-duty)/(1-duty);
        lift = Math.sin(Math.PI*t);
        planted.lerpVectors(from,to,ease(t,0,1));
        planted.y+=(0.17+0.14*Mind.lope[chimera])*chimeraSize*lift*(1.28-0.56*t);
      }
    }
    Legs.previousCycle[k]=cycle;
    const target = root.worldToLocal(planted.clone());
    if (!stalk && !stepping[k]) {
      target.y=T.MathUtils.damp(target.y,home.y,18,dt);
    }
    if (leap && bound && travel && landing) {
      const leading=T.MathUtils.clamp(.5+.5*(travel.x*side+travel.z*(rear ? 1 : -1)),0,1);
      const releaseAt=boundTakeoff(Bounding, chimera)-.045-.17*leading;
      const landingLead=T.MathUtils.clamp(.5+.5*(landing.x*side+landing.z*(rear ? 1 : -1)),0,1);
      const contactAt=boundTouchdown(Bounding, chimera)+.080*(1-landingLead);
      const open=ease(Mind.timer[chimera],releaseAt,releaseAt+.13);
      const reach=ease(Mind.timer[chimera],contactAt-.16,contactAt);
      const tuck=Math.sin(Math.PI*bound.u)*(rear ? .54 : .37);
      const extension=.22*bound.arc*(2*bound.u-1);
      const folded=home.clone().addScaledVector(travel, extension);
      folded.y+=bound.height/chimeraSize+tuck+.10*(1-leading)*Math.sin(Math.PI*open);
      folded.z+=tuck*(rear ? -.51 : .47);
      if(Bounding.kind.of(chimera)==="sidestep")
        folded.x+=travel.x*(.28*leading*bound.arc-.13*(1-leading)*tuck);
      target.copy(root.worldToLocal(from.clone())).lerp(folded,open);
      target.lerp(root.worldToLocal(to.clone()),reach);
      const pushing=Math.abs(travel.x)>Math.abs(travel.z) ? travel.x*side<0 : (rear ? travel.z<0 : travel.z>0);
      const catching=Math.abs(landing.x)>Math.abs(landing.z) ? landing.x*side>0 : (rear ? landing.z>0 : landing.z<0);
      if (Mind.timer[chimera]>=boundTakeoff(Bounding, chimera) && Mind.timer[chimera]-dt<boundTakeoff(Bounding, chimera) && pushing)
        fx.chimeraPaw(from,"push",boundTravelYaw(Bounding, chimera),boundSpeed(Bounding, chimera));
      if (Mind.timer[chimera]>=contactAt && !landed[k]) {
        landed[k]=1;
        if (catching) fx.chimeraPaw(to,"land",boundTravelYaw(Bounding, chimera),boundSpeed(Bounding, chimera));
      }
      lift=tuck;
    } else if (sweep && !rear && side===Mind.lead[chimera]) {
      // Keep the supporting paws planted while the free paw opens, extends
      // around the shoulder, then catches the animal's weight out in front.
      const plant=root.worldToLocal(from.clone());
      const catchStep=ease(rush,.72,1);
      plant.lerp(home.clone().add(v(-side*.20,0,-.34)),catchStep);
      target.copy(plant).lerp(v(side*sweep.x,sweep.y,sweep.z),sweep.raised);
    } else if (swipe && !rear && side===Mind.lead[chimera] && (Mind.state.of(chimera)==="wind" || Mind.state.of(chimera)==="rush")) {
      // Lift the attacking shoulder, open the paw outside the chest, then
      // rake across the midline. The opposite forepaw carries the chest.
      const follow = rake*release;
      const goal = home.clone().add(v(side*(0.76*Math.cos(sweepArc)*raisedPaw-0.19*follow),
        raisedPaw*(0.93-0.47*rake)+0.10*Math.sin(sweepArc),
        -.18*raisedPaw-.14*follow));
      goal.z=T.MathUtils.lerp(goal.z,-Mind.swipeReach[chimera],Math.sin(sweepArc));
      target.copy(root.worldToLocal(from.clone())).lerp(goal,Math.max(wind,ease(rush,0,0.13)));
    } else if (pouncing && Mind.state.of(chimera)==="rush" && !landed[k]) {
      // Trail the toes after push-off, fold the hock under the belly,
      // then catch on one forepaw while the hindquarters are still moving.
      const contact = rear ? (side===Mind.lead[chimera] ? 0.995 : 0.96) : (side===Mind.lead[chimera] ? 0.85 : 0.91);
      const swing = Math.min(1,rush/contact);
      const tuck = Math.sin(Math.PI*swing);
      const reach = ease(swing,rear ? 0.24 : 0.16,rear ? 0.85 : 0.64);
      const takeoff = ease(swing,rear ? 0.075 : 0,rear ? 0.35 : 0.16);
      const pawZ = rear ? 0.85-1.20*reach : 0.22-(side===Mind.lead[chimera] ? 1.03 : 0.83)*reach;
      target.copy(root.worldToLocal(from.clone()));
      target.lerp(home.clone().add(v(side*0.075,tuck*(rear ? 1.40 : 1.07),pawZ)),takeoff);
      if(rush>=contact) {
        landed[k]=1;
        if(!rear) fx.chimeraPaw(root.localToWorld(target.clone()),"land",root.rotation.y,headProfiles[Lion].speed*Mind.lionTravel[chimera]);
      }
    } else if (ramRun) {
      // Paired hind push, then staggered fore contacts in a transverse gallop.
      const offset = (rear ? 0.04 : 0.55)+(side===Mind.lead[chimera] ? 0.09 : 0);
      const phase = (Mind.gaits[chimera]+offset)%1;
      const previous=(lastGait+offset)%1;
      plantedStep = phase < previous;
      if(rear && previous<duty && phase>=duty && pace>1.5)
        fx.chimeraPaw(paw.getWorldPosition(v()),"push",root.rotation.y,pace);
      const flight = Math.max(0,(phase-duty)/(1-duty));
      lift=Math.sin(Math.PI*flight);
      const reach = phase<duty ? phase/duty-0.5 : 0.5-ease(flight,0,1);
      target.lerp(home.clone().add(v(0,0.43*lift,stride*reach)),ease(rush,0,0.12));
    }
    // Replant a supporting paw when turning during the tell would pull
    // the shoulder too far from its foothold. Diagonal pairs step in turn.
    if (lion && Mind.state.of(chimera)==="wind" && (rear || pouncing || side!==Mind.lead[chimera])) {
      const phase=Mind.timer[chimera]/profileOf().wind;
      const first=rear ? side===Mind.lead[chimera] : side!==Mind.lead[chimera];
      const start=first ? .13 : .45;
      if(!pivotStep.on[k] && phase>=start && phase<start+.18 &&
          Math.abs(root.rotation.y-Mind.lionStartYaw[chimera])>.13 && planted.distanceTo(anchor)>.34) {
        putRow(pivotStep,k,{from:planted,to:anchor,start:Mind.timer[chimera]});
        stepping[k]=0;
      }
      if(pivotStep.on[k]) {
        const u=T.MathUtils.clamp((Mind.timer[chimera]-pivotStep.start[k])/.19,0,1);
        const plant=pivotStep.from.at(k).clone().lerp(pivotStep.to.at(k),ease(u,0,1));
        plant.y+=.16*Math.sin(Math.PI*u);
        target.copy(root.worldToLocal(plant));
      }
    } else pivotStep.on[k]=0;
    if (brace.on[k] && impact && !missing(ChimeraBlow.footworkAge[chimera])) {
      const progress=ease(ChimeraBlow.footworkAge[chimera],brace.begin[k],brace.finish[k]);
      planted.lerpVectors(brace.start.at(k),brace.end.at(k),progress);
      planted.y+=brace.lift[k]*Math.sin(Math.PI*progress);
      target.copy(root.worldToLocal(planted.clone()));
      if (progress>=1 && !brace.landed[k]) {
        brace.landed[k]=1;
        if(brace.lift[k]>0.08) fx.chimeraPaw(planted,"step",root.rotation.y,1.6*ChimeraBlow.force[chimera]);
      }
    }
    if (!stalk) planted.copy(root.localToWorld(target.clone()));
    if (plantedStep) fx.chimeraPaw(planted,"step",root.rotation.y,pace);
    if(grip && !hasHead(Lion) && !rear && side>0)
      target.lerp(v(.22,.06+.09*liftBoot,-1.08),grip);
    const padPressure=1-ease(target.y,.07,.25);
    // The feline scapula glides across the ribs as the paw reaches out.
    // The thorax hangs between the two loaded forelimbs during support.
    if(!rear){
      hip.position.z+=T.MathUtils.clamp(.19*(target.z-home.z),-.085,.08);
      hip.position.y+=(.025*lift-.018*padPressure)*effort;
    }
    const girdle = rear ? pelvis : shoulders;
    target.sub(body.position).applyQuaternion(unpitch).sub(girdle.position)
      .applyQuaternion(girdle.quaternion.clone().invert()).sub(hip.position);
    // Solve lateral placement too, so the planted foot remains fixed on a turn.
    const roll = Math.atan2(target.x,-target.y);
    const down=Math.hypot(target.x,target.y);
    const shin=shinLength(rear), pastern=pasternLength(rear);
    const toeOff = approaching ? Math.sin(Math.PI*T.MathUtils.clamp((cycle-duty*0.67)/(duty*0.33),0,1)) : 0;
    const basePitch=body.rotation.x+girdle.rotation.x;
    const anklePitch=(rear ? 0.54 : 0.12) - basePitch + 0.28*toeOff -
      (rear ? 0.87 : 0.72)*lift + airborne*(rear ? -0.94 : 0.35);
    // Solve the elbow/stifle to the ankle; the final link sets the toe angle.
    const ankleDown=down-pastern*Math.cos(anklePitch);
    const ankleZ=target.z+pastern*Math.sin(anklePitch);
    const upper=-knee.position.y;
    const dist=T.MathUtils.clamp(Math.hypot(ankleDown,ankleZ),0.19,upper+shin-0.001);
    const bend=Math.acos(T.MathUtils.clamp((dist*dist-upper**2-shin**2)/(2*upper*shin),-1,1))*(rear ? -1 : 1);
    const swing=Math.atan2(-ankleZ,ankleDown)-Math.atan2(shin*Math.sin(bend),upper+shin*Math.cos(bend));
    hip.rotation.set(swing,0,roll);
    knee.rotation.set(bend,0,0);
    ankle.rotation.set(anklePitch-swing-bend,0,0);
    const wrist = swipe && !rear && side===Mind.lead[chimera] ? raisedPaw*(0.90-1.70*rake) : 0;
    paw.rotation.set(-anklePitch-basePitch+lift*0.58+airborne*(rear ? -0.57 : 0.28)+wrist,
      -side*0.43*wrist,-roll-body.rotation.z-girdle.rotation.z);
    const rakeLoad=!rear && side===Mind.lead[chimera] ? raisedPaw : 0;
    ChimeraPose.pawLoads.at(k).set(padPressure*(1-lift),Math.max(rakeLoad,swipe?0:toeOff*.32));
    if(sweep && !rear && side===Mind.lead[chimera]) {
      const spread=new T.Quaternion().setFromEuler(new T.Euler(
        .16-.51*sweep.arc,-side*sweep.angle,-side*(.23+.20*sweep.arc),"YXZ"));
      const parent=ankle.getWorldQuaternion(new T.Quaternion());
      spread.premultiply(root.quaternion).premultiply(parent.invert());
      paw.quaternion.slerp(spread,sweep.raised);
    }
  }
  const bite = pouncing ? ease(rush,0.43,0.62)*(1-ease(rush,0.81,1)) : 0;
  const low = Math.max(wind,airborne,catchWeight,settle,gallop);
  if(!hangs(Lion)) {
    const neck=necks[Lion];
    neck.position.set(lionShoulder.x,lionShoulder.y-.32*low,lionShoulder.z-.27*bite);
    neck.rotation.set(.055*breath-.10*rock+.18*gather-1.04*bite-.82*catchWeight,
      -.12-.7*twist+Mind.lead[chimera]*(.26*gather-.12*bite),0);
    if(grip){
      neck.rotation.y*=1-grip;
      neck.rotation.x-=grip*(.72-.27*liftBoot);
      neck.position.y-=grip*.07;
    }
    if(entrance) {
      neck.rotation.y+=(.12+ChimeraEntrance.look[chimera])*ease(still,0,.32)*(1-ease(still,roarEnd-.5,roarEnd));
      neck.rotation.x+=.43*bellow-.02*stare+.08*inhale;
      neck.position.z-=.085*stare+.12*roar;
    }
    if(bite>0) {
      // Drive the muzzle from the shoulder into the committed chest-height
      // target as the forequarters descend. Keep the neck inside its range.
      const muzzle=heads[Lion].localToWorld(v(0,-.17,-.44));
      const axis=shoulders.worldToLocal(muzzle).sub(neck.position).normalize();
      const desired=shoulders.worldToLocal(Mind.lionAim.at(chimera).clone()).sub(neck.position).normalize();
      const angle=axis.angleTo(desired);
      const rotation=new T.Quaternion().setFromUnitVectors(axis,desired);
      rotation.slerp(identityRotation,1-bite*Math.min(1,.75/Math.max(.001,angle)));
      neck.quaternion.premultiply(rotation);
    }
  }
  if(hasHead(Ram)) {
    const loading=driver===Ram && Mind.state.of(chimera)==="wind";
    const brace=loading ? ease(wind,.08,.88) : ramRun ? 1-.5*ease(rush,.66,1) : driver===Ram ? .5*settle : 0;
    const lift=loading ? .24*Math.sin(Math.PI*ease(wind,0,.52)) : 0;
    const nod=effort*(.12*Math.sin(2*beat-.6)*(1-Mind.lope[chimera])-.18*rock);
    poseRamNeck(RamNeck,chimera,{neck:necks[Ram],skull:heads[Ram]},dt,player,chimeraAge(),{nod,bank:-.14*bank,brace,lift,
      watchFlank:stalk && !leap && Mind.stagger[chimera]===0 && hasHead(Lion)});
    const skull=heads[Ram];
    if (impact) carryBlowPose(ChimeraBlow, chimera, skull);
    // Rotate about the atlas joint, keeping the poll seated in the neck.
    skull.position.copy(ramHeadCenter).sub(ramJoint).applyQuaternion(skull.quaternion).add(ramJoint);
  }
  if (hasHead(Lion)) {
    const gape=Math.max(gather,airborne)*(1-bite);
    jaws[Lion]!.rotation.set(.145+.035*bite-(sweeping?.73:swipe?.54:1.03)*gape-.023*breath-.14*inhale-1.05*bellow
      -.58*grip*(1-.84*liftBoot),0,0);
  }
  if (hasHead(Serpent)) jaws[Serpent]!.rotation.set(-0.04-(serpentStrike ? 0.60*wind+0.32*punch : 0.03*breath),0,0);
  if (impact) {
    const headWave=ChimeraBlow.force[chimera]*impactPulse(ChimeraBlow.age[chimera],ChimeraBlow.region.of(chimera)==="muzzle" ? 0 : 0.082,blowDuration(ChimeraBlow, chimera));
    for(const [i,neck] of necks.entries()) {
      if(hangs(i)) continue;
      carryBlowPose(ChimeraBlow, chimera, neck);
      const localHit=ChimeraBlow.face[chimera]===i;
      neck.rotateY(-ChimeraBlow.direction.x[chimera]*headWave*(localHit ? 0.50 : 0.13));
      neck.rotateX(ChimeraBlow.direction.y[chimera]*headWave*(localHit ? 0.43 : 0.09));
    }
    if(hasHead(Lion)) {
      const jaw=jaws[Lion]!;
      carryBlowPose(ChimeraBlow, chimera, jaw);
      jaw.rotation.x-=headWave*(ChimeraBlow.face[chimera]===0 ? 0.39 : 0.11);
    }
  }
  trunk.update(body);
  if (hasHead(Serpent)) poseSerpent(dt, pace, wind, rush, player);
  else slackSerpent(dt);
}

function poseSerpent(dt: number, pace: number, wind: number, rush: number, player?: T.Vector3) {
  const {snake,snakeContact,parts:{root,pelvis,tail}}=chimeraRig();
  const striking = Mind.attackHead[chimera]===Serpent && Mind.state.of(chimera)!=="stalk" && !Bounding.has(chimera);
  const coil = striking ? wind : 0;
  const extension = !striking ? 0 : Mind.state.of(chimera) === "rush" ? ease(rush,0.16,0.61)
    : Mind.state.of(chimera) === "rest" ? 1-ease(Mind.timer[chimera],0.12,0.85) : 0;
  Mind.snakeBeat[chimera] += dt*(2.15 + 0.18*pace);
  const wave = Mind.snakeBeat[chimera];
  const free = 1-Math.max(coil,extension);
  const rootYaw = root.rotation.y;
  const muzzle = v(1.20 + 0.42*Math.sin(wave)*free + 0.24*coil,
    1.60 + 0.23*Math.sin(wave*0.72)*free + 0.32*coil,
    -0.30 + 0.39*Math.cos(wave*0.86)*free + 0.40*coil);
  // Route the coil around the target's side of the haunches before release.
  // The bite then follows the aim captured at windup, including behind the hips.
  const prepare=striking ? (Mind.state.of(chimera)==="wind" ? coil : Mind.state.of(chimera)==="rush" ? 1 : 1-ease(Mind.timer[chimera],.12,.85)) : 0;
  const side=Mind.serpentSide[chimera];
  const aimDir=v(Mind.serpentAim.x[chimera],0,Mind.serpentAim.z[chimera]-1.16).normalize();
  const cocked=v(side*1.30,1.88,1.08+.55*aimDir.z);
  muzzle.lerp(cocked,prepare).lerp(v(Mind.serpentAim.x[chimera],.47,Mind.serpentAim.z[chimera]),extension);
  const worldHead = root.localToWorld(muzzle.clone());
  const focus = striking
    ? root.localToWorld(v(Mind.serpentAim.x[chimera],0.47,Mind.serpentAim.z[chimera]))
    : player?.clone().add(v(0,1.0,0));
  const sight = focus ? focus.sub(worldHead) : v(0,0,-1);
  // At full extension the nose has arrived at the target. Keep looking
  // down the line of the bite through contact instead of looking backwards.
  if (extension>0.70) sight.copy(v(Mind.serpentAim.x[chimera]-cocked.x,-.9,Mind.serpentAim.z[chimera]-cocked.z).applyAxisAngle(up,rootYaw));
  const desiredYaw = Math.atan2(-sight.x,-sight.z) + free*(0.35*Math.sin(wave*0.91)+0.14*Math.sin(wave*1.69));
  if (!Number.isFinite(Mind.gazeYaw[chimera]) || dt===0) Mind.gazeYaw[chimera] = desiredYaw;
  const yawError = desiredYaw-Mind.gazeYaw[chimera];
  Mind.gazeYaw[chimera] += Math.atan2(Math.sin(yawError),Math.cos(yawError))*(-Math.expm1(-dt*(striking ? 14 : 4.1)));
  const pitch = T.MathUtils.clamp(Math.atan2(sight.y,Math.hypot(sight.x,sight.z)),-0.87,0.56);
  Mind.gazePitch[chimera] = T.MathUtils.damp(Mind.gazePitch[chimera],pitch+0.12*Math.sin(wave)*free,6,dt);
  const heading = new T.Euler(Mind.gazePitch[chimera],Mind.gazeYaw[chimera]-rootYaw,0.08*Math.sin(wave-0.5)*free,"YXZ");
  const gaze = v(0,0,-1).applyEuler(heading);
  const base = v(0,1.32,1.16);
  // Successive bends crest at different times. A turn drags the middle
  // loop behind the hips while the last neck segment leads into the gaze.
  const curl = (phase: number) => Math.sin(wave-phase)*free;
  const bend = T.MathUtils.clamp(Mind.turnRate[chimera],-1,1)*0.36;
  const curve = new T.CatmullRomCurve3([
    base,
    v(0.40+0.21*curl(3.2)-bend,base.y+0.10,1.91+0.17*curl(2.8)).lerp(v(side*.38,1.44,1.86),prepare),
    v(1.11+0.42*curl(2.2)-bend,1.18+0.20*curl(2.4),1.28)
      .lerp(v(side*(1.13+.26*coil),1.46,1.40+.45*aimDir.z*extension),prepare),
    v(1.16+0.35*curl(1.12)+0.30*coil,1.52+0.26*curl(1.6)-0.67*extension,
      0.51+0.30*curl(1.4)).lerp(v(side*1.46,1.54,1.12+.5*aimDir.z)
        .lerp(v(Mind.serpentAim.x[chimera],.80,Mind.serpentAim.z[chimera]),.64*extension),prepare),
    muzzle.clone().addScaledVector(gaze,-0.35),
    muzzle,
  ]);
  curve.arcLengthDivisions=36;
  // The curve is the posture the muscles are trying to hold. Transport it
  // with the pelvis, then let inertia and gravity determine the visible skin.
  pelvis.updateWorldMatrix(true,false);
  const welded=v(), neutral=v(), carried=v();
  const baseTravel=pelvis.localToWorld(v(0,.18,1.16)).sub(root.localToWorld(base.clone()));
  const count=tail.length;
  for(let i=0;i<=count;i++) {
    const t=i/count, sample=curve.getPointAt(t,neutral);
    welded.copy(sample); welded.y-=1.14; welded.applyMatrix4(pelvis.matrixWorld);
    neutral.applyMatrix4(root.matrixWorld);
    carried.copy(neutral).add(baseTravel).lerp(welded,1-.73*t);
    snake.goals[i].copy(carried).lerp(neutral,extension*t*t);
    snake.drive[i]=1+.8*(1-t)**2+extension*8*t**3;
  }
  snake.advance(dt,48+170*extension,5.4+9*extension,8.2,snakeContact);
  drawSnake(heading,extension);
}

function slackSerpent(dt:number) {
  const {snake,snakeContact,parts:{pelvis}}=chimeraRig();
  // With no muscle left, only the root of the tail still has somewhere to be.
  const {goals,lastGoals}=snake;
  pelvis.localToWorld(goals[0].set(0,.18,1.16));
  for(let i=1;i<goals.length;i++) goals[i].copy(lastGoals[i]);
  snake.advance(dt,0,3.4,16,snakeContact);
  drawSnake();
}

function drawSnake(heading?:T.Euler,extension=0) {
  const {snake,parts:{root,body,pelvis,tail,heads}}=chimeraRig();
  const inverse=root.matrixWorld.clone().invert();
  const points=snake.points, forward=v(0,0,-1);
  const previous=points[0].clone().applyMatrix4(inverse),next=v(), link=v();
  const side=v(1,0,0).applyQuaternion(pelvis.quaternion).applyQuaternion(body.quaternion);
  const basis=new T.Matrix4(), back=v(), vertical=v();
  for(let i=0;i<tail.length;i++) {
    next.copy(points[i+1]).applyMatrix4(inverse);
    link.subVectors(next,previous);
    const node=tail[i];
    node.position.lerpVectors(previous,next,.5);
    node.scale.z=link.length()/.32;
    link.normalize(); back.copy(link).negate();
    side.addScaledVector(back,-side.dot(back));
    if(side.lengthSq()<.001) side.crossVectors(up,back);
    side.normalize();
    node.quaternion.setFromRotationMatrix(basis.makeBasis(side,vertical.crossVectors(back,side),back));
    previous.copy(next);
  }
  const head=heads[Serpent];
  head.position.copy(next);
  if(heading) {
    head.quaternion.setFromEuler(heading);
    const gaze=forward.clone().applyQuaternion(head.quaternion);
    const swing=new T.Quaternion().setFromUnitVectors(gaze,link);
    head.quaternion.premultiply(new T.Quaternion().slerp(swing,.40*(1-extension)));
  }else{
    head.quaternion.setFromUnitVectors(forward,link);
  }
}

// ---- Severed heads
const sample = v();
export function settleHeads(dt:number) {
  for(const [i,head] of chimeraRig().hanging.entries()) if(hangs(i)) head.update(dt);
  placeSkin();
  observeHeads(dt);
}
// How fast each head and the body are going, for when a neck is cut.
export function observeHeads(dt:number) {
  const {body,heads}=chimeraRig().parts, {lastMass,massVelocity}=ChimeraPose;
  const lastCenter=ChimeraPose.lastCenter.at(chimera), carried=ChimeraPose.velocity.at(chimera);
  const center=sample.setFromMatrixPosition(body.matrixWorld);
  if(dt>0 && dt<=.20 && center.distanceToSquared(lastCenter)<9) {
    const velocity=v().subVectors(center,lastCenter).multiplyScalar(1/dt).clampLength(0,16);
    carried.lerp(velocity,1-Math.exp(-30*dt));
  } else carried.set(0,0,0);
  lastCenter.copy(center);
  for(let i=0;i<2;i++) {
    const point=sample.copy(massCenters[i]).applyMatrix4(heads[i].matrixWorld), k=chimera*2+i, last=lastMass.at(k);
    if(dt>0 && dt<=.20 && point.distanceToSquared(last)<16)
      massVelocity.at(k).lerp(v().subVectors(point,last).multiplyScalar(1/dt),1-Math.exp(-25*dt));
    else massVelocity.at(k).set(0,0,0);
    last.copy(point);
  }
}
