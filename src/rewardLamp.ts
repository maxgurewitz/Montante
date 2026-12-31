import * as T from "three";

const angle = .58, penumbra = .41, range = 5.8, intensity = 34;
const warmGlass = new T.Color(0xffe8c8);

export function rewardLampUniforms() {
  return {
    lampSource: { value: new T.Vector4(0, 0, 0, 0) }, // world position and candela
    lampAxis: { value: new T.Vector3(0, -1, 0) },
    lampColor: { value: warmGlass },
  };
}

// The terrain and Gaussian materials use their own lighting. Match the
// penumbra and inverse-square attenuation of the spotlight on the canvas.
export const rewardLampShader = /* glsl */`
uniform vec4 lampSource;
uniform vec3 lampAxis, lampColor;
vec4 lampAt(vec3 point) {
  vec3 incoming = lampSource.xyz - point;
  float d2 = max(dot(incoming,incoming), .001);
  vec3 L = incoming * inversesqrt(d2);
  float cone = smoothstep(${Math.cos(angle)}, ${Math.cos(angle*(1-penumbra))}, -dot(L,lampAxis));
  float ratio = d2 / ${range*range};
  float fade = max(0., 1.-ratio*ratio);
  return vec4(L, lampSource.w * cone * fade*fade / d2);
}
`;

export class RewardLamp {
  readonly root = new T.Group();
  // Three builds every shader again for another number of lights, even one that
  // uses none. So the light is not part of the lamp: whoever owns the scene adds
  // it once and for all, and it waits there, dark, until the lamp is lit.
  readonly light = new T.SpotLight(warmGlass, 0, range, angle, penumbra, 2);
  private readonly lens = new T.MeshStandardMaterial({
    color: 0xb8a98a, emissive: 0xffe3b1, emissiveIntensity: 0, roughness: .30, metalness: .12,
  });
  private readonly bulb = new T.Object3D();

  constructor(target: T.Vector3, readonly uniforms: ReturnType<typeof rewardLampUniforms>) {
    // Recess the back of the reflector in the fascia, below the soil cap.
    // Local +Z is the optical axis for the reflector, glass and beam.
    this.root.name = "Keeper's canvas lamp";
    this.root.position.set(0, 2.235, 1.096);
    this.root.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),
      target.clone().sub(this.root.position).normalize());
    const iron = new T.MeshStandardMaterial({color:0x353632, metalness:.65, roughness:.55});
    const brass = new T.MeshStandardMaterial({color:0x968466, metalness:.69, roughness:.38});
    const housing = new T.Mesh(new T.CylinderGeometry(.140,.087,.13,24), iron);
    housing.rotation.x=Math.PI/2; housing.position.z=-.073;
    const rim = new T.Mesh(new T.TorusGeometry(.129,.013,6,32),brass);
    const glass = new T.Mesh(new T.SphereGeometry(.12,24,8,0,2*Math.PI,0,Math.PI/2), this.lens);
    glass.scale.y=.16; glass.rotation.x=Math.PI/2;
    this.bulb.position.set(0,0,.022);
    this.root.add(housing,rim,glass,this.bulb);
  }

  setLit(on: boolean) {
    this.light.intensity=on ? intensity : 0;
    this.lens.emissiveIntensity=on ? 3.4 : 0;
    if (on) {
      const {light,light:{position,target},uniforms:{lampAxis:{value:axis},lampSource}} = this;
      this.bulb.getWorldPosition(position);
      this.root.getWorldDirection(axis);
      target.position.copy(position).add(axis);
      for (const part of [light,target]) part.updateMatrixWorld();
      lampSource.value.set(...position.toArray(),intensity);
    } else this.uniforms.lampSource.value.w=0;
  }
}
