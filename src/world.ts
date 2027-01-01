import * as THREE from "three";
import { groundSurface } from "./groundSurface";
import { referenceSeed, type Clearing } from "./worldSeed";

export const groundY = -0.035;

export function createGround(scene: THREE.Scene, seed = referenceSeed, fairyPosition=new THREE.Vector3(0,-1000,0), hatch = new THREE.Vector4(0,0,0,0), canvasClearing = new THREE.Vector3(), partnerCanvas = new THREE.Vector4()) {
  const { material, cover, undergrowth, understory, samplePatches, sampleSurface, lampUniforms } = groundSurface(seed,fairyPosition,hatch);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(512, 512), material);
  ground.rotation.x = -Math.PI / 2;
  ground.name = "ground";

  // To fall away in the distance, it needs more corners than four.
  function bend() { ground.geometry.dispose(); ground.geometry = new THREE.PlaneGeometry(384, 384, 128, 128); }

  const cell = 8;
  scene.add(ground);
  let lastX = Infinity, lastZ = Infinity;
  function update(x: number, z: number) {
    const cx = Math.floor(x/cell), cz = Math.floor(z/cell);
    if (cx === lastX && cz === lastZ) return;
    lastX = cx; lastZ = cz;
    ground.position.set(cx*cell, groundY, cz*cell);
    cover.update(cx*cell,cz*cell);
  }
  // A dawn return keeps the soil of one clearing as it was.
  let clearing: Clearing | undefined;
  function setSeed(next:number,area?:Clearing){
    if(next===seed && !clearing && !area)return;
    clearing=area;
    // Refill the current cell in place. Footsteps, shadows and the lift
    // still refer to these same samplers and textures.
    seed=next;
    cover.setSeed(seed,area);
    lastX=lastZ=Infinity;
  }
  function setPonds(depth?: (x:number,z:number)=>number){
    if(!depth && !cover.pondDepth)return;
    cover.setPonds(depth);
    lastX=lastZ=Infinity;
  }
  return {update,bend,setSeed,setPonds,sampleSurface,lampUniforms,material,undergrowth,understory,cover,samplePatches,hatch,canvasClearing,partnerCanvas};
}
