import { MathUtils, Quaternion, Vector3, type Mesh } from "three";
import type { Figure } from "./figures";
import type { RewardSlot } from "./bossRewards";

const ease=MathUtils.smootherstep, half=1.80, fastened=1.36;
export const bothBandsFastened=half+fastened, fittingFinished=2*half+.32;

// The front lip is where the opposite thumb presses the cuff onto the biceps.
export const armbandClasp=new Vector3(0,-.185,-.080);

export class ArmbandFitting {
  private readonly target=new Vector3();
  private readonly anchor=new Vector3();
  private readonly palm=new Vector3();
  private readonly local=new Quaternion();
  private readonly board=new Quaternion();
  private readonly rotation=new Quaternion();
  readonly pose={holder:1, reach:0, lift:0, engage:0, crouch:0, target:this.target};

  constructor(private readonly slot:RewardSlot, private readonly worn:Mesh[]){}

  sample(t:number){
    const second=t>=half, done=t>=2*half;
    const age=second ? t-half : t;
    const p=this.pose;
    p.holder=second && !done ? 0 : 1;
    p.engage=ease(t,0,.33)*(1-ease(t,2*half,fittingFinished));
    p.reach=ease(age,0,.48)*(1-ease(age,fastened,half-.06));
    p.lift=ease(age,.53,1.29);
    p.crouch=ease(age,0,.51)*(1-ease(age,.58,1.10));
    this.slot.model.children[p.holder].localToWorld(p.target.copy(armbandClasp));
    return p;
  }

  update(t:number,hero:Figure){
    for(const i of [0,1]){
      const age=t-(i===1 ? 0 : half), cloth=this.slot.model.children[i], band=this.worn[i];
      if(age<.51)continue;
      cloth.visible=false;band.visible=true;
      if(age>=fastened){
        band.position.set(0,0,0);band.quaternion.identity();continue;
      }
      const arm=band.parent!;
      // Start at the exact pose on the cloth. Turn the hollow sleeve in the
      // lifting palm, then settle it concentrically around the receiving arm.
      cloth.getWorldQuaternion(this.board);
      arm.getWorldQuaternion(this.local).invert();
      this.rotation.copy(this.local).multiply(this.board);
      band.quaternion.copy(this.rotation).slerp(identity,this.pose.lift);
      cloth.localToWorld(this.anchor.copy(armbandClasp));
      hero.palmAt(1-i,this.palm);
      this.anchor.lerp(this.palm,ease(age,.51,.65));
      arm.worldToLocal(this.anchor);
      band.position.copy(this.anchor).sub(this.palm.copy(armbandClasp).applyQuaternion(band.quaternion))
        .multiplyScalar(1-ease(age,1.22,fastened));
    }
  }

  finish(equipped:boolean){
    for(const band of this.worn){
      band.visible=equipped;band.position.set(0,0,0);band.quaternion.identity();
    }
    for(const item of this.slot.model.children)item.visible=true;
  }
}
const identity=new Quaternion();
