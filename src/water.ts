import {
  BufferAttribute, BufferGeometry, Color, DepthTexture, DoubleSide, Frustum, HalfFloatType, Matrix4, Mesh, Object3D,
  PerspectiveCamera, Quaternion, Scene, ShaderMaterial, UnsignedIntType, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { sunDirection } from './lighting';

const pondShader = {
  name: 'Terrace pond',
  uniforms: {
    color: { value: new Color('#216d70') }, tDiffuse: { value: null },
    textureMatrix: { value: new Matrix4() },
    sun: { value: sunDirection }, time: { value: 0 }, mirror: { value: 0 },
    opaqueColor: { value: null }, opaqueDepth: { value: null }, hasCapture: { value: 0 },
    drawSize: { value: new Vector2(1, 1) }, cameraRange: { value: new Vector2() },
  },
  vertexShader: /* glsl */`
    uniform mat4 textureMatrix;
    varying vec4 projected;
    varying vec3 worldPoint;
    void main() {
      projected = textureMatrix * vec4(position, 1.);
      worldPoint = (modelMatrix * vec4(position, 1.)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }
  `,
  fragmentShader: /* glsl */`
    uniform vec3 color, sun;
    uniform sampler2D tDiffuse, opaqueColor, opaqueDepth;
    uniform float time, mirror, hasCapture;
    uniform vec2 drawSize, cameraRange;
    varying vec4 projected;
    varying vec3 worldPoint;
    float viewDepth(float depth) {
      return cameraRange.x * cameraRange.y / mix(cameraRange.y, cameraRange.x, depth);
    }
    void main(){
      vec2 p = worldPoint.xz;
      vec2 along = vec2(3.3, 1.9), across = vec2(-2.2, 4.1), ripple = vec2(11.7, -6.5);
      float waveA = dot(p, along) - time * 1.56 + .76 * sin(dot(p, across) * .21 + time * .32);
      float waveB = dot(p, across) + time * 1.17 + 1.26 * cos(dot(p, along) * .25 - time * .23);
      float waveC = dot(p, ripple) - time * 2.42 + sin(waveA) * .72 + cos(waveB) * .51;
      float disturbance = .67 + .33 * sin(dot(p, vec2(.75, -.91)));
      vec2 slope = (cos(waveA) * along * .009 + cos(waveB) * across * .007
        + cos(waveC) * ripple * .0027) * disturbance;
      vec3 normal = normalize(vec3(-slope.x, 1., -slope.y));
      vec3 viewRaw = cameraPosition - worldPoint;
      vec3 view = length(viewRaw) > 1e-5 ? normalize(viewRaw) : vec3(0., 1., 0.);
      float ndotv = clamp(dot(view, normal), 0., 1.);
      float fresnel = .11 + .89 * pow(max(1e-4, 1.0 - ndotv), 3.5);
      vec3 halfRaw = view + sun;
      vec3 halfVector = length(halfRaw) > 1e-5 ? normalize(halfRaw) : normal;
      float gloss = clamp(dot(normal, halfVector), 0., 1.);
      float highlight = gloss > 1e-4 ? pow(gloss, 390.) * 1.46 + pow(gloss, 78.) * .22 : 0.;
      float lattice = .5 + .5 * sin(dot(p, vec2(10.9, 6.9)) + sin(waveA) * 2.1 + sin(waveB) * 1.6);
      float web = .5 + .5 * cos(dot(p, vec2(-9.7, 8.13)) + sin(waveB) * 1.58 - time * 1.3);
      float causticBase = max(0., max(lattice, web));
      float caustic = (causticBase > 1e-4 ? pow(causticBase, 18.) : 0.) * (.55 + .45 * sin(waveC) * sin(waveA + waveB));
      vec3 base = color;
      if (hasCapture > .5) {
        vec2 uv = gl_FragCoord.xy / drawSize;
        float waterDepth = viewDepth(gl_FragCoord.z);
        vec2 warped = clamp(uv + slope * min(.062, .018 / max(.18, ndotv)), .002, .998);
        float rawDepth = texture2D(opaqueDepth, warped).x;
        float gap = viewDepth(rawDepth) - waterDepth;
        if (gap < .04 || gap > 9.) {
          warped = uv;
          rawDepth = texture2D(opaqueDepth, uv).x;
          gap = viewDepth(rawDepth) - waterDepth;
        }
        if (gap >= -.025 && gap <= 9. && rawDepth < .99999) {
          vec3 transmission = exp(-vec3(.56, .154, .12) * clamp(gap, .10, 6.));
          vec3 rawBed = texture2D(opaqueColor, warped).rgb;
          bvec3 badBed = bvec3(isnan(rawBed.r) || isinf(rawBed.r), isnan(rawBed.g) || isinf(rawBed.g), isnan(rawBed.b) || isinf(rawBed.b));
          vec3 bed = mix(clamp(rawBed, vec3(0.), vec3(24.)), color, badBed);
          base = mix(color, bed, transmission) + bed * caustic * .29 * smoothstep(.04, .3, gap);
        }
      }
      vec3 sky = mix(vec3(.088, .24, .39), vec3(.30, .47, .59), 1. - ndotv);
      vec3 reflected = sky;
      if (mirror > .01 && projected.w > 0.) {
        vec2 uv = projected.xy / projected.w + slope * .067;
        vec2 edge = smoothstep(vec2(0.), vec2(.028), uv) * (1. - smoothstep(vec2(.972), vec2(1.), uv));
        vec3 rawReflect = texture2D(tDiffuse, clamp(uv, .001, .999)).rgb;
        bvec3 badReflect = bvec3(isnan(rawReflect.r) || isinf(rawReflect.r), isnan(rawReflect.g) || isinf(rawReflect.g), isnan(rawReflect.b) || isinf(rawReflect.b));
        vec3 reflectSample = mix(clamp(rawReflect, vec3(0.), vec3(24.)), sky, badReflect);
        reflected = mix(sky, reflectSample, mirror * edge.x * edge.y);
      }
      vec3 water = mix(base, reflected, clamp(fresnel + .09, 0., .96))
        + vec3(1.12, .99, .73) * highlight;
      gl_FragColor = vec4(water, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

function surfaceContains(x: number, y: number, geometry: BufferGeometry) {
  const padding = .16;
  const bounds = geometry.boundingBox!;
  if (x < bounds.min.x - padding || x > bounds.max.x + padding
    || y < bounds.min.y - padding || y > bounds.max.y + padding) return false;
  const positions = geometry.attributes.position;
  const index = geometry.index;
  const count = index?.count ?? positions.count;
  const point = (i: number) => index?.getX(i) ?? i;
  for (let i = 0; i < count; i += 3) {
    const a = point(i), b = point(i + 1), c = point(i + 2);
    const ax = positions.getX(a), ay = positions.getY(a);
    const bx = positions.getX(b), by = positions.getY(b);
    const cx = positions.getX(c), cy = positions.getY(c);
    if (x < Math.min(ax, bx, cx) - padding || x > Math.max(ax, bx, cx) + padding
      || y < Math.min(ay, by, cy) - padding || y > Math.max(ay, by, cy) + padding) continue;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < .00001) continue;
    const sign = Math.sign(area);
    if (((bx - ax) * (y - ay) - (by - ay) * (x - ax)) * sign < -padding * Math.hypot(bx - ax, by - ay)) continue;
    if (((cx - bx) * (y - by) - (cy - by) * (x - bx)) * sign < -padding * Math.hypot(cx - bx, cy - by)) continue;
    if (((ax - cx) * (y - cy) - (ay - cy) * (x - cx)) * sign < -padding * Math.hypot(ax - cx, ay - cy)) continue;
    return true;
  }
  return false;
}

export function createPonds(site: Object3D, scene: Scene, renderer: WebGLRenderer, compact: boolean) {
  const flat: Mesh<BufferGeometry>[] = [];
  const capture = new WebGLRenderTarget(1, 1, {
    type: HalfFloatType, depthTexture: new DepthTexture(1, 1, UnsignedIntType),
  });
  const frustum = new Frustum();
  const viewProjection = new Matrix4();
  const captureAt = new Vector3();
  const captureOrientation = new Quaternion();
  const captureProjection = new Matrix4();
  let captured = -Infinity;
  const ponds: {
    reflector: Reflector; at: Vector3; material: ShaderMaterial; refreshed: number;
    cameraAt: Vector3; orientation: Quaternion;
    reflect: (renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) => void;
  }[] = [];

  site.traverse((child) => {
    if (child instanceof Mesh && child.name.startsWith('pond-')) flat.push(child);
  });
  for (const original of flat) {
    const from = original.geometry.attributes.position;
    const vertices = new Float32Array(from.count * 3);
    const point = new Vector3();
    const at = original.geometry.boundingBox?.getCenter(new Vector3()) ?? new Vector3();
    at.applyMatrix4(original.matrixWorld);
    const toLocal = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
    for (let index = 0; index < from.count; index++) {
      point.fromBufferAttribute(from, index).applyMatrix4(original.matrixWorld).sub(at).applyQuaternion(toLocal);
      point.toArray(vertices, index * 3);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(vertices, 3));
    if (original.geometry.index) geometry.setIndex(original.geometry.index.clone());
    else geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    const reflector = new Reflector(geometry, {
      shader: pondShader, color: new Color('#246870'), textureWidth: compact ? 320 : 1120,
      textureHeight: compact ? 180 : 630, clipBias: .005, multisample: 0,
    });
    reflector.position.copy(at);
    reflector.position.y += .009;
    reflector.rotation.x = -Math.PI / 2;
    reflector.name = original.name;
    const material = reflector.material as ShaderMaterial;
    material.side = DoubleSide;
    material.uniforms.opaqueColor.value = capture.texture;
    material.uniforms.opaqueDepth.value = capture.depthTexture;
    const reflect = reflector.onBeforeRender;
    const pond = { reflector, at, material, refreshed: -Infinity, cameraAt: new Vector3(), orientation: new Quaternion(),
      reflect: (gpu: WebGLRenderer, world: Scene, view: PerspectiveCamera) => Reflect.apply(reflect, reflector, [gpu, world, view]) };
    // Reflection and refraction are explicit offscreen renders, outside scene traversal.
    reflector.onBeforeRender = () => {};
    original.removeFromParent();
    scene.add(reflector);
    ponds.push(pond);
  }

  const update = (time: number, camera: PerspectiveCamera, width: number, height: number, quality: boolean, now: number) => {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const visible: { pond: typeof ponds[number]; distance: number }[] = [];
    for (const pond of ponds) {
      const uniforms = pond.material.uniforms;
      uniforms.mirror.value = uniforms.hasCapture.value = 0;
      uniforms.time.value = time;
      uniforms.drawSize.value.set(width, height);
      uniforms.cameraRange.value.set(camera.near, camera.far);
      if (!frustum.intersectsObject(pond.reflector) || camera.position.y < pond.at.y + .06) continue;
      const d = camera.position.distanceTo(pond.at) - (pond.reflector.geometry.boundingSphere?.radius ?? 0) * .5;
      if (d <= 125) visible.push({ pond, distance: d });
    }
    if (!visible.length) return;
    visible.sort((a, b) => a.distance - b.distance);
    const mirrors = visible.slice(0, quality ? 2 : 1).filter(({ distance }) => distance < (quality ? 48 : 23));
    const scale = Math.min(quality ? .72 : .52, (quality ? 1100 : 620) / width);
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const updateBed = w !== capture.width || h !== capture.height || !captureProjection.equals(camera.projectionMatrix)
      || captureAt.distanceToSquared(camera.position) > .000016 || captureOrientation.angleTo(camera.quaternion) > .0015
      || now - captured > 190;
    const refresh = mirrors.filter(({ pond }) => {
      const moved = pond.cameraAt.distanceToSquared(camera.position) > .006 || pond.orientation.angleTo(camera.quaternion) > .016;
      return now - pond.refreshed >= (moved ? 65 : 210);
    }).sort((a, b) => a.pond.refreshed - b.pond.refreshed)[0];
    if (updateBed || refresh) {
      const previous = renderer.getRenderTarget();
      const xrEnabled = renderer.xr.enabled;
      const autoClear = renderer.autoClear;
      try {
        renderer.xr.enabled = false;
        renderer.autoClear = true;
        for (const { reflector } of ponds) reflector.visible = false;
        if (updateBed) {
          capture.setSize(w, h);
          renderer.setRenderTarget(capture);
          renderer.render(scene, camera);
          captured = now;
          captureAt.copy(camera.position);
          captureOrientation.copy(camera.quaternion);
          captureProjection.copy(camera.projectionMatrix);
        }

        if (refresh) {
          const { pond } = refresh;
          pond.reflect(renderer, scene, camera);
          pond.refreshed = now;
          pond.cameraAt.copy(camera.position);
          pond.orientation.copy(camera.quaternion);
        }
      } finally {
        renderer.setRenderTarget(previous);
        renderer.xr.enabled = xrEnabled;
        renderer.autoClear = autoClear;
        for (const { reflector } of ponds) reflector.visible = true;
      }
    }
    for (const { pond } of visible) pond.material.uniforms.hasCapture.value = 1;
    for (const { pond } of mirrors) {
      if (pond.refreshed === -Infinity) continue;
      const drift = pond.cameraAt.distanceTo(camera.position) + pond.orientation.angleTo(camera.quaternion) * 3;
      pond.material.uniforms.mirror.value = 1 - Math.min(.26, drift * .35);
    }
  };

  return {
    update,
    dispose: () => {
      capture.dispose();
      for (const { reflector } of ponds) {
        reflector.geometry.dispose();
        reflector.dispose();
        reflector.removeFromParent();
      }
    },
    contains: (x: number, floor: number, z: number) => ponds.some(({ at, reflector }) =>
      floor <= at.y + .19 && floor >= at.y - 4.2 && surfaceContains(x - at.x, at.z - z, reflector.geometry),
    ),
  };
}
