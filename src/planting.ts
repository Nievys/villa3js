import {
  Box3, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Line3,
  Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, Raycaster, Vector3,
} from 'three';
import type { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh';
import { media, places } from './locations';
import { isTerrainMaterial, materialKey } from './materials';
import { hillHeight, sunDirection } from './lighting';

const plantFiles = [
  'Ophiopogon_bodinieri_01', 'Setaria_viridis_beauv_01', 'Cistus_albidus_01',
  'Alnus_cremastogyne_01', 'Alnus_cremastogyne_01-distance',
] as const;
type Part = { geometry: BufferGeometry; material: MeshStandardMaterial; leaves: boolean };
type Variant = { name: string; height: number; parts: Part[] };

export async function loadPlantVariants(loader: GLTFLoader) {
  return Promise.all(plantFiles.map(async name => {
    const { scene } = await loader.loadAsync(media(`models/plants/MT_PM_V60_${name}.glb`));
    scene.updateMatrixWorld(true);
    return scene.children.filter(root => /_0[1-6]$/.test(root.userData.name ?? root.name)).map(root => {
      const bounds = new Box3();
      const origin = root.getWorldPosition(new Vector3()).negate();
      const transform = new Matrix4().makeTranslation(origin.x, origin.y, origin.z);
      const parts: Part[] = [];
      root.traverse(object => {
        if (!(object instanceof Mesh) || Array.isArray(object.material) || !(object.material instanceof MeshStandardMaterial)) return;
        // Relative to the variant's origin, with exporter rotation and 0.01 scale baked.
        const geometry = object.geometry.clone().applyMatrix4(transform.clone().multiply(object.matrixWorld));
        geometry.computeBoundingBox();
        bounds.union(geometry.boundingBox!);
        parts.push({ geometry, material: object.material, leaves: /leaf/i.test(object.material.name) });
      });
      if (!parts.length) throw new Error(`Missing geometry in ${root.name}`);
      for (const part of parts) part.geometry.translate(0, -bounds.min.y, 0);
      return { name: root.userData.name ?? root.name, height: bounds.max.y - bounds.min.y, parts };
    }).sort((a, b) => a.name.localeCompare(b.name));
  })).then(groups => {
    if (groups.some(group => group.length !== 6)) throw new Error('Vegetation is missing its six exported variants.');
    return groups;
  });
}

const legacy = /^(am113037pinus(?:bark)?|dav01grasspine|cam004(?:39|89)|0[25]default1$|material1[126]$|maitrecrnbamboodecor|texture1jpeg|plant806|bunga1$)/;
export function hideLegacyPlanting(site: Object3D) {
  site.traverse(object => {
    if (!(object instanceof Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    if (materials.every(material => legacy.test(materialKey(material.name)))) object.visible = false;
  });
}

function sampledMesh(meshes: Mesh[], material: MeshBasicMaterial) {
  const geometry = new BufferGeometry();
  const vertices: number[] = [], indices: number[] = [];
  const point = new Vector3();
  for (const object of meshes) {
    const source = object.geometry.attributes.position;
    const index = object.geometry.index;
    const offset = vertices.length / 3;
    for (let i = 0; i < source.count; i++) {
      point.fromBufferAttribute(source, i).applyMatrix4(object.matrixWorld);
      vertices.push(point.x, point.y, point.z);
    }
    for (let i = 0; i < (index?.count ?? source.count); i++) indices.push(offset + (index?.getX(i) ?? i));
  }
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  if (indices.length) geometry.boundsTree = new MeshBVH(geometry);
  const sampled = new Mesh(geometry, material);
  sampled.raycast = acceleratedRaycast;
  return sampled;
}

const pathSegments = [
  [16.05, -33.57, 19.32, -33.66, .96], [19.32, -33.66, 21.45, -31.45, .85],
  [-.61, -34.78, -.61, -40.32, .96], [14.95, -17.4, 15.05, -23.1, .86],
  [15.05, -22.91, 9.61, -22.91, .86], [9.61, -22.91, 9.61, -19, .89],
].map(([x, z, xx, zz, width]) => ({
  line: new Line3(new Vector3(x, 0, z), new Vector3(xx, 0, zz)), width,
}));
const villas = [[1.65, 11.16, -29.1, -6.1], [-3.15, 9.18, -51.8, -39.02]];
const views = places.filter(p => p.id !== 'tapak').map(p => new Line3(new Vector3(...p.eye), new Vector3(...p.look)));
const palette = ['#b5b685', '#a5b395', '#ded7ad', '#b2a689', '#c6cd9e'].map(color => new Color(color).lerp(new Color('#ffffff'), .62));

function seededRandom(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function dressLeaf(material: MeshStandardMaterial, clock: { value: number }, sway: number, height: number, windCoverage = 1) {
  material.side = DoubleSide;
  material.alphaTest = .47;
  material.transparent = false;
  material.opacity = 1;
  material.depthWrite = true;
  material.roughness = Math.max(.73, material.roughness);
  material.metalness = 0;
  material.metalnessMap = null;
  material.onBeforeCompile = shader => {
    shader.uniforms.gardenClock = clock;
    shader.uniforms.gardenHeight = { value: height };
    shader.uniforms.gardenSway = { value: sway };
    shader.uniforms.gardenWindCoverage = { value: windCoverage };
    shader.uniforms.gardenSun = { value: sunDirection };
    shader.vertexShader = 'uniform float gardenClock, gardenHeight, gardenSway, gardenWindCoverage;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec3 root = (modelMatrix * instanceMatrix[3]).xyz;
      float phase = root.x * .49 + root.z * .37;
      float flutter = sin(gardenClock * 2.8 + phase + position.x * 1.4) * .29;
      float wave = sin(gardenClock * 1.32 + phase) * .71 + flutter;
      float tip = smoothstep(0., gardenHeight, max(0., position.y));
      float variation = fract(sin(dot(root.xz, vec2(37.13, 49.61))) * 3123.71);
      float exposure = smoothstep(1. - gardenWindCoverage - .1, 1. - gardenWindCoverage, variation);
      transformed.xz += gardenSway * exposure * tip * vec2(wave, sin(phase - gardenClock * .94) * .46);
    `);
    shader.fragmentShader = 'uniform vec3 gardenSun;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>', `
      #include <emissivemap_fragment>
      float back = max(0., -dot(normal, normalize(mat3(viewMatrix) * gardenSun)));
      totalEmissiveRadiance += diffuseColor.rgb * vec3(1.12, 1.03, .79) * (.022 + back * .16);
    `);
  };
  material.customProgramCacheKey = () => 'golden-hour-planting';
}

type Placement = { point: Vector3; height: number; turn: number; pitch: number; roll: number; tone: Color };

function cannaFromSite(site: Object3D): Variant[] {
  const parts: Part[] = [];
  const bounds = new Box3();
  const instance = new Matrix4();
  let origin: Vector3 | undefined;
  site.traverseVisible(object => {
    if (!(object instanceof InstancedMesh) || !object.count || Array.isArray(object.material)
      || !(object.material instanceof MeshStandardMaterial) || !/^mtpmv33cannaindica/.test(materialKey(object.material.name))) return;
    object.getMatrixAt(0, instance);
    const world = new Matrix4().multiplyMatrices(object.matrixWorld, instance);
    origin ??= new Vector3().setFromMatrixPosition(world);
    world.elements[12] -= origin.x;
    world.elements[13] -= origin.y;
    world.elements[14] -= origin.z;
    const geometry = object.geometry.clone().applyMatrix4(world);
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox!);
    parts.push({ geometry, material: object.material, leaves: /leaf|flower/i.test(object.material.name) });
  });
  if (!parts.length) return [];
  for (const part of parts) part.geometry.translate(0, -bounds.min.y, 0);
  return [{ name: 'Canna indica gardens', height: bounds.max.y - bounds.min.y, parts }];
}

export function plantTheSite(site: Object3D, cliff: Mesh | undefined, variants: Variant[][], compact: boolean,
  time: { value: number }, pond: (x: number, y: number, z: number) => boolean) {
  const terrain: Mesh[] = cliff ? [cliff] : [];
  const paving: Mesh[] = [];
  site.traverseVisible(object => {
    if (!(object instanceof Mesh) || object instanceof InstancedMesh || Array.isArray(object.material)) return;
    if (isTerrainMaterial(object.material.name)) terrain.push(object);
    else if (/stonework12|paverswithgrass|polishedconcreteold|woodfloor|metal321k|concrete04|concrete02|asphalt/.test(materialKey(object.material.name))) paving.push(object);
  });
  const rayMaterial = new MeshBasicMaterial({ side: DoubleSide });
  cliff?.updateMatrixWorld(true);
  const surface = sampledMesh(terrain, rayMaterial);
  const hardscape = sampledMesh(paving, rayMaterial);
  const terrainHit = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, 67);
  terrainHit.firstHitOnly = true;
  const pavingHit = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  pavingHit.firstHitOnly = true;
  const mapped = new Vector3();
  const nearest = new Vector3();
  const random = seededRandom(385913);
  const canna = cannaFromSite(site);
  const positions: Placement[][] = [[], [], [], [], [], []];

  function visitGrid(spacing: number, sample: (point: Vector3) => void, minimumSlope: number, buffer: number, avoidVillas: boolean) {
    // Randomize the visit order so tree spacing and limits do not favor one edge of the plot.
    const cells: [number, number, number][] = [];
    for (let z = -65; z < 5.1; z += spacing) {
      for (let x = -12; x < 39.9; x += spacing) {
        cells.push([x + spacing * random(), z + spacing * random(), random()]);
      }
    }
    cells.sort((a, b) => a[2] - b[2]);
    for (const [x, z] of cells) {
      if (avoidVillas && villas.some(([a, b, c, d]) => x > a - buffer && x < b + buffer && z > c - buffer && z < d + buffer)) continue;
      mapped.set(x, 0, z);
      if (pathSegments.some(({ line, width }) => line.closestPointToPoint(mapped, true, nearest).distanceTo(mapped) < width + buffer * .3)) continue;
      terrainHit.ray.origin.set(x, 33, z);
      const ground = terrainHit.intersectObject(surface, false)[0];
      if (!ground?.face || ground.point.y < -9.45 || Math.abs(ground.face.normal.y) < minimumSlope || pond(x, ground.point.y, z)) continue;
      const pavingOrigin = avoidVillas ? 33 : ground.point.y + 1.25;
      pavingHit.ray.origin.set(x, pavingOrigin, z);
      pavingHit.far = pavingOrigin - ground.point.y + .09;
      if (pavingHit.intersectObject(hardscape, false).length) continue;
      sample(ground.point);
    }
  }

  function add(group: number, point: Vector3, height: number, tilt: number) {
    positions[group].push({ point, height, turn: random() * Math.PI * 2,
      pitch: (random() - .5) * tilt, roll: (random() - .5) * tilt, tone: palette[Math.floor(random() * palette.length)] });
  }

  const treeCenters: Vector3[] = [];
  visitGrid(compact ? 4.0 : 3.35, point => {
    if (treeCenters.length >= (compact ? 51 : 70) || treeCenters.some(other => Math.hypot(point.x - other.x, point.z - other.z) < 3.1)) return;
    const height = 4.2 + random() * 2.45;
    const eyeLine = mapped.copy(point);
    eyeLine.y += height * .62;
    if (views.some(line => line.closestPointToPoint(eyeLine, true, nearest).distanceTo(eyeLine) < height * .46)) return;
    if (point.x > 8.8 && point.x < 22.8 && point.z < -27 && point.z > -49 && random() < .42) return;
    add(3, point, height, .06);
    treeCenters.push(point);
  }, .61, 1.3, true);
  visitGrid(compact ? 1.82 : 1.36, point => {
    const cluster = .5 + .5 * Math.sin(point.x * .51 + point.z * .27) * Math.cos(point.z * .58);
    if (random() < .08 + .16 * (1 - cluster)) return;
    if (treeCenters.some(root => root.distanceToSquared(point) < .54)) return;
    add(2, point, .54 + random() * .65 + cluster * .50, .09);
  }, .50, .65, false);
  if (canna.length) visitGrid(compact ? 2.8 : 2.15, point => {
    const grouping = Math.sin(point.x * .48 - point.z * .18) * Math.cos(point.z * .43);
    if (grouping < -.23 || random() < .34 || treeCenters.some(root => root.distanceToSquared(point) < 1.1)) return;
    add(5, point, .64 + random() * .74, .085);
  }, .54, .85, false);
  visitGrid(compact ? .58 : .446, point => {
    const patch = Math.sin(point.x * .78 + Math.cos(point.z * .53)) * Math.sin(point.z * .73);
    const long = random() < .35 + patch * .19;
    if (random() < .12 - patch * .066) return;
    add(long ? 1 : 0, point, long ? .28 + random() * .36 : .20 + random() * .26, long ? .14 : .10);
  }, .47, .13, false);
  surface.geometry.dispose();
  hardscape.geometry.dispose();
  rayMaterial.dispose();

  // A lower-detail band of the same Alnus model connects the site to the hills behind it.
  const spacing = compact ? 9 : 6.5;
  for (let row = -120; row <= 54; row += spacing) {
    for (let col = -100; col <= 69; col += spacing) {
      const x = col + random() * spacing, z = row + random() * spacing;
      const behind = x < -16 || (x < 19 && (z > 14 || z < -76));
      const roadside = x > 44 && z < 17 && z > -82;
      const boundary = Math.hypot((x - 10) * 1.08, (z + 29) * .84);
      if ((!behind && !roadside) || boundary > 118 || random() < .25 + .12 * Math.sin(x * .22 + z * .13)) continue;
      add(4, new Vector3(x, hillHeight(x, z) - .34, z), roadside ? 3.8 + random() * 3.3 : 5.2 + random() * 4.7, .09);
    }
  }

  const group = new Group();
  group.name = 'Villa planting';
  group.userData.population = positions.map(set => set.length);
  const geometries = new Set<BufferGeometry>();
  const materials = new Set<MeshStandardMaterial>();
  const textures = new Set<NonNullable<MeshStandardMaterial['map']>>();
  const dummy = new Object3D();
  for (const [kind, source] of [...variants, canna].entries()) {
    const buckets = source.map(() => [] as Placement[]);
    positions[kind].forEach((placement, index) => buckets[index % source.length].push(placement));
    for (const [i, variant] of source.entries()) {
      const bucket = buckets[i];
      for (const part of variant.parts) {
        const material = part.material.clone();
        if (kind !== 5) {
          for (const value of Object.values(part.material)) if (value?.isTexture) textures.add(value);
          materials.add(part.material);
        }
        materials.add(material);
        geometries.add(part.geometry);
        if (part.leaves) {
          const sway = kind < 2 ? .11 : kind === 2 || kind === 5 ? .024 : .008;
          dressLeaf(material, time, variant.height * sway, variant.height, kind === 2 ? .55 : 1);
          if (kind === 2) material.color.multiply(new Color('#d2dbc0'));
        }
        if (!bucket.length) continue;
        const instances = new InstancedMesh(part.geometry, material, bucket.length);
        instances.name = `${variant.name} ${part.leaves ? 'foliage' : 'wood'}`;
        instances.castShadow = kind === 2 || kind === 3 || kind === 5;
        instances.receiveShadow = true;
        bucket.forEach(({ point, height, turn, pitch, roll, tone }, index) => {
          const scale = height / variant.height;
          dummy.position.copy(point);
          dummy.position.y -= .024;
          dummy.rotation.set(pitch, turn, roll, 'YXZ');
          const width = kind === 2 || kind === 3 || kind === 4 ? 1.20 : 1;
          dummy.scale.set(scale * width, scale, scale * width);
          dummy.updateMatrix();
          instances.setMatrixAt(index, dummy.matrix);
          instances.setColorAt(index, tone);
        });
        instances.computeBoundingSphere();
        if (instances.boundingSphere) instances.boundingSphere.radius += .22;
        group.add(instances);
      }
    }
  }
  return { group, dispose: () => {
    group.removeFromParent();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
  } };
}
