import * as T from "three";
import {
  brazierCenters,
  skyReflectionShader,
  bloodLightingShader,
} from "./splats";

const nearestFireShader = `
void nearestFire(vec3 world,out vec3 fire,out float power){
          fire=vec3(0.);power=0.;
          for(int i=0;i<4;i++){
            vec3 d=brazierCenters[i]-world;
            float d2=dot(d,d), force=6.4*(1.-smoothstep(16.,36.,d2))/(.75+d2);
            if(force>power){power=force;fire=normalize(d);}
          }
 }
`;

export function wetCutFace() {
  return new T.ShaderMaterial({
    side: T.DoubleSide,
    vertexColors: true,
    uniforms: { brazierCenters: { value: brazierCenters } },
    vertexShader: `
      varying vec3 world; varying vec3 local; varying float thickness;
      void main(){
        local=position;world=(modelMatrix*vec4(position,1.)).xyz;
        thickness=.36+color.r*2.;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader: `
      varying vec3 world; varying vec3 local; varying float thickness;
      uniform vec3 brazierCenters[4];
      ${skyReflectionShader}
      ${bloodLightingShader}
      ${nearestFireShader}
      void main(){
        vec3 view=normalize(cameraPosition-world);
        vec3 n=normalize(cross(dFdx(world),dFdy(world)));
        n=faceforward(n,-view,n);
        float grain=sin(dot(local,vec3(17.,33.,11.)))*sin(dot(local,vec3(-14.,8.,28.)));
        vec3 tangent=vec3(.7,.3,-.4);
        n=normalize(n+.08*grain*(tangent-n*dot(n,tangent)));
        vec3 fire;float power;nearestFire(world,fire,power);
        gl_FragColor=vec4(wetBlood(n,view,thickness+.08*grain,fire,power),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// One draw call for the feeding pool and all of this wound's impact spots.
export class BloodFilm extends T.InstancedMesh<
  T.PlaneGeometry,
  T.ShaderMaterial
> {
  private pose = new T.Object3D();
  constructor(capacity: number) {
    const material = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        brazierCenters: { value: brazierCenters },
        age: { value: 0 },
      },
      vertexShader: `
        varying vec2 at; varying vec3 world; varying float seed;
        void main(){
          at=uv*2.-1.;
          vec4 p=modelMatrix*instanceMatrix*vec4(position,1.);
          world=p.xyz;
          seed=fract(sin(dot(instanceMatrix[3].xz,vec2(23.7,71.3)))*173.31)*6.28;
          gl_Position=projectionMatrix*viewMatrix*p;
        }`,
      fragmentShader: `
        varying vec2 at; varying vec3 world; varying float seed;
        uniform vec3 brazierCenters[4]; uniform float age;
        ${skyReflectionShader}
        ${bloodLightingShader}
        ${nearestFireShader}
        void main(){
          float a=atan(at.y,at.x), r=length(at);
          float rim=.76+.065*sin(3.*a+seed)+.043*sin(7.*a-seed)+.025*sin(11.*a+seed);
          float inward=rim-r;
          float aa=max(.005,fwidth(inward));
          if(inward < -aa) discard;
          float body=smoothstep(0.,.27,inward);
          float lip=exp(-abs(inward-.05)*17.);
          float ripple=.065*exp(-age*1.8)*sin(r*23.-age*12.);
          vec2 slope=normalize(at+vec2(.0001))*(.43*lip+ripple);
          slope += .045*vec2(sin(world.x*12.+world.z*7.),cos(world.z*10.-world.x*8.));
          vec3 n=normalize(vec3(slope.x,1.,-slope.y));
          vec3 fire;float power;nearestFire(world,fire,power);
          vec3 c=wetBlood(n,normalize(cameraPosition-world),.08+.9*body,fire,power);
          float coverage=smoothstep(-aa,aa,inward)*mix(.48,.97,body)*(1.-smoothstep(11.,12.,age));
          gl_FragColor=vec4(c,coverage);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    super(new T.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), material, capacity);
    this.count = 0;
    this.frustumCulled = false;
    this.renderOrder = 1;
  }
  spot(
    index: number,
    position: T.Vector3,
    width: number,
    length: number,
    yaw: number,
  ) {
    this.pose.position.copy(position);
    this.pose.rotation.y = yaw;
    this.pose.scale.set(width, 1, length);
    this.pose.updateMatrix();
    this.setMatrixAt(index, this.pose.matrix);
    this.count = Math.max(this.count, index + 1);
    this.instanceMatrix.needsUpdate = true;
  }
}
