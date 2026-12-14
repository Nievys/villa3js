import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Document, Logger, NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshGPUInstancing, EXTTextureWebP } from '@gltf-transform/extensions';
import { copyToDocument, dedup, draco, meshopt, prune, unpartition } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import draco3d from 'draco3dgltf';

const [
  sitePath = 'public/models/villa.glb',
  donorVillaPath = 'model-source/previous-villa.glb',
  donorGardenPath = 'model-source/previous-garden.glb',
  vegOutputPath = 'public/models/vegetation.glb',
] = process.argv.slice(2);

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
});

const logger = new Logger(Logger.Verbosity.ERROR);
const site = (await io.read(resolve(sitePath))).setLogger(logger);
const donors = [
  (await io.read(resolve(donorVillaPath))).setLogger(logger),
  (await io.read(resolve(donorGardenPath))).setLogger(logger),
];

const key = (name) => name.toLowerCase().normalize('NFKD').replace(/^m_/i, '').replace(/[^a-z0-9]/g, '');
const isDamagedVegKey = (k) =>
  /^(?:am113037pinus(?:bark)?|cam00439[12]|cam00489[123]|cam004891\d+|05default1|bunga1|material1[126]|palmleaf|palmbark1?|plant806.*|maitrecrnbamboodecorn9|texture1jpeg|dav01grasspine.*|mtpmv33cannaindica.*|mtpmv39nymphaea.*)$/.test(k);
const isDonorVegKey = (k) =>
  /^(?:am113037pinus(?:bark)?|cam00439[12]|cam00489[123]|05default1|bunga1|material1[126]|palmleaf|palmbark1?|plant806.*|maitrecrnbamboodecorn9|texture1jpeg|dav01grasspine.*|mtpmv33cannaindica.*|mtpmv39nymphaea.*)$/.test(k);

const root = site.getRoot().listNodes().find((node) => node.getName() === '20261203_update pond villa 1 dan 3');
const mainMesh = root?.getMesh();
if (!mainMesh) throw new Error('Main villa node/mesh not found in site GLB.');

let removedPrimitives = 0;
let removedTris = 0;
for (const primitive of mainMesh.listPrimitives().slice()) {
  const matKey = key(primitive.getMaterial()?.getName() ?? '');
  if (!isDamagedVegKey(matKey)) continue;
  const tris = (primitive.getIndices()?.getCount() ?? primitive.getAttribute('POSITION')?.getCount() ?? 0) / 3;
  removedPrimitives++;
  removedTris += tris;
  mainMesh.removePrimitive(primitive);
  primitive.dispose();
}

await site.transform(
  prune(),
  draco({ encodeSpeed: 7, decodeSpeed: 8, quantizePosition: 17, quantizeNormal: 10, quantizeTexcoord: 14 }),
);
const outSite = resolve(sitePath);
await io.write(outSite, site);

const vegDoc = new Document().setLogger(logger);
vegDoc.createExtension(EXTMeshGPUInstancing).setRequired(false);
const vegScene = vegDoc.createScene();

let addedNodes = 0;
let addedInstancedNodes = 0;
let addedRenderedTris = 0;

for (const donor of donors) {
  const vegNodes = [];
  for (const node of donor.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const primitives = mesh.listPrimitives().slice();
    const keep = [];
    const drop = [];
    for (const primitive of primitives) {
      const rawName = primitive.getMaterial()?.getName() ?? '';
      const matKey = key(rawName.split(' | ', 1)[0]);
      if (isDonorVegKey(matKey)) keep.push({ primitive, matKey });
      else drop.push(primitive);
    }
    if (!keep.length) continue;

    // Strip non-vegetation primitives from mixed donor nodes before copying.
    for (const primitive of drop) {
      mesh.removePrimitive(primitive);
      primitive.dispose();
    }

    const batch = node.getExtension('EXT_mesh_gpu_instancing');
    const instances = batch ? batch.getAttribute('TRANSLATION').getCount() : 1;
    if (batch) addedInstancedNodes++;

    for (const { primitive, matKey } of keep) {
      const material = primitive.getMaterial();
      if (material) {
        if (/^(?:am113037pinus|cam00439[12])$/.test(matKey)) {
          material.setAlphaMode('MASK').setAlphaCutoff(0.35).setDoubleSided(true);
        } else if (matKey === 'bunga1') {
          material.setAlphaMode('OPAQUE').setDoubleSided(true);
        }
      }
      const tris = (primitive.getIndices()?.getCount() ?? primitive.getAttribute('POSITION')?.getCount() ?? 0) / 3;
      addedRenderedTris += tris * instances;
    }
    vegNodes.push(node);
  }

  const copied = copyToDocument(vegDoc, donor, vegNodes);
  for (const donorNode of vegNodes) {
    const clonedNode = copied.get(donorNode);
    if (clonedNode) {
      vegScene.addChild(clonedNode);
      addedNodes++;
    }
  }
}

if (vegDoc.getRoot().listTextures().some((t) => t.getMimeType() === 'image/webp')) {
  vegDoc.createExtension(EXTTextureWebP).setRequired(true);
}

await vegDoc.transform(
  unpartition(),
  prune(),
  dedup({ propertyTypes: [PropertyType.TEXTURE, PropertyType.MATERIAL] }),
  meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 16, quantizeTexcoord: 14 }),
);

const outVeg = resolve(vegOutputPath);
await io.write(outVeg, vegDoc);
console.log({
  removedPrimitives,
  removedTris: Math.round(removedTris),
  addedNodes,
  addedInstancedNodes,
  addedRenderedTris: Math.round(addedRenderedTris),
  villaMB: ((await stat(outSite)).size / 1e6).toFixed(2),
  vegMB: ((await stat(outVeg)).size / 1e6).toFixed(2),
});
