// Nibbles are expanded once at startup. Mipmaps and lighting arithmetic operate
// on ordinary linear UNORM values, including on mobile WebGL.
const assets = import.meta.glob<string>("./light-bakes/*.bin", {
  eager:true, query:"?url&inline", import:"default",
});
export const horizonSize = 128;
export const treeSeeds = [305,9341,61702] as const;
export function bakedBytes(name:string, length:number) {
  const url=assets[`./light-bakes/${name}.bin`];
  if (!url) throw new Error(`Missing lighting bake: ${name}`);
  const data=atob(url.slice(url.indexOf(",")+1));
  if(data.length*2 !== length) throw new Error(`Stale lighting bake: ${name}. Run pnpm bake:lighting.`);
  const bytes=new Uint8Array(length);
  for(let i=0;i<data.length;i++){
    const pair=data.charCodeAt(i);
    bytes[2*i]=(pair>>4)*17; bytes[2*i+1]=(pair&15)*17;
  }
  return bytes;
}
