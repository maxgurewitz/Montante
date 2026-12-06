import { MathUtils, Vector3 } from "three";
import { StumbleSteps } from "./stumble";

const turn = 2*Math.PI;
export const whirlwindDuration = 2.6;
export const whirlwindCooldown = 5;
export const whirlwindBladeScale = new Vector3(1, 1.25, 1);
const gather = .22, brake = .30, revolutions = 4;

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
  sample(x:number,y:number,time:number) {
    if(Math.hypot(x,y)<.42){this.reset();return 0;}
    if(time<this.lastTime)return 0;
    const angle=Math.atan2(y,x);
    const delta=this.angle===undefined ? 0 : Math.atan2(Math.sin(angle-this.angle),Math.cos(angle-this.angle));
    if(time-this.lastTime>180 || Math.abs(delta)>Math.PI*.59)this.reset();
    if(this.angle!==undefined)this.travel+=delta;
    this.angle=angle;
    this.lastTime=time;
    this.samples.push({time,travel:this.travel});
    while(this.samples[0].time<time-640)this.samples.shift();
    const total=this.travel-this.samples[0].travel;
    if(Math.abs(total)<turn*.92)return 0;
    this.reset();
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
  get weight() {
    return MathUtils.smoothstep(this.age,0,gather)*(1-MathUtils.smoothstep(this.age,whirlwindDuration-brake,whirlwindDuration));
  }
  get entry() { return 1-MathUtils.smootherstep(this.age,0,gather); }
  get pass() { return Math.min(revolutions-1,Math.floor(this.angle/turn)); }
  remaining(now:number) { return Math.max(0,this.readyAt-now); }
  start(now:number, direction:number) {
    if(this.active || this.remaining(now)>0)return false;
    this.active=true;
    this.direction=direction;
    this.age=this.angle=0;
    return true;
  }
  advance(dt:number) {
    const before=this.angle;
    const t=this.age=Math.min(whirlwindDuration,this.age+dt);
    // Integrate a ramp into the pivot and its matching friction on the way out.
    const total=whirlwindDuration-(gather+brake)/2;
    const travel=t<gather ? .5*t*t/gather : t>whirlwindDuration-brake
      ? total-.5*(whirlwindDuration-t)**2/brake : t-gather/2;
    this.angle=turn*revolutions*travel/total;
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
