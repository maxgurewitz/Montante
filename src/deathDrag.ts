import { Camera, Frustum, MathUtils, Matrix4, Sphere, Vector3 } from "three";
import type { Figure } from "./figures";
import type { Chimera } from "./chimera";
import type { CentipedeBoss, Crawler } from "./centipede";
import type { PlayerKnockdown } from "./playerKnockdown";
import type { Particle } from "./ragdollPhysics";
import type { TreeField } from "./trees";
import { groundY } from "./world";

const {sin,cos,hypot,atan2,PI}=Math;
const {smoothstep:smooth,clamp}=MathUtils;
const v=()=>new Vector3();
const flat=(a:Vector3,b:Vector3)=>hypot(a.x-b.x,a.z-b.z);
type Beast={fig:Figure;phase:number;hp:number};
type Member={
  pos:Vector3; size:number; reach:number; beast?:Beast; chimera?:Chimera; crawler?:Crawler;
};

function view(camera:Camera) {
  camera.updateMatrixWorld();
  return new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
}

// Choose the pack at the instant of the lethal blow, before the camera
// follows the fall. An unseen archer cannot start a procession by itself.
export class DeathDrag {
  static plan(hero:Vector3,fall:PlayerKnockdown,camera:Camera,enemies:Beast[],chimera?:Chimera,
    elder?:CentipedeBoss,trees?:TreeField) {
    const screen=view(camera);
    const pack:Member[]=[];
    let nearest:Member|undefined, best=Infinity;
    const consider=(actor:Member,visible:boolean)=>{
      pack.push(actor);
      const distance=flat(actor.pos,hero);
      if(visible && distance<best){nearest=actor;best=distance;}
    };
    const seen=(pos:Vector3,y:number,r:number)=>screen.intersectsSphere(new Sphere(pos.clone().setY(y),r));
    for(const beast of enemies){
      if(beast.hp<=0 || !beast.fig.root.visible)continue;
      const {position:pos,scale}=beast.fig.root, size=scale.x;
      consider({pos,size,reach:1.01*size,beast},seen(pos,.86*size,.57*size) ||
        screen.intersectsSphere(new Sphere(beast.fig.voiceHead.getWorldPosition(v()),.34*size)));
    }
    if(chimera && !chimera.dead){
      const pos=chimera.root.position;
      consider({pos,size:chimera.size,reach:chimera.dragReach,chimera},seen(pos,1.4,2.9));
    }
    if(elder)for(const crawler of elder.bodies){
      if(!crawler.hp)continue;
      const size=crawler.scale;
      consider({pos:crawler.front.pos,size,reach:flat(crawler.front.pos,crawler.head.mouth)+.17,crawler},
        crawler.hull.some(h=>seen(h.point,.42*size,.68*h.radius*size)));
    }
    if(!nearest)return;
    return new DeathDrag(hero,fall,camera,nearest,pack.filter(actor=>actor!==nearest),elder,trees);
  }

  private readonly direction=v();
  private readonly across=v();
  private readonly mark=v();
  private readonly boot=v();
  private readonly motion=v();
  private readonly destination=v();
  private readonly offset=v();
  private readonly screen=new Frustum();
  private readonly projection=new Matrix4();
  private readonly contact=v();
  private readonly bounds=new Sphere(v(),1.35);
  private ankle?:Particle;
  private elapsed=0;
  private graspTime=0;
  private distance=0;
  private exitSpeed=0;
  private approachSpeed=0;
  private outFor=0;
  private done=false;
  get started(){return this.elapsed>0;}
  get pulling(){return this.graspTime>=.51;}
  get departed(){return this.outFor>.22;}

  private constructor(private readonly hero:Vector3,private readonly fall:PlayerKnockdown,
    private readonly camera:Camera,readonly leader:Member,private readonly pack:Member[],
    private readonly elder?:CentipedeBoss,private readonly trees?:TreeField){}

