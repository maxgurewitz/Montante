import { MathUtils } from "three";
import { DayNightCycle } from "./dayNight";

export const cloudSize=256;
export const cloudSpan=48;
// The fighter lookup is indexed by incidence, elevation (or material
// roughness for reflections) and sky diffusion. The clock also selects a
// projected shadow and lighting profile for every minute of the study.
export const fighterGrid=[128,32,8] as const;
export const minuteStride=12;
// The bake has one row for each minute of the day. A kill takes the clock on by many
// of them within a second, so go from one to the next without a jump.
export function minuteAt(rows:Float32Array,hour:number,out:Float32Array){
  const minute=MathUtils.euclideanModulo(hour*60,1440), t=minute%1;
  const a=Math.floor(minute)*minuteStride, b=(a+minuteStride)%(1440*minuteStride);
  for(let i=0;i<minuteStride;i++)out[i]=MathUtils.lerp(rows[a+i],rows[b+i],t);
  return out;
}

// Minutes past midnight, cover, wind, shafts and mote density in the units
// of the original study. Hold the night look until the sky starts to lighten.
const stops=[
  [320,22,35,0,0],
  [345,34,45,55,20],
  [384,39,55,52,50],
  [450,32,65,55,38],
  [540,30,80,0,18],
  [720,28,95,0,12],
  [900,36,105,0,20],
  [990,41,90,45,43],
  [1059,46,70,60,64],
  [1101,40,55,49,38],
  [1164,30,45,0,0],
  [1380,22,35,0,0],
] as const;

// Evaluate the same sun and sky as the terrain once per stop. Use a separate
// clock so preparing the table never advances the game.
function buildCycle(){
  const clock=new DayNightCycle();
  return stops.map(([minute,cover,wind,shafts,dust])=>{
    clock.setHour(minute/60);
    const y=clock.uniform.value.solar.y;
    const daylight=MathUtils.smoothstep(y,-.13,.035);
    const warmth=1-MathUtils.smoothstep(y,.08,.58);
    return {
      minute,cover,wind,shafts,dust,
      direction:clock.shadowSlope.clone().normalize(),
      shade:.19+daylight*(.46+.08*warmth),
      power:shafts*.01*daylight*(.036+.34*warmth),
      dustLight:daylight*(.30+.70*warmth),
      green:.91-.45*warmth,blue:.74-.58*warmth,
    };
  });
}

export const atmosphereCycle=/* @__PURE__ */ buildCycle();

export function atmosphereAt(hour:number){
  const minute=MathUtils.euclideanModulo(hour*60,1440);
  const n=atmosphereCycle.length;
  let index=n-1;
  if(minute>=atmosphereCycle[0].minute){
    while(minute<atmosphereCycle[index].minute)index--;
  }
  const a=atmosphereCycle[index], b=atmosphereCycle[(index+1)%n];
  const t=MathUtils.smoothstep(minute<a.minute ? minute+1440 : minute,
    a.minute,b.minute<a.minute ? b.minute+1440 : b.minute);
  const blend=(x:number,y:number)=>MathUtils.lerp(x,y,t);
  return {
    // Trilinear filtering blends between the centers of neighboring map slices.
    layer:(index+.5+t)/n,
    wind:blend(a.wind,b.wind)*.01,
    count:blend(a.dust,b.dust)*3.6,
    dustLight:blend(a.dustLight,b.dustLight),
    power:blend(a.power,b.power),
    green:blend(a.green,b.green),blue:blend(a.blue,b.blue),
  };
}
