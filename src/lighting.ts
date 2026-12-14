import {
  BackSide, Color, DataUtils, DirectionalLight, EquirectangularReflectionMapping, Float32BufferAttribute, FloatType,
  HalfFloatType, HemisphereLight, Mesh, MeshStandardMaterial, PlaneGeometry, PMREMGenerator, PointLight, RepeatWrapping, Scene,
  ShaderMaterial, SphereGeometry, SRGBColorSpace, TextureLoader, Vector3, WebGLRenderer,
} from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { media } from './locations';

export const sunDirection = new Vector3(.46, .455, -.76).normalize();

export function lightTheSite(scene: Scene, renderer: WebGLRenderer, compact: boolean) {
  const skyMaterial = new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false,
    uniforms: {
      sun: { value: sunDirection },
      zenith: { value: new Color('#2088d6') },
      horizon: { value: new Color('#a2d5ef') },
      ground: { value: new Color('#697e68') },
    },
    vertexShader: /* glsl */`
      varying vec3 skyDirection;
      void main() {
        skyDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 skyDirection;
      uniform vec3 sun, zenith, horizon, ground;
      float hashSky(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float skyNoise(vec2 p) {
        vec2 cell = floor(p), f = fract(p);
        vec2 blend = f * f * (3. - 2. * f);
        return mix(mix(hashSky(cell), hashSky(cell + vec2(1., 0.)), blend.x),
          mix(hashSky(cell + vec2(0., 1.)), hashSky(cell + vec2(1.)), blend.x), blend.y);
      }
      void main() {
        vec3 ray = normalize(skyDirection);
        float elevation = max(0.0, ray.y);
        vec3 color = mix(horizon, zenith, pow(max(elevation, 1e-4), .36));
        color = mix(color, ground, (1. - smoothstep(-.34, -.01, ray.y)));
        float warmth = max(dot(ray, sun), 0.);
        color += vec3(.18, .15, .095) * (warmth > 1e-4 ? pow(warmth, 12.) : 0.);
        vec2 cloudPoint = ray.xz / max(.14, ray.y + .14) * vec2(1.5, 2.8);
        float cloudNoise = skyNoise(cloudPoint) * .60 + skyNoise(cloudPoint * 2.15) * .27
          + skyNoise(cloudPoint * 4.3) * .13;
        float cloud = smoothstep(.54, .76, cloudNoise) * smoothstep(.012, .21, elevation);
        color = mix(color, vec3(.98, .99, 1.) + warmth * vec3(.16, .14, .11), cloud * .76);
        color += vec3(1.75, 1.51, 1.19) * smoothstep(.99960, .99983, warmth);
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new Mesh(new SphereGeometry(290, 32, 18), skyMaterial);
  sky.position.set(15, 0, -25);
  sky.renderOrder = -10;
  const generator = new PMREMGenerator(renderer);
  const probeScene = new Scene();
  probeScene.add(new Mesh(sky.geometry, skyMaterial));
  const fallback = generator.fromScene(probeScene, 0.08, 0.15, 340, { size: 128 });
  scene.environment = fallback.texture;
  scene.environmentIntensity = .55;
  generator.dispose();
  scene.add(sky);
  const bounce = new HemisphereLight('#a9d8ff', '#a6aa77', .89);
  scene.add(bounce);

  const sun = new DirectionalLight('#fff0ce', 3.76);
  sun.target.position.set(15, -1, -27);
  sun.position.copy(sun.target.position).addScaledVector(sunDirection, 82);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(compact ? 2048 : 4096);
  Object.assign(sun.shadow.camera, { left: -37, right: 37, top: 36, bottom: -36, near: 16, far: 146 });
  sun.shadow.normalBias = .018;
  sun.shadow.bias = -.000065;
  sun.shadow.radius = 1.65;
  scene.add(sun, sun.target);
  const vilaOneBounce = new PointLight('#ffdab4', 13, 5.7);
  vilaOneBounce.position.set(5.4, 11.36, -20.76);
  const vilaThreeBounce = new PointLight('#ffe0c4', 14, 5.7);
  vilaThreeBounce.position.set(3.9, 9.67, -46.5);
  scene.add(vilaOneBounce, vilaThreeBounce);

  let active = true;
  const ready = new HDRLoader().setDataType(FloatType).loadAsync(media('materials/partly-cloudy.hdr')).then((texture) => {
    if (!active) { texture.dispose(); return; }
    // Preserve cloud detail and roll off the solar disc before bloom.
    const incoming = texture.image.data as Float32Array;
    const radiance = new Uint16Array(incoming.length);
    const { width, height } = texture.image;
    const { toHalfFloat } = DataUtils;
    for (let pixel = 0; pixel < incoming.length; pixel += 4) {
      const x = pixel / 4 % width;
      const y = Math.floor(pixel / 4 / width);
      // Pull the bright horizon haze down behind the hills to show more of the cloud layer.
      const lift = .094 * Math.exp(-Math.pow((y / height - .49) * 8.5, 2));
      const source = (Math.max(0, y - Math.round(lift * height)) * width + x) * 4;
      const r = incoming[source], g = incoming[source + 1], b = incoming[source + 2];
      const blue = Math.min(1, Math.max(0, (b - r) / Math.max(.065, b) * 2.4));
      const peak = Math.max(r, g, b);
      const scale = peak > 1.06 ? (1.06 + Math.log1p(peak - 1.06) * .15) / peak : 1;
      radiance[pixel] = toHalfFloat(r * scale * (1 - blue * .57));
      radiance[pixel + 1] = toHalfFloat(g * scale * (1 + blue * .24));
      radiance[pixel + 2] = toHalfFloat(b * scale * (1 + blue * .49));
      radiance[pixel + 3] = toHalfFloat(1);
    }
    texture.image.data = radiance;
    texture.type = HalfFloatType;
    texture.needsUpdate = true;
    texture.mapping = EquirectangularReflectionMapping;
    scene.background = texture;
    scene.backgroundIntensity = 1.12;
    scene.backgroundRotation.y = 1.76;
    scene.environment = texture;
    scene.environmentRotation.copy(scene.backgroundRotation);
    scene.environmentIntensity = .58;
    sky.visible = false;
    fallback.dispose();
  }).catch((error: unknown) => {
    console.warn('Using the procedural sky after HDRI load failed.', error);
  });
  return {
    ready,
    dispose: () => {
      active = false;
      if (scene.environment === fallback.texture) fallback.dispose();
      else scene.environment?.dispose();
      sky.geometry.dispose();
      skyMaterial.dispose();
      sun.shadow.dispose();
    },
  };
}

function hillHeight(x: number, z: number) {
  const ridge = Math.sin(x * .067 + z * .022) * Math.cos(z * .042 - x * .007);
  const outside = Math.min(1, Math.max(0, (Math.hypot((x - 12) * 1.25, z + 28) - 36) / 46));
  const farRidge = Math.sin(z * .026 + x * .037) * Math.cos(x * .019 + 1.2);
  return -8.18 + outside * (ridge * 8.0 + farRidge * 4.5 - 2);
}

export async function makeSurroundings(compact: boolean) {
  const plane = new PlaneGeometry(470, 470, 144, 144).rotateX(-Math.PI / 2).translate(13, -8.18, -28);
  const points = plane.attributes.position;
  const color = new Color();
  const colors: number[] = [];
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i);
    const z = points.getZ(i);
    const ridge = Math.sin(x * .067 + z * .022) * Math.cos(z * .042 - x * .007);
    const grain = Math.sin(x * 2.75 + z * 1.23) * Math.sin(z * 5.49 - x * 1.74);
    points.setY(i, hillHeight(x, z));
    const fade = Math.min(.28, Math.max(0, (Math.hypot(x - 13, z + 28) - 44) / 300));
    color.setRGB(.52 + fade * .40, .57 + fade * .35, .49 + fade * .40);
    color.multiplyScalar(1 + ridge * .18 + grain * .05);
    colors.push(color.r, color.g, color.b);
  }
  plane.computeVertexNormals();
  plane.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 1, color: '#637050' });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.hazeCool = { value: new Color('#acd3e5') };
    shader.uniforms.hazeWarm = { value: new Color('#d7d6b5') };
    shader.uniforms.hazeSun = { value: sunDirection };
    shader.vertexShader = 'varying vec3 landscapePoint;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      landscapePoint = (modelMatrix * vec4(position, 1.)).xyz;
    `);
    shader.fragmentShader = 'varying vec3 landscapePoint; uniform vec3 hazeCool, hazeWarm, hazeSun;\n'
      + shader.fragmentShader.replace('#include <fog_fragment>', `
        vec3 viewLine = landscapePoint - cameraPosition;
        float distanceToLand = length(viewLine);
        float fromSite = length((landscapePoint.xz - vec2(14., -29.)) * vec2(1.32, 1.));
        float outside = smoothstep(25., 56., fromSite);
        float thickness = max(0., distanceToLand - 14.) * mix(.005, .032, outside);
        float haze = (1. - exp(-thickness)) * mix(.53, .97, outside);
        float vLen = length(viewLine);
        float bl = vLen > 1e-4 ? max(0., dot(viewLine / vLen, hazeSun)) : 0.;
        float backlight = bl * bl;
        gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(hazeCool, hazeWarm, backlight * .73), haze);
      `);
  };
  material.customProgramCacheKey = () => 'villa-outside-haze';
  try {
    const ground = await new TextureLoader().loadAsync(media('materials/hillside.webp'));
    ground.wrapS = ground.wrapT = RepeatWrapping;
    ground.colorSpace = SRGBColorSpace;
    ground.repeat.set(13.6, 11.5);
    ground.rotation = .29;
    ground.anisotropy = compact ? 2 : 6;
    material.color.set('#d8dfc9');
    material.map = ground;
  } catch (error) {
    console.warn('Using the base terrain color after the terrain map failed.', error);
  }
  const land = new Mesh(plane, material);
  land.receiveShadow = true;
  land.name = 'Landscape beyond the site';
  return land;
}
