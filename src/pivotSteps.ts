import { Euler, MathUtils, Quaternion, Vector3, type Object3D } from "three";
import { humanFit } from "./humanFit";
import { groundY } from "./world";
import type { WhirlwindEntry } from "./whirlwindEntry";

const up = new Vector3(0,1,0);
// Measured from the ankle to the front of the boot where it bears weight.
const ball = new Vector3(0,-humanFit.ankleY,-.13);

export class PivotSteps {
  readonly ankles = [new Vector3(),new Vector3()];
  readonly soles = [new Quaternion(),new Quaternion()];
  phase = 0;
  support = 0;
  contactEnd = 1;
  landed?: number;
  // The toe is loaded through the middle of stance. Both ends meet at
  // zero so swapping support feet cannot kick the pelvis sideways.
  get supportLoad() {
    const stance = Math.min(1, this.phase / this.contactEnd);
    return Math.sin(Math.PI * stance) ** 2;
  }

  private steps = 0;
  private angle = 0;
  private age = 0;
  private yaw = 0;
  private firstFoot = 0;
  private beat = 0;
  private readonly lastPosition = new Vector3();
  private readonly velocity = new Vector3();
  private moving = 0;
  get travelling() { return this.moving > 0; }
  private readonly anchors = [new Vector3(),new Vector3()];
  private readonly lastSupportToe = new Vector3();
  private readonly destination = new Vector3();
  private readonly offset = new Vector3();
  private readonly soleAngles = new Euler(0,0,0,"YXZ");

  start(root: Object3D, entry: WhirlwindEntry, foot: number) {
    for(let i=0;i<2;i++){
      const toe=this.anchors[i].copy(ball).applyQuaternion(entry.soles[i].last).add(entry.ankles[i].last);
      root.localToWorld(toe);
    }
    this.startFromContacts(root,this.anchors,foot);
  }

  startFromContacts(root: Object3D, toes: readonly Vector3[], foot: number) {
    this.steps=this.angle=this.age=this.phase=this.beat=0;
    this.support=this.firstFoot=foot;
    this.landed=undefined;
    this.lastPosition.copy(root.position);
    this.velocity.set(0,0,0);
    this.moving = 0;
    this.yaw=root.rotation.y;
    for(let i=0;i<2;i++){
      this.anchors[i].copy(toes[i]);
      this.anchors[i].y=Math.max(groundY,this.anchors[i].y);
    }
    this.lastSupportToe.copy(this.anchors[foot]);
  }

  private touchdown(out: Vector3, foot: number, root: Object3D, direction: number,
    yawRate: number, until: number, stepTime: number, openStance: number) {
    const side=foot ? 1 : -1;
    // Slightly ahead of the hip, so the knee passes over the ball of the foot.
    out.set(side*(.075 + .24*openStance*(1-.65*this.moving)),0,(-.16-side*direction*.14)*(1-.76*this.moving))
      .applyAxisAngle(up,root.rotation.y+yawRate*until)
      .add(root.position).addScaledVector(this.velocity,until+.48*this.contactEnd*stepTime);
    out.y=groundY;
  }

