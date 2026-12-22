import { Euler, FramebufferTexture, Group, MathUtils, Quaternion, ShaderMaterial, Vector3, type PerspectiveCamera, type WebGLRenderer } from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { Clearing } from "./worldSeed";
import type { Figure } from "./figures";
import { startingHour, sunriseHour } from "./dayNight";
import type { RunPose } from "./motion";

const {lerp, smootherstep:ease}=MathUtils;
const firstLight=6.4, stepTime=.53, steps=9, bendAt=firstLight+stepTime*steps+.14;
const graspAt=bendAt+.87, liftAt=graspAt+.2, standAt=liftAt+1.12;
const end=standAt+.63;
const dissolveTime=.68;
export const approachDistance=5.8;
const braking=1.2, stepLength=approachDistance/(steps-braking/2);

// Each foot owns one fixed landing point for just over half its cycle.
// Roll off the toe, lift through the passing leg and settle on the heel.
// The last two contacts open out to the exact stance used by the pickup.
function walkFoot(index:number,beat:number,travel:number){
  const sign=index ? 1 : -1;
  const plant=2*Math.floor((beat-index)/2)+index;
  const age=beat-plant;
  const swing=MathUtils.clamp((age-1.15)/.85,0,1);
  const advance=ease(swing,0,1);
  const last=plant>=steps-1, closing=plant+2>=steps-1;
  const rest=approachDistance+.014+sign*.041;
  const start=last ? rest : (plant+.535)*stepLength;
  const next=closing ? rest : start+2*stepLength;
  const toe=last ? 0 : ease(age,.8,1.23)*(1-ease(swing,.1,.74));
  const heel=(last ? 0 : 1-ease(age,0,.2))+(closing ? 0 : ease(swing,.62,.97));
  const lift=Math.sin(Math.PI*swing)**2;
  return {
    side:sign*lerp(.115,.202,last ? 1 : closing ? advance : 0),
    reach:lerp(start,next,advance)-travel+.045*toe,
    lift:.077*toe+.011*heel+(closing ? .06 : .084)*lift,
    pitch:.135*heel-.41*toe-.19*lift,
  };
}

// Hours stay unwrapped across midnight. Linger on either side of the
// horizon, spending less of the shot on full daylight or the dark hours.
export function returnHour(from:number, elapsed:number) {
  const sunrise=from<sunriseHour ? sunriseHour : sunriseHour+24;
  if(elapsed>=firstLight)
    return sunrise+(startingHour-sunriseHour)*ease(elapsed,firstLight,end);
  const dusk=Math.max(from,sunrise-12);
  const night=Math.max(from,sunrise-10.8);
  const morning=Math.max(from,sunrise-1.25);
  const t=elapsed/firstLight;
  const start=from<dusk ? 0 : from<night ? .15 : from<morning ? .35 : .70;
  const u=lerp(start,1,t);
  if(u<.15)return lerp(from,dusk,ease(u,0,.15));
  if(u<.35)return lerp(dusk,night,ease(u,.15,.35));
  if(u<.70)return lerp(night,morning,ease(u,.35,.70));
  return lerp(morning,sunrise,ease(u,.70,1));
}

export class DawnReturn {
  readonly grip = new Vector3();
  readonly tip=new Vector3();
  readonly rotation = new Quaternion();
  readonly stand:Vector3;
  readonly back:Vector3;
  readonly yaw:number;
  private readonly eye:Vector3;
  private readonly target:Vector3;
  private readonly initialYaw:number;
  private readonly bearing:number;
  private readonly rest=new Group();
  private readonly startZoom:number;
  private readonly arms;
  private readonly arc=new Euler();
  private readonly turn=new Quaternion();
  private readonly rootTurn=new Quaternion();
  private readonly at=new Vector3();
  private readonly pose:RunPose={phase:0,lean:0,bank:0,travelAngle:0,carry:0,brace:0};
  private readonly dock;
  private readonly changeAt:number;
  private changed=false;
  private previous?:FramebufferTexture;
  private dissolve?:FullScreenQuad;
  elapsed=0;
  get hour(){return returnHour(this.from,this.elapsed);}
  get faded(){return ease(this.elapsed,.38,firstLight-.82);}
  get walking(){return this.elapsed>=firstLight;}
  get finished(){return this.elapsed>=end;}
  get lifting(){return this.elapsed>=liftAt;}
  get bladeWeight(){return ease(this.elapsed,0,1.4);}

