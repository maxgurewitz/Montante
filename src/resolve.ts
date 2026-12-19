import { killFlash, killGrade } from "./killFlash";
import * as THREE from "three";
import { HeatHaze, pulseRefraction } from "./heatHaze";
import type { AirWake } from "./airWake";
import type { Atmosphere } from "./atmosphere";

// Resolve the lit splats in linear color. Neighboring samples contribute across
// a brush-width, with depth rejection to preserve the shape of a moving limb.
export class SplatResolve {
  readonly heat = new HeatHaze();
  private readonly size = new THREE.Vector2();
  private readonly target: THREE.WebGLRenderTarget;
  private readonly screen = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly material: THREE.ShaderMaterial;
  private atmosphere?: Atmosphere;

  setAtmosphere(study?: Atmosphere) {
    if(this.atmosphere===study)return;
    this.atmosphere=study;
    if(study){
      Object.assign(this.material.uniforms,study.composite);
      this.material.defines.SUN_SHAFTS=1;
    }else delete this.material.defines.SUN_SHAFTS;
    this.material.needsUpdate=true;
  }

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly fighter: THREE.Object3D) {
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: renderer.extensions.has("EXT_color_buffer_float")
        ? THREE.HalfFloatType
        : THREE.UnsignedByteType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    });
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        ...this.heat.uniforms,
        killPulse: killFlash.uniform,
        killFrame: killFlash.frame,
        colorMap: { value: this.target.texture },
        depthMap: { value: this.target.depthTexture },
        dimensions: { value: this.size },
        clipRange: { value: new THREE.Vector2() },
      },
      vertexShader: `
        varying vec2 uvScreen;
        void main() {
          uvScreen = position.xy * 0.5 + 0.5;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }`,
      fragmentShader: `
        uniform sampler2D colorMap, depthMap;
        #ifdef SUN_SHAFTS
          uniform sampler2D shaftMap;
          uniform vec3 shaftColor;
          uniform bool shaftsOn;
          // Bilateral upsampling keeps bright air behind a silhouette from
          // bleeding over it. Green stores linear eye depth in units of 64m.
          float scattering(vec2 uv,float depth) {
            vec2 size=vec2(textureSize(shaftMap,0));
            vec2 sum=vec2(0.);
            for(int i=0;i<4;i++){
              vec2 offset=(vec2(i%2,i/2)-.5)/size;
              vec2 s=texture2D(shaftMap,uv+offset).rg;
              float delta=abs(s.g*64.-depth);
              sum+=vec2(s.r,1.)/(1.+8.*delta*delta);
            }
            return sum.x/max(.2,sum.y);
          }
        #endif
        uniform vec2 dimensions, clipRange;
        varying vec2 uvScreen;
        float eyeDepth(vec2 uv) {
          float n = clipRange.x, f = clipRange.y;
          return (n*f) / max(.00001, f - texture2D(depthMap, uv).r * (f-n));
        }
        ${pulseRefraction}
        ${killGrade}
        void main() {
          vec2 pixel = 1.0 / dimensions;
          vec2 uv = refractPulses(uvScreen, pixel);
          float centerZ = eyeDepth(uv);
          vec3 center = texture2D(colorMap, uv).rgb;
          float coverage = 1.0, occlusion = 0.0;
          vec3 color = center;
          // Perspective-scaled sampling keeps contact shadows in the folds of
          // the armor and underneath overhangs at either camera distance.
          float radius = clamp(dimensions.y * .065 / max(centerZ,.2), 1.6, 9.);
          float softness = max(centerZ * .011, .025);
          for (int i=0; i<8; i++) {
            float a = float(i)*2.399963;
            vec2 axis = vec2(cos(a), sin(a));
            float u = (float(i)+.5)/8.;
            vec2 closeUV = uv + axis*pixel*(.6+1.35*u);
            float closeZ = eyeDepth(closeUV);
            float weight = exp(-1.6*u) * exp(-abs(closeZ-centerZ)/softness) * .43;
            color += texture2D(colorMap, closeUV).rgb * weight;
            coverage += weight;

            float dz = centerZ - eyeDepth(uv + axis*pixel*radius*(.55+.8*u));
            occlusion += smoothstep(.016,.15,dz) * (1.-smoothstep(.16,.65,dz));
          }
          color /= coverage;
          color *= 1.-occlusion*.060;
          #ifdef SUN_SHAFTS
            if(shaftsOn)color+=shaftColor*scattering(uv,centerZ);
          #endif
          gl_FragColor = vec4(gradeScene(color),1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthTest: false,
      depthWrite: false,
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
    );
    const triangle = new THREE.Mesh(geometry, this.material);
    triangle.frustumCulled = false;
    this.screen.add(triangle);
  }

  prepare(objects: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera) {
    // The offscreen color space participates in Three's program cache key.
    const previous = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.target);
    try { return this.renderer.compileAsync(objects,camera,scene); }
    finally { this.renderer.setRenderTarget(previous); }
  }

  // compileAsync links shaders, but Three uploads attributes and builds vertex
  // arrays only on a draw. Use the 1x1 color target before the first game frame.
  primeMeshes(meshes: readonly THREE.Mesh[], scene: THREE.Scene, camera: THREE.Camera,
    standby: readonly THREE.Mesh[]) {
    const staging = new THREE.Scene();
    staging.fog = scene.fog;
    for (const mesh of meshes) {
      const proxy = new THREE.Mesh(mesh.geometry,mesh.material);
      proxy.frustumCulled = false;
      staging.add(proxy);
    }
    // Use the actual idle effects so instanced attributes and VAOs are resident before impact.
    staging.add(...standby);
    const previous = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.target);
    try { this.renderer.render(staging,camera); }
    finally {
      staging.remove(...standby);
      this.renderer.setRenderTarget(previous);
    }
  }

  render(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    ...wakes: Pick<AirWake, "visible" | "scene" | "material">[]
  ) {
    this.renderer.getDrawingBufferSize(this.size);
    this.target.setSize(this.size.x, this.size.y);
    killFlash.project(this.fighter, camera, this.size);
    this.material.uniforms.clipRange.value.set(camera.near, camera.far);
    this.renderer.setRenderTarget(this.target);
    this.renderer.render(scene, camera);
    this.atmosphere?.render(this.renderer,camera,this.target.depthTexture!,this.size);
    this.heat.project(camera, this.size);
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.screen, this.camera);
    for (const wind of wakes) {
      if (!wind.visible) continue;
      const uniforms = wind.material.uniforms;
      uniforms.sceneColor.value = this.target.texture;
      uniforms.sceneDepth.value = this.target.depthTexture;
      uniforms.dimensions.value.copy(this.size);
      const clear = this.renderer.autoClear;
      this.renderer.autoClear = false;
      this.renderer.render(wind.scene, camera);
      this.renderer.autoClear = clear;
    }
  }
}
