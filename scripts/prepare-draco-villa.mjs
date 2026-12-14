import { mkdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Document, Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTTextureWebP, KHRMeshQuantization } from '@gltf-transform/extensions';
import { compactPrimitive, copyToDocument, draco, meshopt, prune, transformPrimitive } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import { Matrix4, Quaternion, Vector3 } from 'three';

const [source, previous, output = 'public/models', previousGarden] = process.argv.slice(2);
if (!source || !previous) {
  console.error('Usage: node scripts/prepare-draco-villa.mjs <Untitled.glb> <previous villa.glb> [output directory] [previous garden-details.glb]');
  process.exit(1);
}
const folder = resolve(output);
await mkdir(folder, { recursive: true });
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
});
const logger = new Logger(Logger.Verbosity.ERROR);
const site = (await io.read(resolve(source))).setLogger(logger);
const donor = (await io.read(resolve(previous))).setLogger(logger);
const label = '20261203_update pond villa 1 dan 3';
const root = site.getRoot().listNodes().find(node => node.getName() === label);
if (!root?.getMesh()) throw new Error('The supplied main node was not found.');
const model = root.getMesh();
const initial = model.listPrimitives().slice();

// The revised Blender export moved the scene origin and changed the metre
// scale. Register its eight pond planes to the existing tour coordinate space.
const metreScale = 1.13686535041779;
const metres = new Matrix4().makeRotationFromQuaternion(new Quaternion(...root.getRotation()))
  .scale(new Vector3(...root.getScale()).divideScalar(metreScale));
root.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);

const footings = [
  [6.52, -49.41, 1.20, .542], [-1.08, -45.36, 4.91, .501], [1.92, -45.36, 3.84, .270],
  [4.07, -45.36, 3.08, .277], [6.52, -45.36, 2.51, .794], [6.52, -43.33, 3.17, .898],
  [6.52, -41.29, 4.02, 1.355], [4.07, -42.36, 4.05, .726], [1.92, -42.36, 4.91, .847],
  [-.83, -42.36, 5.83, .812],
];
const doors = [
  { span: [-.249, .704, -42.355, -42.30], ys: [7.965, 10.456], hinge: [-.233, -42.327], angle: 91, trim: true },
  { span: [5.34, 6.182, -10.455, -10.242], ys: [9.60, 12.066], hinge: [5.35, -10.351], angle: -91 },
  { span: [5.34, 6.182, -15.855, -15.641], ys: [9.60, 12.066], hinge: [5.35, -15.751], angle: -91 },
  { span: [5.34, 6.182, -23.899, -23.685], ys: [9.60, 12.066], hinge: [6.172, -23.789], angle: -91 },
];
const pondLevels = [-.46816, -1.65215, -2.26216, -2.87933, -2.05834, -2.65334, -3.24834, -3.19464];
const ponds = pondLevels.map(() => []);
const key = name => name.toLowerCase().normalize('NFKD').replace(/^m_/i, '').replace(/[^a-z0-9]/g, '');
const nature = name => /^(material(?:11|12|16)|dav01grasspine|am113037pinus|cam00|palm|canna|bunga|plant|texture1jpeg)|cannaindica|nymphaea|bamboodecor|05default1/.test(name);
const original = new Map();
const donors = [donor];
if (previousGarden) donors.push(await io.read(resolve(previousGarden)));
for (const document of donors) {
  for (const material of document.getRoot().listMaterials()) {
    const name = material.getName();
    const token = key(name.split(' | ')[0]);
    const texture = material.getBaseColorTexture();
    if (texture && (!original.has(token) || !name.includes(' | '))) {
      original.set(token, {
        document,
        texture,
        alphaMode: material.getAlphaMode(),
        alphaCutoff: material.getAlphaCutoff(),
        doubleSided: material.getDoubleSided(),
      });
    }
  }
}
const copies = new Map();
let restored = 0;
for (const material of site.getRoot().listMaterials()) {
  const matKey = key(material.getName()).replace(/^(cam004891)\d+$/, '$1');
  const match = original.get(matKey);
  if (!match) continue;
  const { document, texture, alphaMode, alphaCutoff, doubleSided } = match;
  if (!copies.has(texture)) copies.set(texture, copyToDocument(site, document, [texture]).get(texture));
  const image = copies.get(texture);
  if (image.getMimeType() === 'image/webp') site.createExtension(EXTTextureWebP).setRequired(true);
  material.setBaseColorTexture(image);
  if (alphaMode === 'MASK') {
    material.setAlphaMode('MASK').setAlphaCutoff(alphaCutoff).setDoubleSided(doubleSided);
  }
  restored++;
}

