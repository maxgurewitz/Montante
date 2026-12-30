import * as T from "three";
import { snowTop } from "./season";
import { groundY } from "./world";

// The shade of something huge that is about to land. It hunts for its place at
// first, large and faint. Once the place is settled it draws together and goes
// dark, which is the moment to be somewhere else.
export class FallingShadow {
  readonly mesh: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>;
  private strength = 0;
  constructor() {
    const material = new T.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, uniforms: { near: { value: 0 }, dark: { value: 0 }, locked: { value: 0 } },
      vertexShader: `varying vec2 ground;
        void main(){ground=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 ground;uniform float near,dark,locked;
        void main(){
          float r=length(ground);vec2 d=ground/max(r,.001);
          float ragged=1.+.03*sin(dot(d,vec2(9.7,13.6)))+.02*sin(dot(d,vec2(-21.4,11.8)));
          float edge=mix(.62,.20,near);
          float a=1.-smoothstep(1.-edge,1.,r/ragged*mix(.90,1.,near));
          float rim=locked*exp(-pow((r/ragged-.93)/.035,2.));
          float alpha=a*mix(.34,.80,near)*dark+.42*rim*dark;
          if(alpha<.008)discard;
          gl_FragColor=vec4(mix(vec3(.012,.011,.016),vec3(.32,.10,.045),rim*.8),alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new T.Mesh(new T.PlaneGeometry(2.12, 2.12), material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.name = "Falling shadow";
    this.mesh.visible = false;
  }
  show(shade: { readonly at: T.Vector3; readonly radius: number; readonly near: number; readonly locked: boolean } | undefined, dt: number) {
    const { mesh } = this, { near, dark, locked } = mesh.material.uniforms;
    if (!shade) { this.hide(); return; }
    this.strength = Math.min(1, this.strength + dt * 7);
    if (mesh.visible) mesh.position.x = T.MathUtils.damp(mesh.position.x, shade.at.x, 30, dt);
    else mesh.position.x = shade.at.x;
    if (mesh.visible) mesh.position.z = T.MathUtils.damp(mesh.position.z, shade.at.z, 30, dt);
    else mesh.position.z = shade.at.z;
    mesh.position.y = groundY + .06 + snowTop(shade.at.x, shade.at.z);
    mesh.scale.setScalar(shade.radius);
    near.value = shade.near;
    dark.value = this.strength;
    locked.value = Number(shade.locked);
    mesh.visible = true;
  }
  hide() { this.mesh.visible = false; this.strength = 0; }
}
