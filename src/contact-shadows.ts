import { Vector2, type PerspectiveCamera, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const shader = {
  uniforms: {
    tDiffuse: { value: null }, depthTexture: { value: null },
    resolution: { value: new Vector2() }, near: { value: .1 }, far: { value: 350 }, amount: { value: .21 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }
  `,
  fragmentShader: /* glsl */`
    varying vec2 vUv;
    uniform sampler2D tDiffuse, depthTexture;
    uniform vec2 resolution;
    uniform float near, far, amount;
    float linearDepth(vec2 uv) {
      float d = texture2D(depthTexture, uv).x;
      return (near * far) / max(far - d * (far - near), .0001);
    }
    float occlusion(vec2 offset, float here, vec2 slope, float contact) {
      float neighbor = linearDepth(clamp(vUv + offset / resolution, .001, .999));
      float discontinuity = here + dot(offset, slope) - neighbor;
      return smoothstep(.009, .05, discontinuity) * (1. - smoothstep(contact * .32, contact, discontinuity));
    }
    void main() {
      vec3 result = texture2D(tDiffuse, vUv).rgb;
      float d = linearDepth(vUv);
      vec2 slope = vec2(dFdx(d), dFdy(d));
      float strength = 1. - smoothstep(18., 53., d);
      float span = clamp(27. / max(d, 1.), 2., 9.);
      if (strength > .001 && length(slope) < .27) {
        float contact = .30 + d * .009;
        float shade = occlusion(vec2( .95, .21) * span, d, slope, contact)
          + occlusion(vec2(-.95,-.21) * span, d, slope, contact)
          + occlusion(vec2( .16, .93) * span, d, slope, contact)
          + occlusion(vec2(-.16,-.93) * span, d, slope, contact)
          + occlusion(vec2( .66,-.63) * span, d, slope, contact)
          + occlusion(vec2(-.66, .63) * span, d, slope, contact);
        result *= 1. - min(.32, shade * amount / 3.) * strength;
      }
      gl_FragColor = vec4(result, 1.);
    }
  `,
};

export class ContactShadows extends ShaderPass {
  constructor(camera: PerspectiveCamera) {
    super(shader);
    this.uniforms.near.value = camera.near;
    this.uniforms.far.value = camera.far;
  }

  override render(renderer: WebGLRenderer, write: WebGLRenderTarget, read: WebGLRenderTarget, time: number, mask: boolean) {
    this.uniforms.depthTexture.value = read.depthTexture;
    this.uniforms.resolution.value.set(read.width, read.height);
    super.render(renderer, write, read, time, mask);
  }
}