  // Pick a clear line through the trees, favoring the side the hunter is
  // already on, the foot end of the body and a reasonably near screen edge.
  private choosePath() {
    const {leader,hero,boot}=this;
    this.ankle=this.fall.nearestAnkle(leader.pos);
    boot.copy(this.ankle.p);
    const outward=v().subVectors(boot,hero).setY(0).normalize();
    const hunter=v().subVectors(leader.pos,boot).setY(0).normalize();
    const screen=view(this.camera);
    const right=v().setFromMatrixColumn(this.camera.matrixWorld,0).setY(0).normalize();
    const near=v().setFromMatrixColumn(this.camera.matrixWorld,2).setY(0).normalize();
    let best=Infinity, length=0;
    for(let i=0;i<32;i++){
      const dir=new Vector3(sin(i*PI/16),0,cos(i*PI/16));
      // Intersect the ground ray with the sides of the actual view frustum.
      let edge=Infinity;
      for(const plane of screen.planes){
        const slope=plane.normal.dot(dir);
        if(slope<-.0001)edge=Math.min(edge,(plane.distanceToPoint(boot)+1.35)/-slope);
      }
      let score=Math.max(0,edge)*.45-3*dir.dot(hunter)-2*dir.dot(outward);
      // Prefer a profile view of the grip. A large hunter retreating
      // directly toward the lens can obscure the entire fallen fighter.
      score+=leader.size*(3.6*Math.max(0,dir.dot(near))-2.4*Math.abs(dir.dot(right)));
      for(const tree of this.trees?.slots ?? []){
        if(!tree.key || tree.top)continue;
        const delta=v().subVectors(tree.mesh.position,boot).setY(0);
        const along=clamp(delta.dot(dir),0,edge+leader.reach+1);
        const clearance=delta.addScaledVector(dir,-along).length()-.34*tree.mesh.scale.x;
        if(clearance<.6*leader.size+.36)score+=30;
      }
      if(score<best){best=score;length=edge;this.direction.copy(dir);}
    }
    this.across.set(this.direction.z,0,-this.direction.x);
    // Start in the nearest file so followers don't cross the body.
    this.pack.sort((a,b)=>b.pos.dot(this.across)-a.pos.dot(this.across));
    const left=this.pack.splice(Math.ceil(this.pack.length/2));
    const closest=(a:Member,b:Member)=>flat(a.pos,boot)-flat(b.pos,boot);
    this.pack.sort(closest);
    left.sort(closest).forEach((actor,i)=>this.pack.splice(2*i+1,0,actor));
    this.mark.copy(boot).addScaledVector(this.direction,leader.reach).y=0;
    this.approachSpeed=clamp(flat(leader.pos,this.mark)/1.6,3.6,9);
    this.exitSpeed=clamp((length+1.6)/3.2,2.75,5.8);
  }

  private move(actor:Member,to:Vector3,speed:number,dt:number,time:number,reach=0,lift=0) {
    const {pos,beast,chimera,crawler}=actor;
    const before=this.offset.copy(pos);
    const delta=this.motion.subVectors(to,pos).setY(0);
    const d=delta.length(), radius=.46*actor.size;
    const obstruction=!reach && this.trees?.firstImpact(pos,delta.x,delta.z,radius);
    if(obstruction && obstruction.fraction*d<radius+.56){
      const {normal}=obstruction;
      const sign=normal.y*delta.x-normal.x*delta.z<0 ? -1 : 1;
      delta.set(sign*normal.y,0,-sign*normal.x);
    }
    pos.addScaledVector(delta.normalize(),Math.min(speed*dt,d));
    if(!reach)this.trees?.slide(pos,radius);
    const travel=this.motion.subVectors(pos,before).setY(0), distance=travel.length();
    const root=beast?.fig.root ?? chimera?.root;
    const yaw=root ? root.rotation.y : crawler!.front.yaw+PI;
    const facing=actor===this.leader && (reach || d<.8) ? atan2(this.direction.x,this.direction.z)
      : distance>.001 ? atan2(-travel.x,-travel.z) : yaw;
    const diff=facing-yaw;
    const turned=yaw+clamp(atan2(sin(diff),cos(diff)),-dt*6,dt*6);
    if(root)root.rotation.y=turned;
    if(crawler){
      crawler.front.yaw=turned-PI;
      this.elder!.haul(crawler,dt,travel,reach);
    }else if(chimera){
      this.contact.copy(chimera.haul(dt,distance/Math.max(.001,dt),reach,lift));
    }else if(beast){
      const fig=beast.fig;
      fig.recoil=undefined;
      fig.throwPhase=-1;
      fig.heavyLoad=false;
      if(fig.archer){fig.archer.move=undefined;fig.archer.aim=undefined;}
      const lateral=distance ? (travel.x*cos(turned)-travel.z*sin(turned))/distance : 0;
      const forward=distance ? -(travel.x*sin(turned)+travel.z*cos(turned))/distance : 1;
      fig.advanceBeastFeet(distance,dt,lateral,forward);
      fig.animate(time+beast.phase,0,-1,1,0);
      if(reach){
        this.contact.copy(this.boot).addScaledVector(this.direction,this.distance);
        this.contact.y+=lift*actor.size*(.43+.037*sin(this.distance*4));
        this.contact.copy(fig.graspBoot(this.contact,reach,lift));
      }
      fig.gaze?.track(this.hero,dt);
    }
  }

