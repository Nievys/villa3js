import { Box3, DepthTexture, HalfFloatType, PerspectiveCamera, Scene, ShaderMaterial, Vector2, Vector3, WebGLRenderTarget, WebGLRenderer } from 'three';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

export class PresentFrame extends OutputPass {
  constructor() {
    super();
    this.material.depthTest = false;
    this.material.depthWrite = false;
  }

  override render(renderer: WebGLRenderer, write: WebGLRenderTarget, read: WebGLRenderTarget, delta: number, mask: boolean) {
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    try { super.render(renderer, write, read, delta, mask); }
    finally { renderer.autoClear = clear; }
  }
}

const screenVertex = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0., 1.);
  }
`;

const safeColorGlsl = /* glsl */`
  vec3 safeColor(vec3 c) {
    bvec3 bad = bvec3(isnan(c.r) || isinf(c.r), isnan(c.g) || isinf(c.g), isnan(c.b) || isinf(c.b));
    return mix(clamp(c, vec3(0.), vec3(24.)), vec3(0.), bad);
  }
`;

export class SiteBloom extends Pass {
  private readonly layer = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
  private readonly bloom = new UnrealBloomPass(new Vector2(512, 512), .20, .40, .85);
  private readonly copy = new ShaderMaterial({
    uniforms: { source: { value: null } },
    vertexShader: screenVertex,
    fragmentShader: safeColorGlsl + /* glsl */`
      varying vec2 vUv;
      uniform sampler2D source;
      void main() { gl_FragColor = vec4(safeColor(texture2D(source, vUv).rgb), 1.); }
    `,
    depthTest: false, depthWrite: false, toneMapped: false,
  });
  private readonly quad = new FullScreenQuad(this.copy);

  override setSize(width: number, height: number) {
    this.layer.setSize(width, height);
    this.bloom.setSize(Math.max(2, Math.floor(width * .68)), Math.max(2, Math.floor(height * .68)));
  }

  override render(renderer: WebGLRenderer, write: WebGLRenderTarget, read: WebGLRenderTarget, delta: number) {
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    try {
      // The built-in pass composites in place. Isolate it from the texture
      // and depth attachment shared by the villa's surrounding passes.
      this.copy.uniforms.source.value = read.texture;
      renderer.setRenderTarget(this.layer);
      this.quad.render(renderer);
      this.bloom.render(renderer, write, this.layer, delta, false);
      this.copy.uniforms.source.value = this.layer.texture;
      renderer.setRenderTarget(write);
      this.quad.render(renderer);
    } finally { renderer.autoClear = clear; }
  }

  override dispose() {
    this.layer.dispose();
    this.bloom.dispose();
    this.copy.dispose();
    this.quad.dispose();
  }
}

export class SiteOcclusion extends GTAOPass {
  constructor(scene: Scene, camera: PerspectiveCamera, depth: DepthTexture) {
    super(scene, camera, 512, 512, { depthTexture: depth });
    this.blendIntensity = .89;
    this.setSceneClipBox(new Box3(new Vector3(-12, -9.5, -63), new Vector3(42, 17, 12)));
    this.updateGtaoMaterial({ radius: .96, distanceExponent: 1.44, thickness: .235, distanceFallOff: .74, samples: 24 });
    this.updatePdMaterial({ radius: 4, rings: 2, samples: 12, depthPhi: 2.8, normalPhi: 3.5 });
    this.gtaoMaterial.fragmentShader = this.gtaoMaterial.fragmentShader
      .replace(
        'return normalize(cross(dpdx, dpdy));',
        'vec3 rawN = cross(dpdx, dpdy); float rawLen = length(rawN); return rawLen > 1e-6 ? rawN / rawLen : vec3(0., 0., 1.);',
      )
      .replaceAll(
        'if (abs(viewDelta.z) < thickness) {',
        'if (abs(viewDelta.z) < thickness && dot(viewDelta, viewDelta) > 1e-8) {',
      )
      .replace(
        'vec2 sinHorizons = sqrt(1. - cosHorizons * cosHorizons);',
        'cosHorizons = clamp(cosHorizons, vec2(-0.9999), vec2(0.9999)); vec2 sinHorizons = sqrt(max(vec2(0.), 1. - cosHorizons * cosHorizons));',
      )
      .replace(
        'ao = pow(ao, scale);',
        'ao = (isnan(ao) || isinf(ao)) ? 1. : pow(max(1e-4, clamp(ao, 0., 1.)), scale);',
      );
    this.gtaoMaterial.needsUpdate = true;
    this.blendMaterial.fragmentShader = /* glsl */`
      uniform float intensity;
      uniform sampler2D tDiffuse;
      varying vec2 vUv;
      void main() {
        vec3 t = texture2D( tDiffuse, vUv ).rgb;
        bvec3 bad = bvec3(isnan(t.r) || isinf(t.r), isnan(t.g) || isinf(t.g), isnan(t.b) || isinf(t.b));
        vec3 ao = mix(clamp(t, vec3(0.), vec3(1.)), vec3(1.), bad);
        gl_FragColor = vec4(mix(vec3(1.), ao, intensity), 1.);
      }
    `;
    this.blendMaterial.needsUpdate = true;
  }

  override setSize(width: number, height: number) {
    super.setSize(Math.max(1, Math.round(width * .48)), Math.max(1, Math.round(height * .48)));
  }

  override render(renderer: WebGLRenderer, write: WebGLRenderTarget, read: WebGLRenderTarget, delta: number, mask: boolean) {
    if (read.depthTexture && read.depthTexture !== this.depthTexture) {
      this.depthTexture = read.depthTexture;
      this.gtaoMaterial.uniforms.tDepth.value = read.depthTexture;
      this.pdMaterial.uniforms.tDepth.value = read.depthTexture;
    }
    super.render(renderer, write, read, delta, mask);
  }
}

export function colorGrade() {
  return new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: safeColorGlsl + /* glsl */`
      uniform sampler2D tDiffuse;
      varying vec2 vUv;
      void main() {
        vec3 color = safeColor(texture2D(tDiffuse, vUv).rgb);
        float luma = dot(color, vec3(.2126, .7152, .0722));
        float shadow = 1. - smoothstep(.05, .47, luma);
        float highlight = smoothstep(.43, 1.8, luma);
        vec3 shadowTint = vec3(.933, 1.015, 1.105);
        vec3 highlightTint = vec3(1.042, 1.013, .959);
        color = mix(color, color * shadowTint, shadow);
        color = mix(color, color * highlightTint, highlight);
        float vibrance = .185 * (1. - highlight * .58) * smoothstep(.035, .24, luma);
        color += (color - vec3(dot(color, vec3(.2126, .7152, .0722)))) * vibrance;
        color = color * (.99 + smoothstep(.08, .55, luma) * .069);
        vec2 frame = (vUv - .5) * vec2(1., .73);
        float vignette = smoothstep(.25, .69, length(frame));
        gl_FragColor = vec4(max(color, vec3(0.)) * (1. - .16 * vignette), 1.);
      }
    `,
  });
}
