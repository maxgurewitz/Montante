import * as T from "three";
import { cloud, type Splat } from "./splats";

type Point=[number,number,number];
const up=new T.Vector3(0,1,0);
const skin=0xc49072, cheek=0xc38671, hair=0x332a29, blue=0x315ca1, hem=0x719bcc;
const tau=Math.PI*2;
const clamp=T.MathUtils.clamp;

export class FairyFigure {
  readonly mesh:T.Mesh;
  private readonly bones:T.Group[]=[];
  private readonly frame:T.Matrix4[]=[];
  private readonly head:T.Group;
  private readonly skirt:T.Group;
  private readonly limbs:{side:number;shoulder:T.Group;elbow:T.Group;hip:T.Group;knee:T.Group;foot:T.Group}[]=[];

  constructor(){
    const samples:Splat[]=[],indices:number[]=[];
    const joint=(p:Point,parent?:T.Group)=>{
      const n=new T.Group();n.position.fromArray(p);parent?.add(n);
      this.bones.push(n);this.frame.push(n.matrixWorld);return n;
    };
    const oval=(n:T.Group,p:Point,s:Point,c:number,q?:T.Quaternion)=>{
      samples.push({p,s,c,q});indices.push(this.bones.indexOf(n));
    };
    const rod=(n:T.Group,a:Point,b:Point,w:number,c:number,depth=w)=>{
      const d=new T.Vector3().fromArray(b).sub(new T.Vector3().fromArray(a));
      oval(n,[(a[0]+b[0])*.5,(a[1]+b[1])*.5,(a[2]+b[2])*.5],[w,d.length()*.53+w*.20,depth],c,
        new T.Quaternion().setFromUnitVectors(up,d.normalize()));
    };
    const torso=joint([0,0,0]);
    const head=this.head=joint([0,.133,0],torso),skirt=this.skirt=joint([0,.025,.003],torso);
    oval(torso,[0,.121,0],[.018,.027,.019],skin);
    oval(torso,[0,.075,0],[.051,.061,.032],blue);
    oval(torso,[0,.028,.001],[.034,.042,.025],0x345989);
    head.scale.setScalar(.83);
    oval(head,[0,.052,.002],[.041,.049,.039],skin);
    oval(head,[0,.033,-.008],[.032,.031,.032],skin);
    oval(head,[0,.018,-.014],[.022,.018,.024],skin);
    rod(head,[0,.056,-.032],[0,.039,-.041],.0057,skin);
    oval(head,[0,.043,-.037],[.007,.010,.008],skin);
    oval(head,[0,.025,-.0398],[.011,.0029,.0032],0x9c615e);
    oval(head,[0,.022,-.039],[.008,.0022,.0028],0xc58a79);
    for(const side of [-1,1]){
      oval(head,[side*.016,.054,-.034],[.008,.005,.004],0xd5b6a2);
      oval(head,[side*.015,.054,-.037],[.0034,.004,.002],0x4c3e36);
      rod(head,[side*.006,.062,-.035],[side*.026,.064,-.028],.0034,hair);
      oval(head,[side*.023,.040,-.025],[.011,.008,.007],cheek);
      rod(head,[side*.034,.048,.004],[side*.055,.069,.012],.010,skin,.007);
    }
    // Close-cropped nape, tapered sideburns, and a side-swept fringe. The
    // higher temple on one side leaves the pointed ear and jawline exposed.
    oval(head,[0,.074,.005],[.044,.032,.038],hair);
    for(let i=0;i<36;i++){
      const a=i*tau/36,x=Math.sin(a),z=Math.cos(a);
      const front=Math.max(0,-z),side=Math.abs(x);
      const endY=.028+.044*front+.012*side+.013*x;
      const color=[0x392d29,0x46352e,0x534035,0x302827][i%4];
      rod(head,[.014*x,.097,.003+.011*z],
        [.044*x-.009*front,endY,.005+.037*z],.009,color,.005);
    }
    for(let i=0;i<7;i++){
      const x=(i-3)*.007;
      rod(head,[x+.010,.092,-.010],[x-.014,.071+x*.33,-.035],.0068,0x48362e,.0045);
    }

    // A flared continuous skirt with individual gores and a narrow blue hem.
    for(let row=0;row<10;row++)for(let i=0;i<38;i++){
      const a=tau*(i+.5)/38,t=(row+.5)/10;
      const cut=(u:number,l:number)=>{
        const pleat=1+.106*l*Math.cos(8*u+.4*l);
        return new T.Vector3(Math.cos(u)*(.034+.047*l**1.28)*pleat,
          -.130*l-.009*l*l*Math.cos(8*u+.4),Math.sin(u)*(.027+.041*l**1.2)*pleat+.010*l);
      };
      const du=cut(a+.08,t).sub(cut(a-.08,t)),dv=cut(a,t+.05).sub(cut(a,t-.05));
      const width=du.length(),height=dv.length(),u=du.normalize(),n=u.clone().cross(dv).normalize();
      oval(skirt,cut(a,t).toArray(),[.81*width,.85*height,.0018],row===9?hem:new T.Color(blue).lerp(new T.Color(0x203c74),.37+.25*Math.cos(8*a)).getHex(),
        new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(u,n.clone().cross(u),n)));
    }
    // Seam lines follow the fitted waist up toward the collarbones.
    for(const side of [-1,1]){
      rod(torso,[side*.006,.111,-.024],[side*.037,.106,-.020],.0038,0x789ec6);
      rod(torso,[side*.019,.029,-.022],[side*.030,.093,-.026],.0022,0x6188b3);
    }
    oval(torso,[0,.025,0],[.035,.007,.027],0x9bb6c8);
    for(const side of [-1,1]){
      const shoulder=joint([side*.043,.106,0],torso);
      const elbow=joint([0,-.060,0],shoulder);
      oval(shoulder,[0,-.006,.002],[.022,.023,.021],blue);
      rod(shoulder,[0,-.013,0],[0,-.062,0],.012,skin);
      rod(elbow,[0,0,0],[0,-.054,-.002],.009,skin);
      oval(elbow,[0,-.061,-.004],[.009,.015,.006],skin);
      rod(elbow,[-side*.006,-.057,-.005],[-side*.012,-.069,-.009],.0038,skin);
      rod(elbow,[0,-.069,-.006],[0,-.081,-.009],.0055,skin,.0035);
      const hip=joint([side*.025,-.032,.007],torso),knee=joint([0,-.100,0],hip),foot=joint([0,-.092,0],knee);
      rod(hip,[0,0,0],[0,-.105,0],.018,skin);
      rod(knee,[0,0,0],[0,-.092,.004],.013,skin);
      rod(foot,[0,.003,.002],[0,-.013,-.032],.010,0x325384,.013);
      this.limbs.push({side,shoulder,elbow,hip,knee,foot});
    }
    this.mesh=cloud(samples);
    this.mesh.frustumCulled=false;
    const mat=this.mesh.material as T.ShaderMaterial;
    mat.defines.FAIRY_LIGHT=1;
    mat.uniforms.fairyBones={value:this.frame};
    this.mesh.geometry.setAttribute("fairyJoint",new T.InstancedBufferAttribute(Float32Array.from(indices),1));
    torso.updateMatrixWorld(true);
  }

  fingertips(out:T.Vector3) {
    this.limbs[1].elbow.localToWorld(out.set(0,-.081,-.009));
    return this.mesh.localToWorld(out);
  }

  pose(t:number,speed:number,climb:number,turn:number,accel:number,look:number,fallen:boolean,dt:number,presenting=false,reach=0){
    const cruise=T.MathUtils.smoothstep(speed,.7,6.2),brake=clamp(-accel*.08,0,1),push=clamp(accel*.08,0,1);
    const bank=clamp(turn,-1,1),rise=clamp(climb,-1,1),idle=1-cruise;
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
    }
    this.bones[0].updateMatrixWorld(true);
  }
}
