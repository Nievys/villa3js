import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { compactPrimitive, draco, prune, textureCompress } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const output = process.argv[2] ?? 'public/models/plants';
await mkdir(output, { recursive: true });
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});
const inputs = [
  ['rumput2', 'Ophiopogon_bodinieri', [[540, 1550]]],
  ['rumput1', 'Setaria_viridis_beauv', [[275, 1050]]],
  ['bush1', 'Cistus_albidus', [[540, 2900], [300, 1800], [3600, 6800, 2.15]]],
  ['pohon1', 'Alnus_cremastogyne', [[4500, 13500], [250, 650], [11000, 14200, 2.15]]],
  ['pohon1', 'Alnus_cremastogyne', [[610, 3600], [0, 0], [2300, 3750, 4.7]], '-distance'],
];

// The sources contain thousands of separate leaves, blades, and branches.
// Thin whole components first to preserve their borders and UV islands.
function thinComponents(indices, positions, budget, reserveStructure, leafScale) {
  if (indices.length <= budget && leafScale === 1) return indices;
  const parent = Int32Array.from({ length: positions.length / 3 }, (_, i) => i);
  function root(i) {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = root(indices[i]);
    parent[root(indices[i + 1])] = a;
    parent[root(indices[i + 2])] = a;
  }
  const boundsMin = [Infinity, Infinity, Infinity];
  const boundsMax = [-Infinity, -Infinity, -Infinity];
  const components = new Map();
  for (let i = 0; i < indices.length; i += 3) {
    const id = root(indices[i]);
    let component = components.get(id);
    if (!component) {
      component = { id, triangles: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
      components.set(id, component);
    }
    component.triangles.push(i);
    for (let v = 0; v < 3; v++) {
      for (let axis = 0; axis < 3; axis++) {
        const p = positions[indices[i + v] * 3 + axis];
        component.min[axis] = Math.min(component.min[axis], p);
        component.max[axis] = Math.max(component.max[axis], p);
        boundsMin[axis] = Math.min(boundsMin[axis], p);
        boundsMax[axis] = Math.max(boundsMax[axis], p);
      }
    }
  }
  const cells = new Map();
  const selected = [];
  const expanded = leafScale > 1 ? new Uint8Array(parent.length) : null;
  let total = 0;
  function take(component) {
    const center = component.min.map((v, axis) => (v + component.max[axis]) * .5);
    for (const i of component.triangles) {
      for (let v = 0; v < 3; v++) {
        const index = indices[i + v];
        selected.push(index);
        if (expanded && !expanded[index]) {
          expanded[index] = 1;
          for (let axis = 0; axis < 3; axis++) {
            const offset = index * 3 + axis;
            positions[offset] = center[axis] + (positions[offset] - center[axis]) * leafScale;
          }
        }
      }
    }
    total += component.triangles.length * 3;
  }
  for (const component of components.values()) {
    const span = component.max.map((v, axis) => v - component.min[axis]);
    const extent = Math.hypot(...span);
    const t = (Math.imul(component.id + 1, 2654435761) >>> 0) / 4294967296;
    component.rank = extent * (.75 + .5 * t);
    if (reserveStructure && span.some((size, axis) => size > (boundsMax[axis] - boundsMin[axis]) * .42)) {
      take(component);
      continue;
    }
    const cell = component.min.map((v, axis) => {
      const size = Math.max(1e-5, boundsMax[axis] - boundsMin[axis]);
      return Math.min(6, Math.floor(7 * ((v + component.max[axis]) * .5 - boundsMin[axis]) / size));
    }).join(':');
    if (!cells.has(cell)) cells.set(cell, []);
    cells.get(cell).push(component);
  }
  const bins = [...cells.values()].map(bin => bin.sort((a, b) => b.rank - a.rank));
  for (let row = 0; total < budget && bins.some(bin => row < bin.length); row++) {
    for (const bin of bins) {
      if (bin[row]) take(bin[row]);
      if (total >= budget) break;
    }
  }
  return Uint32Array.from(selected);
}

for (const [input, species, budgets, suffix = ''] of inputs) {
  const filename = `MT_PM_V60_${species}_01${suffix}.glb`;
  const doc = await io.read(`model-source/${input}.glb`);
  const variants = doc.getRoot().listScenes()[0].listChildren();
  if (variants.length !== 6 || variants.some(node => !node.getName().includes(species))) {
    throw new Error(`Unexpected variants in ${input}.glb`);
  }
  for (const node of variants) {
    const mesh = node.getMesh();
    for (const [part, primitive] of mesh.listPrimitives().entries()) {
      const [target, sample, leafScale = 1] = budgets[part];
      if (!target) {
        mesh.removePrimitive(primitive);
        continue;
      }
      const indices = Uint32Array.from(primitive.getIndices().getArray());
      const accessor = primitive.getAttribute('POSITION');
      const position = accessor.getArray().slice();
      if (indices.length <= target * 3) continue;
      const uv = primitive.getAttribute('TEXCOORD_0').getArray();
      const structural = /_(Trunk|Branch)_/.test(primitive.getMaterial().getName());
      const selected = thinComponents(indices, position, sample * 3, structural, leafScale);
      const [simplified] = MeshoptSimplifier.simplifyWithAttributes(
        selected, position, 3, uv, 2, [.9, .9], null, target * 3, .014, ['Sparse'],
      );
      if (leafScale > 1) primitive.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(position));
      primitive.setIndices(doc.createAccessor().setArray(simplified.length >= 9 ? simplified : selected));
      compactPrimitive(primitive);
    }
  }
  await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 88, effort: 4 }),
    draco({ encodeSpeed: 7, decodeSpeed: 8, quantizePosition: 16, quantizeNormal: 12, quantizeTexcoord: 15 }));
  await io.write(join(output, filename), doc);
  console.log(filename, variants.map(n => n.getMesh().listPrimitives().map(p => p.getIndices().getCount() / 3)));
}
