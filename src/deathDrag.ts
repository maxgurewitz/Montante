import { Camera, Frustum, MathUtils, Matrix4, Sphere, Vector2, Vector3 } from "three";
import { graspBoot } from "./beastPose";
import { ringsOf } from "./centipedeRig";
import { chimeraSize } from "./chimeraRig";
import { grizzlySize } from "./grizzlyRig";
import { ankleAt, nearestAnkle, pullAnkle } from "./playerKnockdown";
import { bodyOf, poseEnemy } from "./rules/bodies";
import { centipedeLives, haulCrawler, hullOf, stepCentipede } from "./rules/centipede";
import { chimeraLives, dragReach, haulChimera } from "./rules/chimera";
import { cyclopsHaulReach, cyclopsLives, haulCyclops } from "./rules/cyclops";
import type { Entity } from "./rules/ecs";
import { leadEnemy } from "./rules/enemies";
import { grizzlyDragReach, grizzlyLives, haulGrizzly } from "./rules/grizzly";
import { Archer, Beast, chimera, Crawler, cyclops, Facing, grizzly, Knocked, living, Position } from "./rules/schema";
import { wood } from "./rules/wood";
import { groundY } from "./world";

const {sin,cos,hypot,atan2,PI}=Math;
const {smoothstep:smooth,clamp}=MathUtils;
const v=()=>new Vector3();
const flat=(a:Vector3,b:Vector3)=>hypot(a.x-b.x,a.z-b.z);
// `pos` is a row of whichever game was entered, so the scene can be planned in
// the run itself and played out on a copy of it. A crawler goes where its first
// ring goes.
type Member={ kind:"beast"|"lion"|"bear"|"crawler"|"giant"; e:Entity; pos:Vector3; size:number; reach:number };

function view(camera:Camera) {
  camera.updateMatrixWorld();
  return new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
}

// The pack takes the fallen fighter away. It goes by the camera, so it is a
// scene for one screen, and moves the enemies of a game set aside for it.
//
// Choose the pack at the instant of the lethal blow, before the camera
// follows the fall. An unseen archer cannot start a procession by itself.
export class DeathDrag {
  static plan(f:Entity,camera:Camera) {
    const screen=view(camera), hero=Position.at(f);
    const pack:Member[]=[];
    let nearest:Member|undefined, best=Infinity;
    const consider=(actor:Member,visible:boolean)=>{
      pack.push(actor);
      const distance=flat(actor.pos,hero);
      if(visible && distance<best){nearest=actor;best=distance;}
    };
    const seen=(pos:Vector3,y:number,r:number)=>screen.intersectsSphere(new Sphere(pos.clone().setY(y),r));
    for(const e of living.enemies){
      poseEnemy(e);
      const pos=Position.at(e), {head,root}=bodyOf(e), size=root.scale.x;
      consider({kind:"beast",e,pos,size,reach:1.01*size},seen(pos,.86*size,.57*size) ||
        screen.intersectsSphere(new Sphere(head.getWorldPosition(v()),.34*size)));
    }
    if(chimeraLives()){
      const pos=Position.at(chimera);
      consider({kind:"lion",e:chimera,pos,size:chimeraSize,reach:dragReach()},seen(pos,1.4,2.9));
    }
    if(grizzlyLives()){
      const pos=Position.at(grizzly);
      consider({kind:"bear",e:grizzly,pos,size:grizzlySize,reach:grizzlyDragReach},seen(pos,2.6,4.2));
    }
    if(centipedeLives())for(const e of living.crawlers){
      const size=Crawler.scale[e], pos=Position.at(ringsOf(e)[0]);
      consider({kind:"crawler",e,pos,size,reach:flat(pos,Crawler.mouth.at(e))+.17},
        hullOf(e).some(h=>seen(h.point,.42*size,.68*h.radius*size)));
    }
    if(cyclopsLives()){
      const pos=Position.at(cyclops);
      consider({kind:"giant",e:cyclops,pos,size:2.2,reach:cyclopsHaulReach},seen(pos,1.6,1.7) || seen(pos,4.2,1.3));
    }
    if(!nearest)return;
    return new DeathDrag(f,camera,nearest,pack.filter(actor=>actor!==nearest));
  }

