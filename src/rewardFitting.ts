import { Euler, MathUtils, Matrix4, Quaternion, Vector3, type Mesh, type Object3D, type ShaderMaterial } from "three";
import type { Figure } from "./figures";
import type { BossRewards, RewardId, RewardSlot } from "./bossRewards";
import type { BombBelt } from "./bombBelt";
import { pointCenter } from "./greatsword";
import { collaring, fitting, fittingTimes } from "./keeperVisit";
import type { HoundModel } from "./houndModel";
import type { RunPose } from "./motion";
import { amethystOnCloth } from "./swordAmethyst";

type Wearable = "berserker-armbands" | "gale-gloves" | "feathered-moccasins" | "feather-cloak" | "cinder-bombs" | "wheellock" | "dog-collar";
const ease=MathUtils.smootherstep;
const {half,fastened,gloveSetDown,cloakFastened,beltFastened}=fitting, pressAt=fastened-.30;
// Each shoe, glove and cuff is drawn on separately. Mark the start of the pull
// so the recorded leather or metal settles as the animated hand finishes pressing.
export const fittingCues={
  "feathered-moccasins":[[pressAt,"fitMoccasin"],[half+pressAt,"fitMoccasin"]],
  "gale-gloves":[[gloveSetDown+pressAt,"fitGlove"],[gloveSetDown+half+pressAt,"fitGlove"]],
  "berserker-armbands":[[pressAt,"fitCuff"],[half+pressAt,"fitCuff"]],
  "feather-cloak":[[1.05,"fitFeathers"],[cloakFastened,"fitClasp"]],
  "wheellock":[[.61,"fitSteelSlide"],[beltFastened-.16,"fitCord"],[beltFastened,"fitSteelSeat"]],
  "cinder-bombs":[[.61,"fitPots"],[beltFastened-.22,"fitCord"]],
  "sanguine-amethyst":[[fittingTimes["sanguine-amethyst"].claimAt-.07,"fitGem"]],
  "grafted-point":[[.75,"fitSteelSlide"],[fittingTimes["grafted-point"].claimAt,"fitSteelSeat"]],
  "dog-collar":[[fittingTimes["dog-collar"].claimAt-.12,"fitClasp"]],
} as const satisfies Record<RewardId, readonly (readonly [number,string])[]>;
const identity=new Quaternion();

export class DressingPose {
  holder=1;
  reach=0;
  lift=0;
  engage=0;
  crouch=0;
  press=0;
  footLift=0;
  parkSword=0;
  // How far the free shoulder goes after its hand.
  stretch=0;
  readonly target=new Vector3();
  constructor(readonly kind:Wearable, public mount:Object3D, readonly grip:Vector3){}
}
export interface RewardFitting {
  readonly claimAt:number;
  readonly doneAt:number;
  sample(t:number):DressingPose;
  update(t:number,hero:Figure):void;
  finish(equipped:boolean):void;
}

// All three pairs move as individual objects. The palm holds the same physical
// point on the item all the way from its canvas pose to the receiving limb.
export class PairedFitting implements RewardFitting {
  readonly claimAt:number;
  readonly doneAt:number;
  private readonly setDown:number;
  readonly pose:DressingPose;
  private readonly anchor=new Vector3();
  private readonly palm=new Vector3();
  private readonly board=new Quaternion();
  private readonly rotation=new Quaternion();

  constructor(private readonly slot:RewardSlot, private readonly worn:Mesh[],
    kind:"berserker-armbands"|"gale-gloves"|"feathered-moccasins"){
    this.setDown=kind==="gale-gloves" ? gloveSetDown : 0;
    this.claimAt=fittingTimes[kind].claimAt;
    this.doneAt=fittingTimes[kind].doneAt;
    const grip=kind==="gale-gloves" ? new Vector3(0,-.11,-.063) :
      kind==="feathered-moccasins" ? new Vector3(0,-.011,.036) : new Vector3(0,-.185,-.080);
    this.pose=new DressingPose(kind,worn[1].parent!,grip);
  }