  constructor(private hero:Figure, private from:number, camera:PerspectiveCamera, target:Vector3,
    clear:(stand:Vector3,back:Vector3)=>boolean) {
    // Death after midnight has less darkness left before sunrise.
    this.changeAt=from<sunriseHour || from>=19.6 ? 1.5 : from>=18.4 ? 2.62 : 3.18;
    const weapon=hero.bladeTip.parent!;
    weapon.getWorldPosition(this.grip);
    hero.bladeTip.getWorldPosition(this.tip);
    weapon.getWorldQuaternion(this.rotation);
    this.dock={grip:this.grip,rotation:this.rotation};
    this.arms=["left","right"].map(side=>[
      hero.root.getObjectByName("arm-"+side)!, hero.root.getObjectByName("forearm-"+side)!,
    ]);
    this.startZoom=camera.zoom;
    this.eye=camera.position.clone();
    this.target=target.clone();
    const offset=this.eye.clone().sub(target);
    this.initialYaw=Math.atan2(offset.x,offset.z);
    // Approach the hilt from the side, keeping the blade beyond the
    // right boot. Prefer a dry lane that can also take the opening lift.
    const axis=new Vector3(0,1,0).applyQuaternion(this.rotation);
    const side=Math.atan2(-axis.z,axis.x);
    let yaw=side;
    this.back=new Vector3();
    this.stand=new Vector3();
    for (const angle of [.28,.04,-.23,.56,-.49,.8,-.72,1.03,-.98,.28]) {
      yaw=side-angle;
      this.back.set(Math.sin(yaw),0,Math.cos(yaw));
      this.stand.copy(this.grip).setY(0).addScaledVector(this.back,.47);
      this.stand.x-=.065*this.back.z;
      this.stand.z+=.065*this.back.x;
      if(clear(this.stand,this.back))break;
    }
    const delta=yaw-this.initialYaw;
    this.bearing=Math.atan2(Math.sin(delta),Math.cos(delta));
    this.yaw=this.initialYaw+this.bearing;
  }

  // Hold one already-resolved frame on the GPU while the surrounding
  // landscape changes. The living field continues to render underneath.
  blendNight(renderer:WebGLRenderer,swap:(shot:DawnReturn)=>void){
    if(this.elapsed<this.changeAt)return;
    if(!this.changed){
      this.changed=true;
      const {width,height}=renderer.domElement;
      this.previous=new FramebufferTexture(width,height);
      renderer.copyFramebufferToTexture(this.previous);
      this.dissolve=new FullScreenQuad(new ShaderMaterial({
        transparent:true,depthTest:false,depthWrite:false,
        uniforms:{still:{value:this.previous},weight:{value:1}},
        vertexShader:`varying vec2 at;
          void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}`,
        fragmentShader:`uniform sampler2D still; uniform float weight; varying vec2 at;
          void main(){gl_FragColor=vec4(texture2D(still,at).rgb,weight);}`,
      }));
      swap(this);
      return;
    }
    if(!this.dissolve)return;
    const age=this.elapsed-this.changeAt;
    if(age>=dissolveTime){this.dropStill();return;}
    const material=this.dissolve.material as ShaderMaterial;
    material.uniforms.weight.value=1-ease(age,0,dissolveTime);
    const clear=renderer.autoClear;
    renderer.autoClear=false;
    try{this.dissolve.render(renderer);}
    finally{renderer.autoClear=clear;}
  }

  private dropStill(){
    this.previous?.dispose();
    this.dissolve?.material.dispose();
    this.dissolve?.dispose();
    this.previous=this.dissolve=undefined;
  }

  clearing(){
    const area=new Clearing(this.grip.x,this.grip.z);
    const {x,z}=this.stand, dx=this.back.x, dz=this.back.z;
    // Keep the approach and reward platform unobstructed.
    const blocks=(u:number,v:number)=>{
      const along=(u-x)*dx+(v-z)*dz, side=(u-x)*dz-(v-z)*dx;
      return area.contains(u,v) || (along>=-6.6 && along<=approachDistance+1 && Math.abs(side)<(along>0 ? 3.45 : 2.15));
    };
    return {x,z,area,blocks};
  }