  update(dt:number,time:number) {
    if(this.done || !dt)return;
    if(!this.ankle)this.choosePath();
    const {leader,mark,direction,across,destination}=this;
    this.elapsed+=dt;
    // A tree can delay the approach. Never start the grab at a distance.
    if(this.graspTime || flat(leader.pos,mark)<.065)this.graspTime+=dt;
    const reach=smooth(this.graspTime,.04,.51);
    const lift=smooth(this.graspTime,.52,1.03);
    const drive=smooth(this.graspTime,.68,1.37);
    // Each planted step briefly takes up the slack, then the body slides.
    const pace=this.exitSpeed*drive*(1+.13*sin(this.distance*4));
    this.distance+=dt*pace;
    destination.copy(mark).addScaledVector(direction,this.distance);
    this.move(leader,destination,this.graspTime ? Math.max(.8,pace) : this.approachSpeed,dt,time,reach,lift);

    // Keep a corridor clear around the trailing body. Stagger the ranks
    // and give the laggards a little more speed to catch the procession.
    for(const [i,actor] of this.pack.entries()){
      const side=i%2 ? -1 : 1, row=Math.floor(i/2);
      const gap=actor.crawler ? 3.1*actor.size : 1.15*actor.size;
      destination.copy(this.boot).setY(0)
        .addScaledVector(direction,this.distance-1.7-row*(1.48+gap*.57))
        .addScaledVector(across,side*(.89+gap+.18*sin(time*2+i)));
      const offset=this.offset.subVectors(actor.pos,this.hero).setY(0);
      const along=offset.dot(direction), lateral=offset.dot(across);
      if(along>-.8 && along<3 && Math.abs(lateral)<gap+.55)
        destination.addScaledVector(across,(lateral<0 ? -1 : 1)*2);
      for(const other of this.pack){
        if(other===actor)continue;
        offset.subVectors(actor.pos,other.pos).setY(0);
        const space=(actor.crawler ? 1.68 : .68)*(actor.size+other.size);
        const separation=offset.length();
        if(separation<space)destination.addScaledVector(offset.normalize(),2.6*(space-separation));
      }
      this.move(actor,destination,clamp(flat(actor.pos,destination)*2.8,0,Math.max(4.2,pace+2)),dt,time);
    }
    if(this.elder && leader.crawler){
      this.elder.update(dt,this.hero,false);
      const head=leader.crawler.head;
      this.contact.lerpVectors(head.tips[0],head.tips[1],.5).lerp(head.mouth,.45);
    }
    if(this.pulling){
      this.contact.lerpVectors(this.boot,this.contact,smooth(this.graspTime,.51,.78));
      this.contact.y=clamp(this.contact.y,groundY+.068,.9);
      this.fall.pull(this.ankle!,this.contact);
      this.bounds.center.copy(this.hero).y=.28;
      this.screen.setFromProjectionMatrix(this.projection.multiplyMatrices(this.camera.projectionMatrix,this.camera.matrixWorldInverse));
      if(this.distance>2 && !this.screen.intersectsSphere(this.bounds))this.outFor+=dt;
      else this.outFor=0;
    }
    // Allow the last followers to keep walking behind the replay menu.
    if(this.outFor>3.5 || this.elapsed>15){this.done=true;this.outFor=4;}
  }
}
