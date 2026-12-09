import { shadowReceiver } from "./shadowReceiver";
import * as THREE from "three";

import { dayNight, daylightShader } from "./dayNight";
import { fairyLightShader } from "./fairyLight";
import { grassPigmentShader, groundSurface } from "./groundSurface";

export const groundY = -0.035;

function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function grassTuft() {
  const rand = random(192);
  const positions: number[] = [], blades: number[] = [];
  for (let i = 0; i < 14; i++) {
    const angle = rand() * Math.PI * 2;
    const dx = Math.sin(angle), dz = Math.cos(angle);
    const radius = .105 * Math.sqrt(rand()), x = dx * radius, z = dz * radius;
    const h = .09 + rand() * .18, lean = .04 + rand() * .15;
    const w = .011 + rand() * .009;
    const left = [x - dz*w, 0, z + dx*w], right = [x + dz*w, 0, z - dx*w];
    const bend = [x + dx*lean*.4, h*.75, z + dz*lean*.4];
    const tip = [x + dx*lean, h, z + dz*lean];
    const mid = [bend[0]+dz*w*.75, bend[1], bend[2]-dx*w*.75];
    positions.push(...left,...right,...mid,...left,...mid,...bend,...bend,...mid,...tip);
    const tone = rand();
    for (const light of [.32,.32,.79,.32,.79,.72,.72,.79,1])
      blades.push(tone,light);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute("bladePigment",new THREE.Float32BufferAttribute(blades,2));
  g.computeVertexNormals();
  return g;
}

export function createGround(scene: THREE.Scene, seed = 7189, fairyPosition=new THREE.Vector3(0,-1000,0), hatch = new THREE.Vector4(0,0,0,0), canvasClearing = new THREE.Vector3()) {
  const { material, cover, sampleSurface, lampUniforms } = groundSurface(seed,fairyPosition,hatch);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(512, 512), material);
  ground.rotation.x = -Math.PI / 2;
  ground.name = "ground";

  const cell = 8, reach = 4, maxTufts = 32;
  const capacity = (2*reach+1)**2 * maxTufts;
  const grass = new THREE.InstancedMesh(grassTuft(), new THREE.MeshBasicMaterial({side:THREE.DoubleSide}), capacity);
  const habitat = new THREE.InstancedBufferAttribute(new Float32Array(capacity*2),2);
  habitat.setUsage(THREE.DynamicDrawUsage);
  grass.geometry.setAttribute("grassSite",habitat);
  const rootField = new THREE.Vector4();
  grass.material.onBeforeCompile = shader => {
    shader.uniforms.daylight=dayNight.uniform;
    shader.uniforms.fairyPosition={value:fairyPosition};
    // The tuft geometry has baked crease shading. Use its blade orientation
    // for two-sided transmission as the light passes across the field.
    shader.fragmentShader=daylightShader+shadowReceiver+'\nvarying vec3 tuftNormal, tuftGlow, tuftPigment;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb*=tuftPigment*(daylight.ambient+daylight.direct*projectedKeyVisibility()*(.20+.60*skyDiffuse(abs(dot(normalize(tuftNormal),daylight.direction))))+tuftGlow);`);
    shader.vertexShader=grassPigmentShader+daylightShader+fairyLightShader+'attribute vec2 bladePigment,grassSite;\nuniform vec3 fairyPosition; varying vec3 tuftNormal, tuftGlow, tuftPigment;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      float tone=clamp(bladePigment.x+.18*(bladePigment.y-.65),0.,1.);
      tuftPigment=grassPigment(grassSite,tone)*bladePigment.y*1.09;
      tuftNormal=normalize(mat3(instanceMatrix)*normal);
      tuftGlow=fairyIrradiance(fairyPosition-(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz,tuftNormal);
      #include <project_vertex>`);
    shader.uniforms.liftOpening={value:hatch};shader.uniforms.canvasClearing={value:canvasClearing};
    // Keep tuft origins, orientation and scale in their seeded instances.
    // A tuft rooted inside the cut rides the same vertical stroke as the soil.
    shader.vertexShader='uniform vec4 liftOpening;\nuniform vec3 canvasClearing;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec2 rootXZ=instanceMatrix[3].xz;
      if(liftOpening.w>0. && distance(rootXZ,liftOpening.xy)<liftOpening.z){
        transformed.y+=liftOpening.w/length(instanceMatrix[1].xyz);
      }else if(canvasClearing.z>0.){
        float stand=smoothstep(canvasClearing.z-.18,canvasClearing.z,distance(rootXZ,canvasClearing.xy));
        transformed.y=transformed.y*stand-.035*(1.-stand);
      }
    `);
  };
  grass.name = "dead grass";
  grass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  grass.frustumCulled = false;
  scene.add(ground, grass);
  let lastX = Infinity, lastZ = Infinity;
  const tuft = new THREE.Object3D();
  function update(x: number, z: number) {
    const cx = Math.floor(x/cell), cz = Math.floor(z/cell);
    if (cx === lastX && cz === lastZ) return;
    lastX = cx; lastZ = cz;
    ground.position.set(cx*cell, groundY, cz*cell);
    cover.update(cx*cell,cz*cell);
    let count = 0;
    for (let b = cz-reach; b <= cz+reach; b++) {
      for (let a = cx-reach; a <= cx+reach; a++) {
        const rand = random(Math.imul(a,73856093) ^ Math.imul(b,19349663) ^ seed ^ 271883);
        rand();
        const patches = 2;
        for (let p = 0; p < patches; p++) {
          const px = (a+rand())*cell, pz = (b+rand())*cell;
          const spread = .45 + rand()*1.15, angle = rand()*Math.PI;
          const tufts = 5 + Math.floor(rand()*12);
          if (rand() > cover.tuftDensity(px,pz)) continue;
          for (let i = 0; i < tufts; i++) {
            const u = (rand()-rand())*spread*1.6, v = (rand()-rand())*spread*.7;
            tuft.position.set(px+u*Math.cos(angle)-v*Math.sin(angle), groundY,
              pz+u*Math.sin(angle)+v*Math.cos(angle));
            tuft.rotation.y = rand()*Math.PI*2;
            tuft.scale.setScalar(.58 + rand()*.8);
            tuft.updateMatrix();
            cover.sample(tuft.position.x,tuft.position.z,rootField);
            habitat.setXY(count,rootField.z,rootField.w);
            grass.setMatrixAt(count++,tuft.matrix);
          }
        }
      }
    }
    grass.count = count;
    grass.instanceMatrix.needsUpdate = true;
    habitat.needsUpdate = true;
  }
  return {update,sampleSurface,lampUniforms};
}