let before = 0;
let after = 0;
let transformedDoors = 0;
let extendedFeet = 0;
let waterPrimitive;
for (const primitive of initial) {
  transformPrimitive(primitive, metres.toArray());
  const material = primitive.getMaterial();
  const name = key(material.getName());
  const src = primitive.getIndices().getArray();
  const vertices = primitive.getAttribute('POSITION').getArray();
  const normals = primitive.getAttribute('NORMAL')?.getArray();
  before += src.length / 3;
  const keep = new Uint32Array(src.length);
  let cursor = 0;
  const moved = new Map();
  if (name.includes('waterpoollight')) waterPrimitive = primitive;

  for (let i = 0; i < src.length; i += 3) {
    const a = src[i] * 3, b = src[i + 1] * 3, c = src[i + 2] * 3;
    const z = (vertices[a + 2] + vertices[b + 2] + vertices[c + 2]) / 3;
    const x = (vertices[a] + vertices[b] + vertices[c]) / 3;
    if (z < -65.5) continue;
    if (primitive === waterPrimitive) {
      const y = (vertices[a + 1] + vertices[b + 1] + vertices[c + 1]) / 3;
      const layer = pondLevels.findIndex(level => Math.abs(y - level) < .022
        && Math.abs(vertices[a + 1] - vertices[c + 1]) < .018 && Math.abs(vertices[b + 1] - vertices[a + 1]) < .018);
      if (layer >= 0 && x < 26.23) {
        ponds[layer].push(src[i], src[i + 1], src[i + 2]);
        continue;
      }
    }
    if (/^(cherry|mat3d6683795151|colora011|inox|metal)/.test(name)) {
      for (const door of doors) {
        if (door.trim && !/cherry|inox/.test(name)) continue;
        const [lo, hi, back, front] = door.span;
        if ([a, b, c].every(k => vertices[k] >= lo && vertices[k] <= hi
            && vertices[k + 2] >= back && vertices[k + 2] <= front
            && vertices[k + 1] >= door.ys[0] && vertices[k + 1] <= door.ys[1])) {
          for (const k of [a, b, c]) moved.set(k, door);
          break;
        }
      }
    }
    keep[cursor++] = src[i];
    keep[cursor++] = src[i + 1];
    keep[cursor++] = src[i + 2];
  }

  for (const [k, door] of moved) {
    const angle = door.angle * Math.PI / 180;
    const cs = Math.cos(angle), sn = Math.sin(angle);
    const [x, z] = door.hinge;
    const dx = vertices[k] - x, dz = vertices[k + 2] - z;
    vertices[k] = x + cs * dx + sn * dz;
    vertices[k + 2] = z + cs * dz - sn * dx;
    if (normals) {
      const nx = normals[k], nz = normals[k + 2];
      normals[k] = cs * nx + sn * nz;
      normals[k + 2] = cs * nz - sn * nx;
    }
  }
  transformedDoors += moved.size;
  if (name === 'batukamarmandilantai') {
    for (let k = 0; k < vertices.length; k += 3) {
      for (const [x, z, y, lower] of footings) {
        if (Math.abs(vertices[k] - x) < .342 && Math.abs(vertices[k + 2] - z) < .342 && Math.abs(vertices[k + 1] - y) < .021) {
          vertices[k + 1] -= lower;
          extendedFeet++;
          break;
        }
      }
    }
  }

  if (primitive === waterPrimitive) {
    for (let i = 0; i < pondLevels.length; i++) {
      if (!ponds[i].length) throw new Error('Missing pool layer at ' + pondLevels[i]);
      const plane = primitive.clone().setIndices(site.createAccessor().setArray(Uint32Array.from(ponds[i])));
      compactPrimitive(plane);
      const pond = site.createNode('pond-level-' + i).setMesh(site.createMesh().addPrimitive(plane));
      root.addChild(pond);
    }
  }

  if (!cursor || primitive === waterPrimitive) {
    model.removePrimitive(primitive);
    primitive.dispose();
    continue;
  }
  let indices = keep.subarray(0, cursor);
  const dense = nature(name) && !/^(?:am113037pinus(?:bark)?|cam00439)/.test(name);
  if (dense && cursor > 5700) {
    const ratio = cursor > 600000 ? .105 : cursor > 130000 ? .17 : .29;
    const [simplified] = MeshoptSimplifier.simplifySloppy(indices, vertices, 3, null, Math.floor(cursor * ratio / 3) * 3, .016);
    if (simplified.length >= 9) indices = simplified;
  }
  primitive.setIndices(site.createAccessor().setArray(indices));
  after += indices.length / 3;
  compactPrimitive(primitive);
}

const overlay = new Document().setLogger(logger);
overlay.createExtension(KHRMeshQuantization).setRequired(true);
overlay.createExtension(EXTTextureWebP).setRequired(true);
const touched = donor.getRoot().listNodes().filter(node => /^(pool floor|garden stair earth infill|vila 3 garden entry stair)/i.test(node.getName()));
if (touched.length !== 3) throw new Error('The previous basin and two navigation repairs were not found.');
const inherited = copyToDocument(overlay, donor, touched);
const additions = overlay.createScene();
for (const node of touched) additions.addChild(inherited.get(node));
await overlay.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16 }));
await io.write(resolve(folder, 'site-repairs.glb'), overlay);

await site.transform(prune(), draco({ encodeSpeed: 7, decodeSpeed: 8, quantizePosition: 17, quantizeNormal: 10, quantizeTexcoord: 14 }));
const asset = resolve(folder, 'villa.glb');
await io.write(asset, site);
console.log({ before, after, restoredMaterials: restored, pondTriangles: ponds.map(p => p.length / 3),
  transformedDoorVertices: transformedDoors, extendedFeet, modelMB: ((await stat(asset)).size / 1e6).toFixed(2) });
