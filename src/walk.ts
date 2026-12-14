import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Line3, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { Coordinate } from './locations';

export const eyeHeight = 1.49;
export const crouchEyeHeight = .98;
const radius = .17;
const maxStep = .30;
const down = new Vector3(0, -1, 0);
const limits = new Box3(new Vector3(-3.4, -9, -61.5), new Vector3(34, 12, -5));

function worldGeometry(positions: Float32Array, indices: Uint32Array) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setIndex(new BufferAttribute(indices, 1));
  return geometry;
}

export class WalkSpace {
  readonly feet = new Vector3();
  private readonly bvh: MeshBVH;
  private readonly floors: MeshBVH;
  private readonly groundRay = new Ray();
  private readonly wallVolume = new Box3();
  private readonly capsule = new Line3();
  private readonly onWall = new Vector3();
  private readonly onCapsule = new Vector3();
  private readonly shift = new Vector3();
  private readonly candidate = new Vector3();
  private readonly contact = new Vector3();

  constructor(positions: Float32Array, indices: Uint32Array, private readonly inWater: (x: number, y: number, z: number) => boolean) {
    const floorIndices: number[] = [];
    const a = new Vector3(), b = new Vector3(), c = new Vector3();
    for (let index = 0; index < indices.length; index += 3) {
      const ia = indices[index], ib = indices[index + 1], ic = indices[index + 2];
      a.fromArray(positions, ia * 3);
      b.fromArray(positions, ib * 3).sub(a);
      c.fromArray(positions, ic * 3).sub(a);
      b.cross(c);
      if (Math.abs(b.y) > b.length() * .53) floorIndices.push(ia, ib, ic);
    }
    this.floors = new MeshBVH(worldGeometry(positions, Uint32Array.from(floorIndices)), { targetLeafSize: 16 });
    this.bvh = new MeshBVH(worldGeometry(positions, indices), { targetLeafSize: 16 });
  }

  floor(x: number, from: number, z: number, range: number) {
    this.groundRay.origin.set(x, from, z);
    this.groundRay.direction.copy(down);
    return this.floors.raycastFirst(this.groundRay, DoubleSide, .001, range)?.point.y;
  }

  canSpawn(eye: Coordinate) {
    const [x, y, z] = eye;
    const floor = this.floor(x, y - eyeHeight + maxStep, z, .98);
    return floor !== undefined && !this.inWater(x, floor, z)
      && !this.penetration(this.candidate.set(x, floor, z), eyeHeight);
  }

  enter(eye: Coordinate) {
    const [x, y, z] = eye;
    const floor = this.floor(x, y - eyeHeight + maxStep, z, .98);
    if (floor === undefined || this.inWater(x, floor, z)
      || this.penetration(this.candidate.set(x, floor, z), eyeHeight)) return false;
    this.feet.set(x, floor, z);
    return true;
  }

  clear(from: Vector3, to: Vector3, margin = .22) {
    const length = this.shift.subVectors(to, from).length();
    if (length < .02) return true;
    this.groundRay.set(from, this.shift.multiplyScalar(1 / length));
    return !this.bvh.raycastFirst(this.groundRay, DoubleSide, margin, length - margin);
  }

  canStand() {
    return !this.penetration(this.feet, eyeHeight);
  }

  step(dx: number, dz: number, height = eyeHeight) {
    if (!dx && !dz) return;
    this.contact.set(0, 0, 0);
    if (this.tryStep(dx, dz, height, undefined)) return;
    const existing = this.penetration(this.feet, height);
    const into = dx * this.contact.x + dz * this.contact.z;
    if (into < 0 && this.tryStep(dx - this.contact.x * into, dz - this.contact.z * into, height, existing)) return;
    if (Math.abs(dx) >= Math.abs(dz)) {
      if (!this.tryStep(dx, 0, height, existing)) this.tryStep(0, dz, height, existing);
    } else {
      if (!this.tryStep(0, dz, height, existing)) this.tryStep(dx, 0, height, existing);
    }
  }

  private tryStep(dx: number, dz: number, height: number, existing: number | undefined) {
    if (dx * dx + dz * dz < 1e-10) return false;
    const next = this.candidate.set(this.feet.x + dx, this.feet.y, this.feet.z + dz);
    if (!limits.containsPoint(next)) return false;
    let floor = this.floor(next.x, next.y + maxStep, next.z, .78);
    if (floor === undefined) {
      // Bridge narrow joints between individually modelled treads.
      const reach = .047 / Math.hypot(dx, dz);
      const ahead = this.floor(next.x + dx * reach, next.y + maxStep, next.z + dz * reach, .58);
      if (ahead !== undefined && Math.abs(ahead - next.y) < .26) floor = ahead;
    }
    if (floor === undefined || this.inWater(next.x, floor, next.z)) return false;
    next.y = floor;
    const overlap = this.penetration(next, height, this.contact);
    if (overlap > 0 && overlap >= (existing ?? this.penetration(this.feet, height)) - .0001) return false;
    this.feet.copy(next);
    return true;
  }

  private penetration(feet: Vector3, height: number, contact?: Vector3) {
    this.capsule.start.copy(feet).y += radius + maxStep;
    this.capsule.end.copy(feet).y += height - radius + .07;
    this.wallVolume.makeEmpty().expandByPoint(this.capsule.start).expandByPoint(this.capsule.end).expandByScalar(radius);
    let deepest = 0;
    this.bvh.shapecast({
      intersectsBounds: (box) => box.intersectsBox(this.wallVolume),
      intersectsTriangle: (triangle) => {
        const distance = triangle.closestPointToSegment(this.capsule, this.onWall, this.onCapsule);
        const overlap = radius - .009 - distance;
        if (overlap > deepest && this.onWall.y > feet.y + maxStep + .012) {
          deepest = overlap;
          contact?.set(this.onCapsule.x - this.onWall.x, 0, this.onCapsule.z - this.onWall.z).normalize();
        }
        return false;
      },
    });
    return deepest;
  }
}