  sample(t:number){
    const elapsed=t-this.setDown;
    const second=elapsed>=half, done=elapsed>=2*half;
    const age=second ? elapsed-half : elapsed, p=this.pose;
    p.holder=second && !done ? 0 : 1;
    p.mount=this.worn[p.holder].parent!;
    p.engage=ease(elapsed,0,.33)*(1-ease(elapsed,2*half,2*half+.32));
    p.parkSword=this.setDown ? ease(t,0,this.setDown)*(1-ease(t,this.doneAt-this.setDown,this.doneAt)) : 0;
    p.reach=ease(age,0,.48)*(1-ease(age,fastened,half-.06));
    p.lift=ease(age,.53,1.29);
    p.press=ease(age,1.00,fastened);
    p.footLift=p.kind==="feathered-moccasins" ? ease(age,.54,.96)*(1-ease(age,1.41,1.77)) : 0;
    p.crouch=ease(age,0,.51)*(1-ease(age,.58,1.10));
    p.crouch=Math.max(p.crouch,.71*p.footLift);
    this.slot.model.children[p.holder].localToWorld(p.target.copy(p.grip));
    return p;
  }

  // An armband goes over the sleeve. Boots and gloves take the place of others.
  private get replaces(){return this.pose.kind!=="berserker-armbands";}
  update(t:number,hero:Figure){
    const {grip}=this.pose;
    for(const i of [0,1]){
      const age=t-this.setDown-(i===1 ? 0 : half), cloth=this.slot.model.children[i], item=this.worn[i];
      if(age<.51)continue;
      cloth.visible=false;item.visible=true;
      if(this.replaces && age>=1.15)item.parent!.children[0].visible=false;
      if(age>=fastened){
        item.position.set(0,0,0);item.quaternion.identity();continue;
      }
      const limb=item.parent!;
      cloth.getWorldQuaternion(this.board);
      limb.getWorldQuaternion(this.rotation).invert().multiply(this.board);
      item.quaternion.copy(this.rotation).slerp(identity,this.pose.lift);
      cloth.localToWorld(this.anchor.copy(grip));
      hero.palmAt(1-i,this.palm);
      this.anchor.lerp(this.palm,ease(age,.51,.65));
      limb.worldToLocal(this.anchor);
      item.position.copy(this.anchor).sub(this.palm.copy(grip).applyQuaternion(item.quaternion))
        .multiplyScalar(1-ease(age,1.22,fastened));
    }
    this.slot.inHand=t>=this.setDown+half+.51;
  }

  finish(equipped:boolean){
    for(const item of this.worn){
      item.visible=equipped;item.position.set(0,0,0);item.quaternion.identity();
      if(this.replaces)item.parent!.children[0].visible=!equipped;
    }
    this.slot.inHand=false;
    for(const item of this.slot.model.children)item.visible=true;
  }
}

abstract class SingleFitting implements RewardFitting {
  readonly claimAt:number;
  readonly doneAt:number;
  constructor(protected readonly slot:RewardSlot, readonly pose:DressingPose, private readonly clothGrip:Vector3){
    this.claimAt=fittingTimes[pose.kind].claimAt;
    this.doneAt=fittingTimes[pose.kind].doneAt;
  }
  sample(t:number){
    const p=this.pose;
    p.engage=ease(t,0,.32)*(1-ease(t,this.claimAt,this.doneAt));
    p.reach=ease(t,0,.5)*(1-ease(t,this.claimAt,this.doneAt));
    p.crouch=ease(t,0,.5)*(1-ease(t,.59,1.32));
    p.lift=ease(t,.54,1.58);
    p.press=ease(t,1.35,this.claimAt);
    this.slot.model.localToWorld(p.target.copy(this.clothGrip));
    return p;
  }
  abstract update(t:number,hero:Figure):void;
  abstract finish(equipped:boolean):void;
}

export class PistolFitting extends SingleFitting {
  private readonly rest;
  private readonly palm=new Vector3();
  private readonly turn=new Quaternion();
  constructor(slot:RewardSlot,private readonly socket:Object3D){
    const pistol=slot.model.children[0];
    super(slot,new DressingPose("wheellock",socket,new Vector3()),pistol.position.clone());
    this.rest={position:pistol.position.clone(), turn:pistol.quaternion.clone()};
  }
  update(t:number,hero:Figure){
    if(t<.5 || t>=this.claimAt)return;
    this.slot.inHand=true;
    const {model}=this.slot, gun=model.children[0];
    const grip=hero.supportPalm(this.palm).lerp(this.socket.getWorldPosition(this.pose.target),ease(t,1.55,this.claimAt));
    gun.position.lerpVectors(this.rest.position,model.worldToLocal(grip),ease(t,.5,.69));
    model.getWorldQuaternion(this.turn).invert();
    this.turn.multiply(this.socket.getWorldQuaternion(gun.quaternion));
    gun.quaternion.slerpQuaternions(this.rest.turn,this.turn,ease(t,.98,this.claimAt));
  }
  finish(){
    const gun=this.slot.model.children[0];
    gun.position.copy(this.rest.position);
    gun.quaternion.copy(this.rest.turn);
  }
}

