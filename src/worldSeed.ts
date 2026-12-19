// Keep the original layout available for comparisons with older captures.
export const referenceSeed = 7189;

export function nextWorldSeed(override:string|null, previous?:number){
  if(override?.trim() && Number.isFinite(Number(override)))return Number(override) | 0;
  const seed=Math.floor(Math.random()*0x100000000) | 0;
  return seed===previous ? (seed+1) | 0 : seed;
}