  update(root: Object3D, age: number, angle: number, direction: number, openStance = 0,
    finishStep = false, sweepScale = 1, plan?: { toes: readonly Vector3[]; steps: number; weight: number }) {
    this.landed=undefined;
    const dt=age-this.age;
    const travel=this.velocity.subVectors(root.position,this.lastPosition).setY(0).length();
    this.velocity.multiplyScalar(dt>0 ? 1/dt : 0);
    // An authored pair of plants already includes the travel of the root.
    this.moving=(1-(plan?.weight ?? 0))*MathUtils.smoothstep(this.velocity.length(),.8,4.2);
    this.contactEnd=1-.40*this.moving;
    const yawChange=root.rotation.y-this.yaw;
    const yawRate=dt>0 ? Math.atan2(Math.sin(yawChange),Math.cos(yawChange))/dt : 0;
    // Moving through the arena needs more frequent catches than pivoting in place.
    let advance=Math.max((angle-this.angle)/Math.PI,travel/(1.12 - .28 * openStance * this.moving));
    if (plan) advance=MathUtils.lerp(advance,Math.max(0,plan.steps-this.steps),plan.weight);
    // A foot already in the air must reach its next contact even if the
    // mouse stops turning the body. Never start another step on the clock.
    if (finishStep && !plan && !this.travelling) {
      const end = 2 * Math.floor(this.beat / 2) + (this.beat % 2 ? 2 : 1.12);
      advance = Math.min(end + 1e-9 - this.steps, Math.max(advance, dt * 2.8));
    }
    this.steps+=advance;
    const cycle=Math.floor(this.steps/2), withinTurn=this.steps-2*cycle;
    // A longer driving pivot gives the outside leg room to sweep; the other
    // foot catches under the body for a shorter turn before the next drive.
    const driving=withinTurn<1.12;
    const duration=driving ? 1.12 : .88;
    const beat=2*cycle+Number(!driving);
    this.phase=(driving ? withinTurn : withinTurn-1.12)/duration;
    this.support=(this.firstFoot+beat)%2;
    const halfTime=advance>0 ? MathUtils.clamp(dt/advance,.095,.36) : .30;
    const stepTime=duration*halfTime;
    if(beat!==this.beat){
      this.landed=this.support;
      this.anchors[1-this.support].copy(this.lastSupportToe);
      this.touchdown(this.anchors[this.support],this.support,root,direction,yawRate,-this.phase*stepTime,stepTime,openStance);
      if (plan) this.anchors[this.support].lerp(plan.toes[this.support],plan.weight);
    }
    this.beat=beat;
    const free=1-this.support;
    this.touchdown(this.destination,free,root,direction,yawRate,(1-this.phase)*stepTime,(2-duration)*halfTime,openStance);
    if (plan) this.destination.lerp(plan.toes[free],plan.weight);
    const sweep=Math.sin(Math.PI*this.phase)**2;
    for(let i=0;i<2;i++){
      const side=i ? 1 : -1, planted=i===this.support;
      const toe=this.ankles[i].copy(this.anchors[i]);
      if(planted){
        // At travelling speed push off into a brief bound. A longer planted
        // phase would drag the trailing leg out from under the pelvis.
        if(this.phase>this.contactEnd){
          const flight=this.phase-this.contactEnd;
          toe.addScaledVector(this.velocity,flight*stepTime);
          toe.y+=.10*this.moving*MathUtils.smoothstep(this.phase,this.contactEnd,1);
        }
        this.lastSupportToe.copy(toe);
      }else{
        const sweepPhase=MathUtils.smootherstep(this.phase,0,1);
        toe.lerp(this.destination,MathUtils.lerp(sweepPhase,this.phase,.6*this.moving));
        // The free leg sweeps outside the planted knee, then gathers underneath.
        const width=(driving ? .40 : .27)*(1-.48*this.moving)*sweepScale;
        const rise=(driving ? .17 : .125)*(.45 + .55*sweepScale);
        this.offset.set(side*width,rise,-side*direction*.14*sweepScale).multiplyScalar(sweep)
          .applyAxisAngle(up,root.rotation.y);
        toe.add(this.offset);
      }
      root.worldToLocal(toe);
      const heelLift=.06+(planted ? .37*this.phase**2 : .37*(1-this.phase)**2+.14*sweep);
      const toeOut=-side*.18 + direction*.33*(planted ? this.phase-.5 : .5-this.phase);
      this.soles[i].setFromEuler(this.soleAngles.set(-heelLift,toeOut,0,"YXZ"));
      toe.sub(this.offset.copy(ball).applyQuaternion(this.soles[i]));
    }
    this.angle=angle;this.age=age;this.yaw=root.rotation.y;
    this.lastPosition.copy(root.position);
  }
}
