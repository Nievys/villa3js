import { mkdir, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Document, Logger, NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { copyToDocument, dedup, flatten, instance, join, meshopt, prune, simplifyPrimitive, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { Box3, Matrix4, Vector3 } from 'three';
import sharp from 'sharp';

const input = process.argv[2];
if (!input) {
  console.error('Usage: npm run prepare:model -- /path/to/villa-showcase.glb [output-directory]');
  process.exit(1);
}
const out = resolve(process.argv[3] ?? 'public/models');
await mkdir(out, { recursive: true });
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const logger = new Logger(Logger.Verbosity.ERROR);
const document = await io.read(resolve(input));
document.setLogger(logger);
await document.transform(flatten());
const site = document.getRoot().listScenes()[0];
const nodes = document.getRoot().listNodes().filter(node => node.getMesh());
const front = (name) => name.split(' | ', 1)[0];
const foliage = /palmleaf|pinus|canna|grass_pine|material~1[126]|nymphaea|cam00|plant 806|bunga1|bamboo decor|texture 1\.jpeg|darkgreen|3d66_su_/i;
const denseFoliage = /material~1[12]|grass_pine|cam00|canna_indica|texture 1\.jpeg|nymphaea|3d66_su_/i;
const extras = /grass_pine|nymphaea|canna_indica|bunga1/i;
const decor = /water|mirror|ganesha|rope|cordas|quilt|linen|plant|palm|pinus|feather|person|sophie|pool basin tile/i;
const smallObjects = /chair|stool|cushion|pillow|vase|figurine|planter|flower|leelawadee|ganesha|doorknob|tay.n.m.c.a/i;
const fixedMaterials = /stone|grass |glass|concrete|seashell|stucco|pavers|metal|steel|asphalt/i;
const ground = /grass (?:- green|light green|dark green)|grass brick|landscape|site terrain|pavers|stonework|^(?:\[?polished )?concrete|stone_|wood_floor|oak light|stucco/i;
const walkArea = new Box3(new Vector3(-4, -10, -63), new Vector3(35, 14, -4));
const world = new Matrix4();
const bound = new Box3();
const extent = new Vector3();
const a = new Vector3(), b = new Vector3(), c = new Vector3();
const normal = new Vector3(), edge = new Vector3();

const collisionDoc = new Document().setLogger(logger);
const collisionBuffer = collisionDoc.createBuffer();
const collisionPrimitive = collisionDoc.createPrimitive();
const detailDoc = new Document().setLogger(logger);
const detailScene = detailDoc.createScene();
const detailNodes = [];
const colliders = [];
const collisionIndices = [];
let pondCount = 0;

for (const node of nodes) {
  if (/^Sophie(?:\.\d+)?$/.test(node.getName())) {
    node.dispose();
    continue;
  }
  const mesh = node.getMesh();
  const primitives = mesh.listPrimitives();
  const properties = node.getExtras();
  const collisionMode = properties.showcase_collision;
  const pond = node.getName().startsWith('pond-') || properties.pond === true;
  if (pond) {
    pondCount++;
    continue;
  }
  if (primitives.length && primitives.every(p => extras.test(front(p.getMaterial()?.getName() ?? '')))) {
    detailNodes.push(node);
    continue;
  }
  if (collisionMode === 'skip') continue;

  world.fromArray(node.getWorldMatrix());
  for (const primitive of primitives) {
    const name = front(primitive.getMaterial()?.getName() ?? '');
    if (foliage.test(name) || decor.test(name) || smallObjects.test(node.getName())) continue;
    const points = primitive.getAttribute('POSITION');
    const indices = primitive.getIndices();
    if (!points || primitive.getMode() !== 4) continue;
    bound.set(a.fromArray(points.getMin([])), b.fromArray(points.getMax([]))).applyMatrix4(world);
    bound.getSize(extent);
    if (!bound.intersectsBox(walkArea) || (extent.x < .12 && extent.z < .12)) continue;
    const minor = Math.max(extent.x, extent.z) < .62 && extent.y < .92;
    if (minor && !fixedMaterials.test(name) && !properties.walk_surface && collisionMode !== 'walk-only') continue;
    const count = indices?.getCount() ?? points.getCount();
    if (count > 7200 && !ground.test(name)) continue;

    const offset = colliders.length / 3;
    for (let i = 0; i < points.getCount(); i++) {
      a.fromArray(points.getElement(i, [])).applyMatrix4(world);
      colliders.push(a.x, a.y, a.z);
    }
    for (let i = 0; i + 2 < count; i += 3) {
      const ia = indices ? indices.getScalar(i) : i;
      const ib = indices ? indices.getScalar(i + 1) : i + 1;
      const ic = indices ? indices.getScalar(i + 2) : i + 2;
      a.fromArray(colliders, (offset + ia) * 3);
      b.fromArray(colliders, (offset + ib) * 3);
      c.fromArray(colliders, (offset + ic) * 3);
      normal.subVectors(b, a).cross(edge.subVectors(c, a));
      // Skip degenerate triangles and loose stitching smaller than a few mm.
      if (normal.lengthSq() <= 0.00000004) continue;
      collisionIndices.push(offset + ia, offset + ib, offset + ic);
    }
  }
  if (collisionMode === 'walk-only') node.dispose();
}

collisionPrimitive
  .setAttribute('POSITION', collisionDoc.createAccessor().setType('VEC3').setArray(Float32Array.from(colliders)).setBuffer(collisionBuffer))
  .setIndices(collisionDoc.createAccessor().setType('SCALAR').setArray(Uint32Array.from(collisionIndices)).setBuffer(collisionBuffer));
collisionDoc.createScene().addChild(collisionDoc.createNode().setMesh(collisionDoc.createMesh('Villa walk collision').addPrimitive(collisionPrimitive)));
await collisionDoc.transform(weld());
simplifyPrimitive(collisionPrimitive, { simplifier: MeshoptSimplifier, ratio: .46, error: .00019 });
await collisionDoc.transform(prune(), meshopt({encoder: MeshoptEncoder, level:'medium', quantizePosition:16}));
await io.write(resolve(out, 'collision.glb'), collisionDoc);
console.log('Collision triangles:', collisionPrimitive.getIndices().getCount() / 3, 'Pond surfaces:', pondCount);

const leafAtlas = /^(?:AM113_037_Pinus|CAM00439#[12]|CAM00489#[123])(?:$|\.)/i;
for (const material of document.getRoot().listMaterials()) {
  const name = front(material.getName());
  if (leafAtlas.test(name) && material.getBaseColorTexture()) {
    const image = material.getBaseColorTexture().getImage();
    if (image && (await sharp(image).metadata()).hasAlpha) {
      material.setAlphaMode('MASK').setAlphaCutoff(.39).setDoubleSided(true);
    }
  }
}

await document.transform(prune(), weld());
for (const mesh of document.getRoot().listMeshes()) {
  for (const primitive of mesh.listPrimitives()) {
    const indices = primitive.getIndices();
    const count = (indices?.getCount() ?? 0) / 3;
    const material = front(primitive.getMaterial()?.getName() ?? '');
    if (count < 380 || /water pool|basin tile/i.test(material)) continue;
    if (count > 850 && denseFoliage.test(material)) {
      const [triangles] = MeshoptSimplifier.simplifySloppy(
        Uint32Array.from(indices.getArray()), primitive.getAttribute('POSITION').getArray(),
        3, null, Math.floor(count * .17) * 3, .039,
      );
      if (triangles.length >= 9) primitive.setIndices(indices.clone().setArray(triangles));
    } else {
      const organic = foliage.test(material);
      simplifyPrimitive(primitive, {
        simplifier: MeshoptSimplifier, ratio: organic ? .26 : .67,
        error: organic ? .029 : .0010, lockBorder: !organic,
      });
    }
  }
}
await document.transform(prune(), weld(), dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE, PropertyType.MATERIAL] }));
await document.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1100, 1100], quality: 83, effort: 3 }));

// Move the small later-loading garden layer without cloning the whole source.
const existingDetails = detailNodes.filter(n => !n.isDisposed() && n.getMesh());
const copy = copyToDocument(detailDoc, document, existingDetails);
for (const node of existingDetails) {
  detailScene.addChild(copy.get(node));
  site.removeChild(node);
  node.dispose();
}
async function writeStage(stage, file) {
  stage.setLogger(logger);
  await stage.transform(
    prune(),
    instance({ min: 4 }),
    join({ filter: node => !node.getName().startsWith('pond-') && node.getExtras().pond !== true }),
    prune(),
    meshopt({ encoder: MeshoptEncoder, level:'high', quantizePosition:16, quantizeTexcoord:14 }),
  );
  const target = resolve(out, file);
  await io.write(target, stage);
  console.log(target, ((await stat(target)).size / 1e6).toFixed(2) + ' MB');
}
await writeStage(detailDoc, 'garden-details.glb');
await writeStage(document, 'villa.glb');