  poseHero(clock:number, step:(foot:number)=>void) {
    const hero=this.hero, t=this.elapsed;
    // Drive the hips and both footfalls from the same clock. Ease the
    // speed down over the closing step without sliding either support.
    const beat=MathUtils.clamp((t-firstLight)/stepTime,0,steps);
    const u=MathUtils.clamp((beat-steps+braking)/braking,0,1);
    const travel=stepLength*(beat-braking*u*u*u*(1-.5*u));
    const weight=1-u*u*(3-2*u);
    hero.root.position.copy(this.stand).addScaledVector(this.back,approachDistance-travel);
    hero.root.rotation.y=this.yaw;
    const previous=Math.floor(this.pose.phase/Math.PI);
    this.pose.phase=beat*Math.PI;
    this.pose.walk={feet:[walkFoot(0,beat,travel),walkFoot(1,beat,travel)],weight};
    const reach=ease(t,bendAt,graspAt);
    const lift=ease(t,liftAt,standAt);
    this.pose.pickup={target:this.grip,weight:reach*(1-lift),fitPoint:this.dock};
    hero.animate(clock,0,-1,1,0,this.pose);
    if(Math.floor(beat)>previous)step(Math.floor(beat)%2);
    // Leave both arms free to counter-swing while walking, then blend
    // into the fighter's two-handed crouch and grip solver.
    if(reach<1) {
      for(let i=0;i<2;i++) {
        const [arm,fore]=this.arms[i], sign=i ? 1 : -1;
        const swing=sign*Math.cos(this.pose.phase-.19)*weight;
        this.arc.set(-.12+.235*swing,0,sign*.135);
        arm.quaternion.slerp(this.turn.setFromEuler(this.arc),1-reach);
        this.arc.set(.28+.075*swing,0,0);
        fore.quaternion.slerp(this.turn.setFromEuler(this.arc),1-reach);
      }
    }
    // Keep the actual weapon fixed in world space until fingers close.
    // Preserve its local wrist offset, which the next IK solve also uses.
    const hold=1-ease(t,liftAt,liftAt+.28);
    if(hold>0) {
      const blade=hero.bladeTip.parent!;
      const wrist=blade.getWorldPosition(this.at).lerp(this.grip,hold);
      blade.getWorldQuaternion(this.turn).slerp(this.rotation,hold);
      if(!this.rest.parent)hero.root.add(this.rest);
      this.rest.position.copy(hero.root.worldToLocal(wrist)).sub(blade.position);
      this.rest.add(blade);
      blade.quaternion.copy(hero.root.getWorldQuaternion(this.rootTurn).invert()).multiply(this.turn);
    }
  }

  frame(camera:PerspectiveCamera,target:Vector3,zoom:number,base:{height:number;back:number;aim:number;lead:number}) {
    const t=this.elapsed;
    // Finish aligning the view with the approach overnight. Keep the pose
    // still through the seed dissolve, and use gameplay framing by sunrise.
    const stop=this.changeAt/firstLight+.17;
    const move=stop*ease(t,0,this.changeAt)+(1-stop)*ease(t,this.changeAt+dissolveTime,firstLight);
    const angle=this.initialYaw+this.bearing*move;
    const range=Math.hypot(this.eye.x-this.target.x,this.eye.z-this.target.z);
    const r=lerp(range,base.back+base.lead,move);
    // A wider lens can reveal the fighter spawning at the bottom edge.
    // Lead a little farther up the path, then translate back without zooming.
    const rise=base.height-base.aim, back=base.back+base.lead;
    const tangent=Math.tan(MathUtils.degToRad(camera.fov/2))/zoom;
    const head=2-base.aim;
    const edge=(tangent*(rise*rise+back*back-head*rise)+head*back)/(rise+tangent*back);
    const extra=Math.max(0,edge+.45-approachDistance-base.lead);
    const lead=base.lead+extra*(1-ease(t,firstLight,bendAt));
    const aim=this.at.copy(this.stand).addScaledVector(this.back,-lead);
    aim.y=base.aim;
    target.copy(this.target).lerp(aim,move);
    camera.position.set(target.x+Math.sin(angle)*r,lerp(this.eye.y,base.height,move),target.z+Math.cos(angle)*r);
    camera.zoom=lerp(this.startZoom,zoom,move);
    camera.updateProjectionMatrix();
    camera.lookAt(target);
  }

  dispose(){
    this.dropStill();
    if(this.rest.parent){
      this.hero.restoreSwordHand();
      this.rest.removeFromParent();
    }
  }
}