export class BeltFitting extends SingleFitting {
  private readonly rests;
  private readonly transform=new Matrix4();
  private readonly inverse=new Matrix4();
  private readonly offset=new Vector3();
  private readonly anchor=new Vector3();
  private readonly position=new Vector3();
  private readonly turn=new Quaternion();
  private readonly scale=new Vector3();
  constructor(slot:RewardSlot,private readonly belt:BombBelt){
    super(slot,new DressingPose("cinder-bombs",belt.hanger,new Vector3()),new Vector3(0,.07,0));
    this.rests=slot.model.children.map(p=>({position:p.position.clone(),turn:p.quaternion.clone(),scale:p.scale.clone()}));
  }
  update(t:number,hero:Figure){
    if(t<.5)return;
    if(t>=this.claimAt){this.seat();return;}
    this.slot.inHand=true;
    // Sample the live suspension to match the pots' actual final positions.
    // Keep the rack hidden while the canvas pots travel in the free hand.
    if(!this.belt.visible){
      this.belt.equip();
      this.belt.loop.visible=false;
      for(const pot of this.belt.pots)pot.visible=false;
    }
    this.slot.model.updateWorldMatrix(true,false);
    this.inverse.copy(this.slot.model.matrixWorld).invert();
    this.belt.hanger.getWorldPosition(this.anchor);
    hero.supportPalm(this.offset).sub(this.anchor).multiplyScalar(1-ease(t,1.72,this.claimAt));
    const cords=this.belt.cords, bundle=cords.parent!;
    const taut=ease(t,.61,1.09);
    const top=bundle.worldToLocal(this.position.copy(this.anchor));
    bundle.worldToLocal(cords.position.copy(this.anchor).add(this.offset));
    cords.position.addScaledVector(top,-taut);
    cords.scale.setScalar(Math.max(.001,taut));
    for(const [i,pot] of this.slot.model.children.entries()){
      const hanging=this.belt.pots[i], rest=this.rests[i];
      hanging.updateWorldMatrix(true,false);
      this.transform.copy(hanging.matrixWorld);
      this.transform.elements[12]+=this.offset.x;
      this.transform.elements[13]+=this.offset.y;
      this.transform.elements[14]+=this.offset.z;
      this.transform.premultiply(this.inverse).decompose(this.position,this.turn,this.scale);
      // The slack comes out of each short tie in succession as the cluster lifts.
      const gather=ease(t,.52+i*.035,1.03+i*.035);
      this.position.y=Math.max(rest.position.y,this.position.y);
      pot.position.lerpVectors(rest.position,this.position,gather);
      pot.quaternion.slerpQuaternions(rest.turn,this.turn,gather);
      pot.scale.lerpVectors(rest.scale,this.scale,gather);
    }
  }
  private seat(){
    this.belt.loop.visible=true;
    this.belt.cords.position.set(0,0,0);
    this.belt.cords.scale.setScalar(1);
    for(const pot of this.belt.pots)pot.visible=true;
  }
  finish(equipped:boolean){
    for(const [i,p] of this.slot.model.children.entries()){
      const r=this.rests[i];p.position.copy(r.position);p.quaternion.copy(r.turn);p.scale.copy(r.scale);
    }
    this.slot.inHand=false;
    this.seat();
    if(!equipped)this.belt.reset();
  }
}

const foldedClasp=new Vector3(-.11,.055,-.285);

