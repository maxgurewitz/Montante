// Keep the original layout available for comparisons with older captures.
export const referenceSeed = 7189;

export function nextWorldSeed(override:string|null, previous?:number){
  if(override?.trim() && Number.isFinite(Number(override)))return Number(override) | 0;
  const seed=Math.floor(Math.random()*0x100000000) | 0;
  return seed===previous ? (seed+1) | 0 : seed;
}

// Only the patch at the fallen sword survives a dawn restart. Its centre
// stays in world space even after the terrain window streams out and back.
export class Clearing {
  constructor(readonly x:number,readonly z:number,readonly radius=3.25){}
  contains(x:number,z:number){
    return (x-this.x)**2+(z-this.z)**2<=this.radius**2;
  }
}

// The landscape generators share the same exclusion area, so trunks and
// banks cannot obstruct the walk to the sword or the keeper's platform.
export interface ReturnSite {
  x:number;
  z:number;
  area:Clearing;
  blocks:(x:number,z:number)=>boolean;
}

// What is left of a fallen fighter: their sword in the ground, and the spot
// from which the next one picks it up, looking along the yaw.
export interface Landing {x:number;z:number;standX:number;standZ:number;yaw:number}
export const approachDistance=5.8;
export function returnSite({x,z,standX,standZ,yaw}:Landing):ReturnSite {
  const area=new Clearing(x,z), dx=Math.sin(yaw), dz=Math.cos(yaw);
  // Keep the approach and reward platform unobstructed.
  const blocks=(u:number,v:number)=>{
    const along=(u-standX)*dx+(v-standZ)*dz, side=(u-standX)*dz-(v-standZ)*dx;
    return area.contains(u,v) || (along>=-6.6 && along<=approachDistance+1 && Math.abs(side)<(along>0 ? 3.45 : 2.15));
  };
  return {x:standX,z:standZ,area,blocks};
}

// Place both landmarks together so a bank can never push the starting
// oak back into the camera's view of the keeper and the canvas.
export function openingLayout(seed:number){
  if(seed===referenceSeed)return {
    pond:{x:12.5,z:-2.15,rx:11.4,rz:9.9,yaw:0,chart:0},
    oak:{x:-3.65,z:1.65,scale:.88},
  };
  let state=Math.imul(seed ^ 0xafd217,0x9e3779b1);
  const rand=()=> (state=Math.imul(state,1664525)+1013904223>>>0)/4294967296;
  const side=rand()<.5 ? -1 : 1;
  const rx=7+3.6*rand(), rz=rx*(.72+.28*rand()), yaw=2*Math.PI*rand();
  const c=Math.cos(yaw), s=Math.sin(yaw);
  // The four baked shorelines fit inside a unit circle. Keep their
  // rotated extent outside the walk from the player to the far lip of the lift.
  const behindLift=rand()<.22;
  const x=behindLift ? side*(1+6*rand()) : side*(2.45+Math.hypot(rx*c,rz*s));
  const z=behindLift ? -4.15-Math.hypot(rx*s,rz*c) : 5.5-15*rand();
  return {
    pond:{x,z,rx,rz,yaw,chart:Math.floor(rand()*4)},
    oak:{x:-side*(4.35+2.6*rand()),z:2.4-8.5*rand(),scale:.76+.22*rand()},
  };
}
