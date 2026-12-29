import * as T from "three";
import { AirWake } from "./airWake";
import type { Chimera } from "./chimera";
import type { GroundDirt } from "./groundDirt";
import { attackTrace } from "./rules/chimera";

// Sample the final posed bones, after the neck springs, recoil and foot IK.
export class ChimeraWake {
  readonly air=new AirWake([.04,.53,.96],9);
  private readonly base=new T.Vector3();
  private readonly tip=new T.Vector3();
  private readonly lastBase=new T.Vector3();
  private readonly lastTip=new T.Vector3();
  private readonly carry=[0,0,0];
  private last?:string;
  private struck=false;

  reset(){
    this.last=undefined;
    this.struck=false;
    this.air.reset();
  }
  update(dt:number,boss:Chimera|undefined,dirt:GroundDirt){
    const trace=boss && attackTrace();
    const kind=trace?.kind;
    if(trace) {
      const node=boss.nodes[trace.joint];
      this.base.copy(node.localToWorld(trace.from));
      this.tip.copy(node.localToWorld(trace.to));
    }
    if(kind!==this.last){
      this.carry.fill(0);
      this.struck=false;
      if(kind)this.air.reset();
    }
    this.air.updatePoints(dt,!!trace,this.base,this.tip);
    if(trace){
      if(kind===this.last && kind!=="charge"){
        dirt.bladeSweep(this.lastBase,this.lastTip,this.base,this.tip,dt,0,this.carry,1.38);
      }
      if(kind==="fang" && trace.progress>=.60 && !this.struck){
        // The snake lunges at torso level; the pressure burst lands below
        // the fangs. A high, interrupted lunge cannot tear up the ground.
        if(this.tip.y<1.65)dirt.fangStrike(this.tip,this.lastTip);
        this.struck=true;
      }
      this.lastBase.copy(this.base);
      this.lastTip.copy(this.tip);
    }
    this.last=kind;
  }
}