export class CloakFitting extends SingleFitting {
  private readonly material:ShaderMaterial;
  private readonly origin=new Vector3();
  private readonly palm=new Vector3();
  private readonly clothRotation=new Quaternion();
  private readonly sweepRotation=new Quaternion();
  private readonly frame=new Matrix4();
  private readonly unit=new Vector3(1,1,1);
  constructor(slot:RewardSlot,private readonly cloak:Mesh){
    const folded=slot.model.children[0] as Mesh;
    folded.updateMatrix();
    const grasp=foldedClasp.clone().applyMatrix4(folded.matrix);
    super(slot,new DressingPose("feather-cloak",cloak.parent!,new Vector3(-.135,.027,-.06)),grasp);
    this.material=cloak.material as ShaderMaterial;
    for (const name of ["center","radii","rotation"]) {
      cloak.geometry.setAttribute("folded_"+name,folded.geometry.getAttribute(name));
    }
    this.material.defines.FITTING_CLOAK=1;
    this.material.uniforms.heldCloth={value:new Matrix4()};
    this.material.uniforms.heldTurn={value:new Quaternion()};
    this.material.uniforms.draped={value:0};
    this.material.needsUpdate=true;
  }
  update(t:number,hero:Figure){
    if(t<.51)return;
    this.slot.inHand=true;
    const folded=this.slot.model.children[0];
    folded.visible=false;this.cloak.visible=true;
    folded.getWorldQuaternion(this.clothRotation);
    folded.localToWorld(this.origin.copy(foldedClasp));
    hero.supportPalm(this.palm);
    this.origin.lerp(this.palm,ease(t,.51,.63));
    // The hem swings under the fist on lifting, then flies back over the shoulder.
    const pitch=1.28*ease(t,.57,1.14)-.85*ease(t,1.10,1.62);
    this.sweepRotation.setFromEuler(new Euler(pitch,2.60*ease(t,1.05,1.70),-.18*Math.sin(Math.PI*this.pose.lift),"YXZ"));
    this.clothRotation.multiply(this.sweepRotation);
    this.origin.sub(this.palm.copy(foldedClasp).applyQuaternion(this.clothRotation));
    this.frame.compose(this.origin,this.clothRotation,this.unit);
    this.cloak.updateWorldMatrix(true,false);
    const uniforms=this.material.uniforms;
    uniforms.heldCloth.value.copy(this.cloak.matrixWorld).invert().multiply(this.frame);
    uniforms.heldTurn.value.setFromRotationMatrix(uniforms.heldCloth.value);
    uniforms.draped.value=ease(t,1.13,this.claimAt);
  }
  finish(equipped:boolean){
    this.slot.inHand=false;
    this.slot.model.children[0].visible=true;this.cloak.visible=equipped;
    for(const name of ["center","radii","rotation"])this.cloak.geometry.deleteAttribute("folded_"+name);
    delete this.material.defines.FITTING_CLOAK;
    this.material.needsUpdate=true;
  }
}

// The one gift that somebody else wears. The free hand lifts the collar off the
// cloth by its rim and slips it over the dog's head, down to the neck.
const rim=new Vector3(-.18,-.0345,0), middle=new Vector3(0,-.0345,0), hanging=new Quaternion().setFromEuler(new Euler(Math.PI,0,-Math.PI/2,"ZYX"));
const tagUnderChin=new Quaternion().setFromAxisAngle(new Vector3(0,1,0),Math.PI), snug=.56;
export class CollarFitting implements RewardFitting {
  readonly claimAt=collaring.fastened;
  readonly doneAt=collaring.done;
  readonly pose:DressingPose;
  private size=1;
  private readonly ring:Object3D;
  private readonly rest:Quaternion;
  private readonly turn=new Quaternion();
  private readonly onDog=new Quaternion();
  private readonly held=new Vector3();
  private readonly place=new Vector3();
  private readonly neck=new Vector3();
  private readonly crown=new Vector3();
  private readonly palm=new Vector3();
  private readonly toward=new Vector3();
  private readonly board=new Quaternion();
  constructor(private readonly slot:RewardSlot,private readonly hero:Figure,private readonly dog:HoundModel){
    this.pose=new DressingPose("dog-collar",hero.bones[0].node,new Vector3());
    this.ring=slot.model.children[0];
    this.rest=this.ring.quaternion.clone();
  }
  sample(t:number){
    const {pose:p,hero:{root},dog,held,turn,neck,crown,toward}=this, {lifted,awaited,kneeling,slipped,fastened:clasped,patted,done}=collaring;
    p.engage=ease(t,0,.32)*(1-ease(t,patted,done));
    p.reach=ease(t,0,.5)*(1-ease(t,patted,done));
    p.crouch=Math.max(ease(t,0,.5)*(1-ease(t,.6,lifted)),.86*ease(t,awaited+.03,kneeling)*(1-ease(t,patted-.10,done)));
    // From the cloth to the chest, where it hangs from the fingers.
    root.updateWorldMatrix(true,false);
    root.localToWorld(held.set(-.17,1.20,-.44));
    this.slot.model.parent!.getWorldQuaternion(this.board).multiply(this.rest);
    turn.copy(this.board).slerp(this.onDog.copy(root.quaternion).multiply(hanging),ease(t,.60,lifted));
    this.place.copy(rim).applyQuaternion(this.board).add(this.slot.mark);
    p.target.copy(this.place).lerp(held,ease(t,.55,lifted));
    this.size=1;
    if(t<=awaited+.02)return p;

    dog.collar.getWorldPosition(neck);
    dog.head.getWorldPosition(crown);
    dog.collar.getWorldQuaternion(this.onDog).multiply(tagUnderChin);
    toward.copy(root.position).sub(neck).setY(0).normalize();
    // In front of the nose, over the ears, and down.
    const near=ease(t,awaited+.02,kneeling), slip=ease(t,kneeling-.08,slipped);
    turn.slerp(this.onDog,ease(t,awaited+.10,kneeling+.12));
    this.size=1-(1-snug)*ease(t,slipped-.14,clasped);
    const way=this.place.copy(crown).addScaledVector(toward,.44).lerp(this.palm.copy(crown).addScaledVector(toward,.06),Math.min(1,2*slip))
      .lerp(neck,Math.max(0,2*slip-1));
    way.add(this.palm.copy(rim).sub(middle).multiplyScalar(this.size).applyQuaternion(turn));
    p.target.lerp(way,near);
    // Good dog.
    const pat=ease(t,clasped+.04,clasped+.26), stroke=Math.sin((t-clasped-.26)*Math.PI*2/.36);
    crown.addScaledVector(toward,.02-.05*stroke).setY(crown.y+.150+.018*stroke);
    p.target.lerp(crown,pat).lerp(held,ease(t,patted,done));
    return p;
  }
  update(t:number,hero:Figure){
    if(t<.5 || t>=this.claimAt)return;
    const {slot:{model},ring,size,turn,palm}=this;
    this.slot.inHand=true;
    hero.supportPalm(palm).sub(this.place.copy(rim).multiplyScalar(size).applyQuaternion(turn));
    palm.lerp(this.slot.mark,1-ease(t,.5,.64));
    model.parent!.worldToLocal(model.position.copy(palm));
    ring.quaternion.copy(model.parent!.getWorldQuaternion(this.board).invert()).multiply(turn);
    ring.scale.setScalar(size);
  }
  finish(){ this.ring.scale.setScalar(1); }
}

