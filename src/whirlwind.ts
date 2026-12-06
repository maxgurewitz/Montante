import { MathUtils, Vector3 } from "three";
import { StumbleSteps } from "./stumble";

const turn = 2*Math.PI;
export const whirlwindDuration = 10;
export const whirlwindCooldown = 5;
export const whirlwindBladeScale = new Vector3(1, 1.25, 1);
const gather = .22, brake = .22, inputGrace = .27;
const angularSpeed = 1.7 * turn;

// Count signed travel in a sliding time window. Opposite arcs undo each other.
// A center crossing, pointer lift or long gap starts a fresh gesture.
export class AttackCircle {
  private angle?:number;
  private lastTime=-Infinity;
  private travel=0;
  private samples:{time:number; travel:number}[]=[];
  reset() {
    this.samples.length=0;
    this.angle=undefined;
    this.lastTime=-Infinity;
    this.travel=0;
  }
  sample(x:number,y:number,time:number, sustainingDirection = 0) {
    if(Math.hypot(x,y)<.42){this.reset();return 0;}
    if(time<this.lastTime)return 0;
    const angle=Math.atan2(y,x);
    const delta=this.angle===undefined ? 0 : Math.atan2(Math.sin(angle-this.angle),Math.cos(angle-this.angle));
    if(time-this.lastTime>180 || Math.abs(delta)>Math.PI*.59)this.reset();
    if(this.angle!==undefined)this.travel+=delta;
    this.angle=angle;
    this.lastTime=time;
    if (sustainingDirection) {
      // Require new angular progress. A held stick or a small back-and-forth
      // motion cannot keep extending the attack.
      if (this.travel * sustainingDirection < turn / 10) return 0;
      this.travel = 0;
      return sustainingDirection;
    }
    this.samples.push({time,travel:this.travel});
    while(this.samples[0].time<time-640)this.samples.shift();
    const total=this.travel-this.samples[0].travel;
    if(Math.abs(total)<turn*.92)return 0;
    this.travel=0;
    this.samples.length=0;
    return Math.sign(total);
  }
}

export class Whirlwind {
  readonly entryBlade=new Vector3();
  readonly entryGrip=new Vector3();
  active=false;
  direction=1;
  age=0;
  angle=0;
  private readyAt=-Infinity;
  private brakeAt=0;
  private released=false;
  get finished() { return this.age >= this.brakeAt + brake; }
  get weight() {
    return MathUtils.smoothstep(Math.min(this.age,this.brakeAt),0,gather) *
      (1-MathUtils.smoothstep(this.age,this.brakeAt,this.brakeAt+brake));
  }
  get entry() { return 1-MathUtils.smootherstep(this.age,0,gather); }
  get pass() { return Math.floor(this.angle/turn); }
  remaining(now:number) { return Math.max(0,this.readyAt-now); }
  start(now:number, direction:number) {
    if(this.active || this.remaining(now)>0)return false;
    this.active=true;
    this.direction=direction;
    this.age=this.angle=0;
    this.released=false;
    this.brakeAt=inputGrace;
    return true;
  }
  sustain() {
    if (this.active && !this.released && this.age < this.brakeAt)
      this.brakeAt = Math.min(whirlwindDuration - brake, this.age + inputGrace);
  }
  release() {
    if (!this.active || this.released) return;
    this.released=true;
    // Even a circle completed on pointer-up carries the blade out of its guard.
    this.brakeAt=Math.min(this.brakeAt, Math.max(this.age, gather * .6));
  }
  advance(dt:number) {
    const before=this.angle;
    this.age=Math.min(this.brakeAt+brake,this.age+dt);
    const driving=Math.min(this.age,this.brakeAt);
    const ramp=Math.min(driving,gather);
    const drivenAngle=angularSpeed*(.5*ramp*ramp/gather + driving-ramp);
    // Decelerate from the speed reached when the gesture ended, even mid-windup.
    const coasting=this.age-driving;
    const exitSpeed=angularSpeed*Math.min(1,this.brakeAt/gather);
    this.angle=drivenAngle + exitSpeed*coasting*(1-.5*coasting/brake);
    return this.direction*(this.angle-before);
  }
  stop(now:number) {
    if(!this.active)return;
    this.active=false;
    this.readyAt=now+whirlwindCooldown;
  }
  reset() { this.active=false;this.age=this.angle=0;this.readyAt=-Infinity; }
}

export class DizzySteps extends StumbleSteps {
  constructor(private readonly drift:number){super([.34,.77],.14);}
  distance(t:number){return this.drift*(1-(1-t)**2);}
}