  private readonly direction=v();
  private readonly across=v();
  private readonly mark=v();
  private readonly boot=v();
  private readonly motion=v();
  private readonly destination=v();
  private readonly offset=v();
  private readonly going=new Vector2();
  private readonly screen=new Frustum();
  private readonly projection=new Matrix4();
  private readonly contact=v();
  private readonly bounds=new Sphere(v(),1.35);
  private ankle?:number;
  private elapsed=0;
  private graspTime=0;
  private distance=0;
  private exitSpeed=0;
  private approachSpeed=0;
  private outFor=0;
  private done=false;
  // Whether the leader looks at the body yet.
  private faced=false;
  get started(){return this.elapsed>0;}
  get pulling(){return this.graspTime>=.51;}
  get departed(){return this.outFor>.22;}
  // Which way they go, once they have made up their minds.
  get heading(){return this.ankle===undefined ? undefined : this.direction;}

  private constructor(private readonly f:Entity,private readonly camera:Camera,readonly leader:Member,
    private readonly pack:Member[]){}
  private get hero() {return Position.at(this.f);}

  // Pick a clear line through the trees, favoring the side the hunter is
  // already on, the foot end of the body and a reasonably near screen edge.
  private choosePath() {
    const {leader,hero,boot}=this;
    this.ankle=nearestAnkle(Knocked,this.f,leader.pos);
    boot.copy(ankleAt(Knocked,this.f,this.ankle));
    const outward=v().subVectors(boot,hero).setY(0).normalize();
    const hunter=v().subVectors(leader.pos,boot).setY(0).normalize();
    const screen=view(this.camera);
    const right=v().setFromMatrixColumn(this.camera.matrixWorld,0).setY(0).normalize();
    const near=v().setFromMatrixColumn(this.camera.matrixWorld,2).setY(0).normalize();
    const oaks=[...wood.standing(boot)];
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
      for(const oak of oaks){
        const delta=v().subVectors(oak.position,boot).setY(0);
        const along=clamp(delta.dot(dir),0,edge+leader.reach+1);
        const clearance=delta.addScaledVector(dir,-along).length()-oak.radius;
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
    // A giant takes his time over it.
    const giant=leader.kind==="giant";
    this.approachSpeed=clamp(flat(leader.pos,this.mark)/1.6,giant ? 2.6 : 3.6,giant ? 4.4 : 9);
    this.exitSpeed=clamp((length+1.6)/3.2,2.75,giant ? 3.3 : 5.8);
  }

  private move(actor:Member,to:Vector3,speed:number,dt:number,reach=0,lift=0) {
    const {kind,e,pos}=actor, crawler=kind==="crawler", giant=kind==="giant", body=crawler ? ringsOf(e)[0] : e;
    const before=this.offset.copy(pos);
    const delta=this.motion.subVectors(to,pos).setY(0);
    const d=delta.length(), radius=.46*actor.size;
    const obstruction=!reach && wood.firstImpact(pos,delta.x,delta.z,radius);
    if(obstruction && obstruction.fraction*d<radius+.56){
      const {normal}=obstruction;
      const sign=normal.y*delta.x-normal.x*delta.z<0 ? -1 : 1;
      delta.set(sign*normal.y,0,-sign*normal.x);
    }
    pos.addScaledVector(delta.normalize(),Math.min(speed*dt,d));
    if(!reach)wood.slide(pos,radius);
    const travel=this.motion.subVectors(pos,before).setY(0), distance=travel.length();
    // A ring and the giant look along +z, and every other body along -z.
    const yaw=Facing.yaw[body]+(crawler || giant ? PI : 0), bear=kind==="bear";
    // The bear is too long to turn round beside the body. It keeps its face to
    // it, and steps back or sideways to where it can take hold.
    const facing=bear && actor===this.leader ? atan2(pos.x-this.boot.x,pos.z-this.boot.z)
      : actor===this.leader && (reach || d<.8) ? atan2(this.direction.x,this.direction.z)
      : distance>.001 ? atan2(-travel.x,-travel.z) : yaw;
    const diff=facing-yaw, turn=dt*(giant ? 2.6 : bear ? 3.2 : 6);
    const turned=yaw+clamp(atan2(sin(diff),cos(diff)),-turn,turn);
    if(actor===this.leader)this.faced=Math.abs(sin(diff/2))<.12;
    Facing.yaw[body]=crawler || giant ? turned-PI : turned;
    if(crawler)haulCrawler(e,dt,travel,reach);
    else if(kind==="lion")this.contact.copy(haulChimera(dt,distance/dt,reach,lift));
    else if(bear){
      const teeth=haulGrizzly(dt,travel,reach,lift);
      if(actor===this.leader)this.contact.copy(teeth);
    }
    else if(giant){
      this.contact.copy(this.boot).addScaledVector(this.direction,this.distance).y+=.10+.46*lift+.03*lift*sin(this.distance*3);
      const hand=haulCyclops(dt,{going:this.going.set(travel.x,travel.z).divideScalar(dt),boot:this.contact,reach});
      if(actor===this.leader)this.contact.copy(hand);
    }
    else leadEnemy(e,travel.x,travel.z,dt,reach ? rig=>{
      this.contact.copy(this.boot).addScaledVector(this.direction,this.distance);
      this.contact.y+=lift*actor.size*(.43+.037*sin(this.distance*4));
      this.contact.copy(graspBoot(rig,{stride:Beast,archer:Archer,e},this.contact,reach,lift));
    } : undefined);
  }

  update(dt:number,time:number) {
    if(this.done || !dt)return;
    if(this.ankle===undefined)this.choosePath();
    const {leader,mark,direction,across,destination}=this;
    this.elapsed+=dt;
    // A tree can delay the approach. Never start the grab at a distance.
    const giant=leader.kind==="giant";
    if(this.graspTime || flat(leader.pos,mark)<.065 && (!(giant || leader.kind==="bear") || this.faced))this.graspTime+=dt*(giant ? .75 : 1);
    const reach=smooth(this.graspTime,.04,.51);
    const lift=smooth(this.graspTime,.52,1.03);
    const drive=smooth(this.graspTime,.68,1.37);
    // Each planted step briefly takes up the slack, then the body slides.
    const pace=this.exitSpeed*drive*(1+.13*sin(this.distance*4));
    this.distance+=dt*pace;
    destination.copy(mark).addScaledVector(direction,this.distance);
    this.move(leader,destination,this.graspTime ? Math.max(.8,pace) : this.approachSpeed,dt,reach,lift);

    // Keep a corridor clear around the trailing body. Stagger the ranks
    // and give the laggards a little more speed to catch the procession.
    for(const [i,actor] of this.pack.entries()){
      const side=i%2 ? -1 : 1, row=Math.floor(i/2);
      const gap=actor.kind==="crawler" ? 3.1*actor.size : 1.15*actor.size;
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
        const space=(actor.kind==="crawler" ? 1.68 : .68)*(actor.size+other.size);
        const separation=offset.length();
        if(separation<space)destination.addScaledVector(offset.normalize(),2.6*(space-separation));
      }
      this.move(actor,destination,clamp(flat(actor.pos,destination)*2.8,0,Math.max(4.2,pace+2)),dt);
    }
    if(centipedeLives()){
      stepCentipede(dt);
      const {e}=leader;
      if(leader.kind==="crawler")this.contact.lerpVectors(Crawler.tips.at(e*2),Crawler.tips.at(e*2+1),.5).lerp(Crawler.mouth.at(e),.45);
    }
    if(this.pulling){
      this.contact.lerpVectors(this.boot,this.contact,smooth(this.graspTime,.51,.78));
      this.contact.y=clamp(this.contact.y,groundY+.068,.9);
      pullAnkle(Knocked,this.f,this.ankle!,this.contact);
      this.bounds.center.copy(this.hero).y=.28;
      this.screen.setFromProjectionMatrix(this.projection.multiplyMatrices(this.camera.projectionMatrix,this.camera.matrixWorldInverse));
      if(this.distance>2 && !this.screen.intersectsSphere(this.bounds))this.outFor+=dt;
      else this.outFor=0;
    }
    // Allow the last followers to keep walking behind the replay menu.
    if(this.outFor>3.5 || this.elapsed>15){this.done=true;this.outFor=4;}
  }
}
