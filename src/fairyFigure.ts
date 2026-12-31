import * as T from "three";
import { fairyModel, type FairyLimbs } from "./fairyModel";

type Point=[number,number,number];
const clamp=T.MathUtils.clamp;

export class FairyFigure {
  readonly mesh:ReturnType<typeof fairyModel>;
  private readonly torso=new T.Group();
  private readonly head:T.Group;
  private readonly skirt:T.Group;
  private readonly limbs:FairyLimbs[]=[];

  constructor(){
    const joint=(p:Point,parent:T.Group)=>{
      const n=new T.Group();n.position.fromArray(p);parent.add(n);return n;
    };
    const torso=this.torso;
    this.head=joint([0,.126,-.003],torso);
    this.head.scale.setScalar(.9);
    this.skirt=joint([0,.025,.003],torso);
    for(const side of [-1,1]){
      const shoulder=joint([side*.043,.106,0],torso);
      const elbow=joint([0,-.060,0],shoulder);
      const hip=joint([side*.025,-.032,.007],torso),knee=joint([0,-.100,0],hip),foot=joint([0,-.092,0],knee);
      this.limbs.push({side,shoulder,elbow,hip,knee,foot});
    }
    this.mesh=fairyModel(torso,this.head,this.skirt,this.limbs);
    torso.updateMatrixWorld(true);
  }

  fingertips(out:T.Vector3) {
    this.limbs[1].elbow.localToWorld(out.set(-.00198,-.081,-.009));
    return this.mesh.localToWorld(out);
  }
  // Between both palms.
  palms(out:T.Vector3) {
    out.set(0,0,0);
    for(const {elbow} of this.limbs)out.add(elbow.localToWorld(this.palm.set(0,-.072,-.010)));
    return this.mesh.localToWorld(out.multiplyScalar(.5));
  }
  private readonly palm=new T.Vector3();

  pose(t:number,speed:number,climb:number,turn:number,accel:number,look:number,fallen:boolean,dt:number,presenting=false,reach=0,pushing=0,heave=0){
    const cruise=T.MathUtils.smoothstep(speed,.7,6.2),brake=clamp(-accel*.08,0,1),push=clamp(accel*.08,0,1);
    const bank=clamp(turn,-1,1),rise=clamp(climb,-1,1),idle=1-cruise;
    const phase=(t+.24*Math.sin(.94*t))%3.94;
    this.mesh.material.uniforms.blink.value=1-T.MathUtils.smoothstep(Math.abs(phase-2.82),.015,.086);
    const follow=-Math.expm1(-dt*10);
    const aim=(joint:T.Group,x:number,y:number,z:number,f=follow)=>{
      const r=joint.rotation;r.set(r.x+(x-r.x)*f,r.y+(y-r.y)*f,r.z+(z-r.z)*f,"YXZ");
    };
    aim(this.head,(presenting?.48:.10)+.39*cruise-.27*rise+(fallen?.46:0),clamp(bank*.56+look*.66*idle,-1.02,1.02),-.20*bank);
    aim(this.skirt,-.34*cruise-.23*push+.18*brake,.12*bank,-.23*bank,-Math.expm1(-dt*5));
    for(const {side,shoulder,elbow,hip,knee,foot} of this.limbs){
      const bob=Math.sin(t*2.15+side*1.35),outside=side*bank;
      if(reach>0 && side===1){
        aim(shoulder,T.MathUtils.lerp(-.20+.16*bob,1.32,reach),-.08*reach,.71-.75*reach);
        aim(elbow,T.MathUtils.lerp(.91+.16*bob,.32,reach),0,-.09);
      } else if(presenting && side===1){
        const wave=.5+.5*Math.sin(t*5.2);
        aim(shoulder,.72+.37*wave,-.28,.76-.26*wave);
        aim(elbow,.25+.77*wave,.16,-.18-.22*wave);
      } else {
      aim(shoulder,-.20-.94*cruise-.40*push+.74*brake+.16*idle*bob+.30*outside,
        -.17*side*cruise,side*(.35+.36*idle+.52*brake+.28*outside+.10*rise));
      aim(elbow,.56+.35*idle+.57*brake+.20*outside+.16*bob*idle,0,-side*.09);
      }
      aim(hip,-.16-.49*cruise-.27*push+.54*brake+side*(.20*idle+.23*bank)+.12*bob*idle,
        side*.06,side*(.085+.14*brake)+.22*bank);
      aim(knee,-.41-.47*cruise-.22*rise-.32*side*(.50+bank*.42)-.19*bob*idle,0,0);
      aim(foot,.18-.35*cruise+.15*bob*idle+.24*brake,0,side*.08);
      if(pushing){
        // She lies along her push with both arms out, and swims against the air.
        const {lerp}=T.MathUtils, kick=Math.sin(t*17+side*1.5), to=(joint:T.Group,x:number,y:number,z:number)=>{
          const r=joint.rotation;r.set(lerp(r.x,x,pushing),lerp(r.y,y,pushing),lerp(r.z,z,pushing),"YXZ");
        };
        to(shoulder,2.72+.10*heave,0,-side*.05);
        to(elbow,.42-.34*heave,0,0);
        to(hip,-.12+.30*kick,0,side*.05);
        to(knee,-.42-.22*kick,0,0);
        to(foot,-.55,0,0);
      }
    }
    if(pushing)this.head.rotation.x=T.MathUtils.lerp(this.head.rotation.x,1.10-.10*heave,pushing);
    this.torso.updateMatrixWorld(true);
  }
}