// One gift on its way from the cloth to the fighter, drawn from how long they
// have stood in front of it. Whatever is worn brings a fitting of its own. The
// stone and the point go straight onto the sword.
export class Handover {
  private heard=-1;
  private readonly palm=new Vector3();
  private readonly cloth=new Quaternion();
  private readonly turn=new Quaternion();
  constructor(private readonly stage:BossRewards, readonly slot:RewardSlot, private readonly hero:Figure,
    private readonly fitting:RewardFitting|undefined, private readonly sound:(before:number,now:number)=>void){}

  // Before the fighter is posed: what their hands reach for.
  pose(t:number):RunPose["pickup"] {
    if(t<0)return;
    if(t>this.heard){this.sound(this.heard,t);this.heard=t;}
    const {slot:{id,mark:target,model}}=this;
    if(this.fitting){
      const dressing=this.fitting.sample(t);
      return {target:dressing.target,weight:dressing.crouch,dressing};
    }
    if(id==="grafted-point"){
      // Brace the loose socket on the cloth. Keeping both hands on the grip,
      // feed the last stretch of the original point inside, then lift the blade.
      const rotation=model.children[0].getWorldQuaternion(new Quaternion()), leadIn=.23*(1-ease(t,.75,1.25));
      const grip=new Vector3(0,-pointCenter-leadIn,0).applyQuaternion(rotation).add(target);
      return {target,weight:ease(t,0,.72)*(1-ease(t,1.34,2.08)),fitPoint:{grip,rotation}};
    }
    return {target,weight:ease(t,0,.50)*(1-ease(t,.58,1.07)),fitGem:id==="sanguine-amethyst" ? this.gemTurn(t) : undefined};
  }
  private gemTurn(t:number){return ease(t,.58,1.24)*(1-ease(t,1.33,1.65));}

  // After the fighter is posed: the gift goes where their hand is.
  carry(t:number,owned:boolean){
    const {stage,slot,hero,fitting}=this;
    if(t<0)return;
    if(fitting){fitting.update(t,hero);return;}
    if(t<.50 || owned || slot.id==="grafted-point")return;
    stage.carry(slot,hero.supportPalm(this.palm));
    if(slot.id!=="sanguine-amethyst")return;
    stage.root.getWorldQuaternion(this.cloth).invert();
    hero.bladeHeel.parent!.getWorldQuaternion(this.turn).premultiply(this.cloth);
    slot.model.children[0].quaternion.copy(amethystOnCloth).slerp(this.turn,this.gemTurn(t));
  }

  // Their hands are free again, with the gift or without it.
  finish(owned:boolean){
    this.fitting?.finish(owned);
    if(!owned)this.stage.layBack(this.slot);
  }
}
