import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, InstancedMesh, Mesh, MeshStandardMaterial,
  Line3, Object3D, Triangle, Vector3,
} from 'three';
import { isTerrainMaterial } from './materials';

const routeClearance = [
  [new Line3(new Vector3(16.05, 0, -33.57), new Vector3(19.32, 0, -33.66)), .89],
  [new Line3(new Vector3(19.32, 0, -33.66), new Vector3(21.45, 0, -31.45)), .79],
  [new Line3(new Vector3(-.61, 0, -34.78), new Vector3(-.61, 0, -37.46)), .67],
] as const;

export function makeMeadow(site: Object3D, compact: boolean, time: { value: number }) {
  const terrain: { face: Triangle; total: number }[] = [];
  const direction = new Vector3();
  const center = new Vector3();
  let area = 0;
  site.traverse((object) => {
    if (!(object instanceof Mesh) || object instanceof InstancedMesh || Array.isArray(object.material)
      || !isTerrainMaterial(object.material.name)) return;
    const { index, attributes: { position } } = object.geometry;
    const vertex = (i: number) => new Vector3().fromBufferAttribute(position, index?.getX(i) ?? i).applyMatrix4(object.matrixWorld);
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      const face = new Triangle(vertex(i), vertex(i + 1), vertex(i + 2));
      if (face.getNormal(direction).y < .45) continue;
      face.getMidpoint(center);
      if (center.x < -2 || center.x > 27 || center.z < -59 || center.z > -4) continue;
      const focus = center.x > 9 && center.z < -20 && center.z > -49 ? 2.4 : 1;
      area += face.getArea() * focus;
      terrain.push({ face, total: area });
    }
  });
  if (!terrain.length || area < 1) return;

  const geometry = new BufferGeometry();
  const positions: number[] = [];
  const colors: number[] = [];
  const color = new Color();
  for (let blade = 0; blade < 5; blade++) {
    const a = blade * 2.39996;
    const bend = new Vector3(Math.cos(a), 0, Math.sin(a));
    const edge = new Vector3(-bend.z, 0, bend.x);
    const width = .012 + (blade % 3) * .004;
    const height = .085 + (blade % 4) * .021;
    const base = bend.clone().multiplyScalar(.013 + (blade % 2) * .019);
    const lowerA = base.clone().addScaledVector(edge, -width);
    const lowerB = base.clone().addScaledVector(edge, width);
    const middle = base.clone().addScaledVector(bend, height * .31).setY(height * .58);
    const midA = middle.clone().addScaledVector(edge, -width * .57);
    const midB = middle.clone().addScaledVector(edge, width * .46);
    const tip = base.clone().addScaledVector(bend, height * .71).setY(height);
    for (const point of [lowerA, lowerB, midA, lowerB, midB, midA, midA, midB, tip]) {
      positions.push(point.x, point.y, point.z);
      color.set('#729542').lerp(new Color('#d5d883'), point.y / height).multiplyScalar(.63 + point.y * 1.9);
      colors.push(color.r, color.g, color.b);
    }
  }
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const material = new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: .95,
    emissive: '#26370d', emissiveIntensity: .18 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.grassTime = time;
    shader.vertexShader = 'uniform float grassTime;\n' + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */`
      #include <begin_vertex>
      vec3 grassOrigin = (modelMatrix * instanceMatrix[3]).xyz;
      float gust = sin(grassOrigin.x * .57 + grassOrigin.z * .39 - grassTime * 1.75);
      float flutter = sin(grassTime * 3.15 + grassOrigin.z * 1.21 + grassOrigin.x * .89);
      float tip = transformed.y * smoothstep(0., .14, transformed.y);
      transformed.x += tip * (.39 + gust * .34 + flutter * .09);
      transformed.z += tip * (.12 + gust * .22 - flutter * .11);
    `);
  };
  material.customProgramCacheKey = () => 'meadow-breeze';

  const count = compact ? 3300 : 10600;
  const mesh = new InstancedMesh(geometry, material, count);
  const transform = new Object3D();
  mesh.name = 'Moving grass and tall meadow clumps';
  mesh.receiveShadow = true;
  let seed = 707151;
  const matureGrass = new Color('#a4b760');
  const sample = new Vector3();
  const paved = new Vector3();
  let placed = 0;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const index = random() * area;
    let low = 0, high = terrain.length - 1;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (terrain[mid].total < index) low = mid + 1;
      else high = mid;
    }
    const { a, b, c } = terrain[low].face;
    const u = Math.sqrt(random());
    const v = random();
    transform.position.copy(a).multiplyScalar(1 - u).addScaledVector(b, u * (1 - v)).addScaledVector(c, u * v);
    sample.set(transform.position.x, 0, transform.position.z);
    if (routeClearance.some(([line, width]) => line.closestPointToPoint(sample, true, paved).distanceToSquared(sample) < width * width)) continue;
    transform.position.y -= .012;
    transform.rotation.y = random() * Math.PI * 2;
    const { x, z } = transform.position;
    const cluster = Math.sin(x * 1.62 + Math.cos(z * .53)) * Math.sin(z * 1.37 + Math.cos(x * .46));
    const tall = cluster > .58 && random() > .17;
    const height = tall ? 2.0 + random() * 2.1 : .44 + random() * .86;
    const width = tall ? .85 + random() * .97 : height * 1.42;
    transform.scale.set(width, height, width);
    transform.updateMatrix();
    mesh.setMatrixAt(placed, transform.matrix);
    color.setRGB(.68 + random() * .29, .77 + random() * .23, .54 + random() * .27);
    if (tall) color.lerp(matureGrass, .27);
    mesh.setColorAt(placed, color);
    placed++;
  }
  mesh.count = placed;
  mesh.computeBoundingSphere();
  return mesh;
}
