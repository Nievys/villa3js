import {
  Box3, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshPhysicalMaterial,
  Object3D, Raycaster, Vector2, Vector3, type Texture,
} from 'three';
import { isTerrainMaterial, materialKey } from './materials';

function outline(points: Vector2[]) {
  const signed = (a: Vector2, b: Vector2, c: Vector2) =>
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const half = (sorted: Vector2[]) => {
    const side: Vector2[] = [];
    for (const p of sorted) {
      while (side.length >= 2 && signed(side[side.length - 2], side[side.length - 1], p) < .00001) side.pop();
      side.push(p);
    }
    return side.slice(0, -1);
  };
  points.sort((a, b) => a.x - b.x || a.y - b.y);
  return [...half(points), ...half(points.reverse())];
}

export function makeTerrainBlend(site: Object3D, grass?: Texture, stone?: Texture) {
  const patches: Mesh[] = [];
  const roadside: Mesh[] = [];
  const plot = new Box3();
  const positions: Vector2[] = [];
  const vertex = new Vector3();
  site.traverse((object) => {
    if (!(object instanceof Mesh) || Array.isArray(object.material)) return;
    if (materialKey(object.material.name) === 'polishedconcreteold1') roadside.push(object);
    if (!isTerrainMaterial(object.material.name)) return;
    const buffer = object.geometry.attributes.position;
    if (buffer.count < 30) return;
    patches.push(object);
    for (let i = 0; i < buffer.count; i++) {
      vertex.fromBufferAttribute(buffer, i).applyMatrix4(object.matrixWorld);
      if (vertex.z < -63.1 || vertex.z > 4 || vertex.x < -10.3 || vertex.x > 39) continue;
      positions.push(new Vector2(vertex.x, vertex.z));
      plot.expandByPoint(vertex);
    }
  });
  if (positions.length < 3) return;

  const hull = outline(positions);
  const midpoint = plot.getCenter(new Vector3());
  const center = new Vector2(midpoint.x, midpoint.z);
  const normal = new Vector2();
  const extent = plot.getSize(new Vector3());
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, 70);
  const edge = new Vector2(), relative = new Vector2();
  const rim: { point: Vector2; y: number; theta: number }[] = [];
  const slices = 176;

  for (let index = 0; index < slices; index++) {
    const theta = index / slices * Math.PI * 2;
    normal.set(Math.cos(theta) * extent.x, Math.sin(theta) * extent.z).normalize();
    let radius = Infinity;
    for (let i = 0; i < hull.length; i++) {
      const a = hull[i], b = hull[(i + 1) % hull.length];
      edge.subVectors(b, a);
      relative.subVectors(a, center);
      const determinant = normal.cross(edge);
      if (Math.abs(determinant) < .0001) continue;
      const alongEdge = relative.cross(normal) / determinant;
      const alongRay = relative.cross(edge) / determinant;
      if (alongEdge >= 0 && alongEdge <= 1 && alongRay > 0) radius = Math.min(radius, alongRay);
    }
    if (!Number.isFinite(radius)) continue;
    const point = center.clone().addScaledVector(normal, radius);
    let y: number | undefined;
    for (const inset of [.32, .93, 1.7, 2.8]) {
      ray.ray.origin.set(point.x - normal.x * inset, 33, point.y - normal.y * inset);
      const hit = ray.intersectObjects(patches, false)[0];
      if (hit) { y = hit.point.y; break; }
    }
    rim.push({ point, y: y ?? -5.3, theta });
  }
  if (rim.length < 8) return;

  const profile = [
    [-.045, .020], [-.013, .018], [.055, .052], [.17, .19],
    [.32, .40], [.52, .64], [.76, .86], [1, 1],
  ];
  const verts: number[] = [], turf: number[] = [], indices: number[] = [];
  for (const [i, sample] of rim.entries()) {
    const previous = rim[(i + rim.length - 1) % rim.length];
    const next = rim[(i + 1) % rim.length];
    const edgePoint = sample.point.clone().multiplyScalar(.62).addScaledVector(previous.point, .19).addScaledVector(next.point, .19);
    normal.subVectors(edgePoint, center).normalize();
    const top = sample.y * .65 + (previous.y + next.y) * .175;
    const cliff = (Math.sin(sample.theta * 7 + 1.4) + Math.cos(sample.theta * 11)) * .5;
    const width = Math.min(19, Math.max(6, (top + 12.7) * .65 + cliff * 2.2));
    for (const [run, drop] of profile) {
      const distance = run * width + Math.sin(sample.theta * 27 + run * 8) * Math.max(0, run) * .82;
      const x = edgePoint.x + normal.x * distance;
      const z = edgePoint.y + normal.y * distance;
      let height = top + (-13.7 - top) * drop + cliff * Math.sin(drop * Math.PI) * .75;
      if (run < .52 && roadside.length) {
        ray.ray.origin.set(x, 33, z);
        const road = ray.intersectObjects(roadside, false)[0];
        if (road) height = Math.min(height, road.point.y - .3);
      }
      verts.push(x, height, z);
      turf.push(Math.max(0, 1 - drop * 1.35 + cliff * .14));
    }
  }
  const rings = profile.length;
  for (let i = 0; i < rim.length; i++) {
    const n = (i + 1) % rim.length;
    for (let j = 0; j < rings - 1; j++) {
      const a = i * rings + j, b = n * rings + j;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(verts, 3));
  geometry.setAttribute('turf', new Float32BufferAttribute(turf, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new MeshPhysicalMaterial({ side: DoubleSide, color: '#83964b', roughness: .93, specularIntensity: .2 });
  if (grass && stone) {
    material.onBeforeCompile = shader => {
      shader.uniforms.skirtGrass = { value: grass };
      shader.uniforms.skirtStone = { value: stone };
      shader.uniforms.turfTint = { value: new Color('#a4be66') };
      shader.uniforms.screeTint = { value: new Color('#968373') };
      shader.vertexShader = 'attribute float turf; varying float vTurf; varying vec3 terrainPosition;\n'
        + shader.vertexShader.replace('#include <begin_vertex>', `
          #include <begin_vertex>
          vTurf = turf;
          terrainPosition = position;
        `);
      shader.fragmentShader = 'varying float vTurf; varying vec3 terrainPosition; uniform sampler2D skirtGrass, skirtStone; uniform vec3 turfTint, screeTint;\n'
        + shader.fragmentShader.replace('#include <map_fragment>', `
          vec3 rawDirt = cross(dFdx(terrainPosition), dFdy(terrainPosition));
          float dirtLen = length(rawDirt);
          vec3 dirt = dirtLen > 1e-6 ? abs(rawDirt / dirtLen) : vec3(0., 1., 0.);
          vec3 w = pow(dirt, vec3(5.));
          w /= max(dot(w, vec3(1.)), .001);
          vec3 rock = texture2D(skirtStone, terrainPosition.zy / 4.3).rgb * w.x
            + texture2D(skirtStone, terrainPosition.xz / 4.3).rgb * w.y
            + texture2D(skirtStone, terrainPosition.xy / 4.3).rgb * w.z;
          vec3 sod = texture2D(skirtGrass, terrainPosition.xz / 8.4).rgb;
          float stripe = sin(terrainPosition.y * 1.7 + terrainPosition.x * .64) * cos(terrainPosition.z * .51);
          float growth = smoothstep(.28, .89, vTurf + dirt.y * .19 + stripe * .14);
          diffuseColor.rgb = mix(rock * screeTint * 1.4, sod * turfTint * 1.24, growth);
        `);
    };
    material.customProgramCacheKey = () => 'villa-weathered-terrain-blend';
  }
  const blend = new Mesh(geometry, material);
  blend.name = 'Rounded outer hillside';
  blend.receiveShadow = true;
  return blend;
}
