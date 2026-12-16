import {
  Color, DataUtils, DirectionalLight, EquirectangularReflectionMapping, Float32BufferAttribute,
  HemisphereLight, Mesh, MeshStandardMaterial, PlaneGeometry, PointLight, RepeatWrapping,
  Scene, SRGBColorSpace, TextureLoader, TextureSource, Vector3,
} from 'three';
import { media } from './locations';

const elevation = 6.1 * Math.PI / 180;
const azimuth = -.65;
const panoramaSunAzimuth = 35.95 * Math.PI / 180;
export const sunDirection = new Vector3(
  Math.cos(elevation) * Math.cos(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.sin(azimuth),
);

export function lightTheSite(scene: Scene, compact: boolean) {
  let disposeSky: (() => void) | undefined;
  let active = true;
  const ready = import('three/addons/loaders/HDRLoader.js').then(async ({ HDRLoader }) => {
    const sky = await new HDRLoader().loadAsync(media('materials/qwantani-sunset.hdr'));
    if (!active) {
      sky.dispose();
      return;
    }
    sky.mapping = EquirectangularReflectionMapping;
    const environment = sky.clone();
    const data = (sky.image.data as Uint16Array).slice();
    // The directional light handles the solar disc and its shadows. Keep the
    // reflected sky and horizon in the probe while taming the recorded sun.
    for (let i = 0; i < data.length; i += 4) {
      const r = DataUtils.fromHalfFloat(data[i]);
      const g = DataUtils.fromHalfFloat(data[i + 1]);
      const b = DataUtils.fromHalfFloat(data[i + 2]);
      const peak = Math.max(r, g, b);
      if (peak <= 7) continue;
      const scale = 7 / peak;
      data[i] = DataUtils.toHalfFloat(r * scale);
      data[i + 1] = DataUtils.toHalfFloat(g * scale);
      data[i + 2] = DataUtils.toHalfFloat(b * scale);
    }
    environment.source = new TextureSource({ ...sky.image, data });
    environment.needsUpdate = true;
    scene.background = sky;
    scene.backgroundIntensity = .28;
    scene.backgroundRotation.y = panoramaSunAzimuth - azimuth;
    scene.environment = environment;
    scene.environmentRotation.copy(scene.backgroundRotation);
    scene.environmentIntensity = .32;
    disposeSky = () => {
      sky.dispose();
      environment.dispose();
    };
  }).catch(error => {
    console.warn('Sunset panorama unavailable:', error);
  });

  scene.add(new HemisphereLight(0xbdc9dc, 0x858072, .73));
  const fill = new DirectionalLight('#dedfe1', .18);
  fill.position.set(-32, 49, 36);
  scene.add(fill);

  const sun = new DirectionalLight(0xffae69, 3.88);
  sun.target.position.set(14, -1, -29);
  sun.position.copy(sun.target.position).addScaledVector(sunDirection, 103);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(compact ? 2048 : 4096);
  Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 53, bottom: -53, near: 26, far: 180 });
  sun.shadow.normalBias = .023;
  sun.shadow.bias = -.00008;
  sun.shadow.radius = 1.35;
  scene.add(sun, sun.target);

  const vilaOneBounce = new PointLight('#ffdab4', 13, 5.7);
  vilaOneBounce.position.set(5.4, 11.36, -20.76);
  const vilaThreeBounce = new PointLight('#ffe0c4', 14, 5.7);
  vilaThreeBounce.position.set(3.9, 9.67, -46.5);
  scene.add(vilaOneBounce, vilaThreeBounce);

  return {
    ready,
    dispose: () => {
      active = false;
      disposeSky?.();
      sun.shadow.dispose();
    },
  };
}

export function hillHeight(x: number, z: number) {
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
  try {
    const ground = await new TextureLoader().loadAsync(media('materials/hillside.webp'));
    ground.wrapS = ground.wrapT = RepeatWrapping;
    ground.colorSpace = SRGBColorSpace;
    ground.repeat.set(13.6, 11.5);
    ground.rotation = .29;
    ground.anisotropy = compact ? 2 : 6;
    material.color.set('#b7beaa');
    material.map = ground;
  } catch (error) {
    console.warn('Using the base terrain color after the terrain map failed.', error);
  }
  const land = new Mesh(plane, material);
  land.receiveShadow = true;
  land.name = 'Landscape beyond the site';
  return land;
}
