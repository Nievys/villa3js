"""Repairs for the surveyed terrain and walk-through openings on this specific SKP."""
import math
from collections import deque

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree


def finish_access(terrain, collection):
    mesh = terrain.data
    grass = {i for i, mat in enumerate(mesh.materials) if mat and mat.name.lower().startswith("grass - green")}
    bm = bmesh.new()
    bm.from_mesh(mesh)
    transform = terrain.matrix_world.copy()
    bm.transform(transform)
    bmesh.ops.remove_doubles(bm, verts=list(bm.verts), dist=.002)
    bm.normal_update()
    candidates = []
    for edge in bm.edges:
        if not edge.is_manifold or edge.calc_length() < .055:
            continue
        x, y, z = (edge.verts[0].co + edge.verts[1].co) / 2
        if not (8 < x < 26 and 15 < y < 59 and -6.8 < z < 5.0):
            continue
        upper, side = sorted(edge.link_faces, key=lambda f: abs(f.normal.z), reverse=True)
        if upper.material_index in grass and abs(upper.normal.z) > .50 and abs(side.normal.z) < .32:
            if edge.calc_face_angle(0) > .70:
                candidates.append(edge)

    before = len(bm.faces)
    fillets = bmesh.ops.bevel(bm, geom=candidates, offset=.115, segments=3, affect="EDGES",
        clamp_overlap=True, profile=.5, loop_slide=True) if candidates else {"faces": []}
    for face in fillets["faces"]:
        face.smooth = True

    remaining = {edge for edge in bm.edges if edge.is_boundary}
    filled = []
    while remaining:
        first = remaining.pop()
        chain = [first]
        vertices = set(first.verts)
        visit = deque(first.verts)
        while visit:
            vert = visit.popleft()
            for edge in vert.link_edges:
                if edge not in remaining:
                    continue
                remaining.remove(edge)
                chain.append(edge)
                other = edge.other_vert(vert)
                if other not in vertices:
                    vertices.add(other)
                    visit.append(other)
        if not 3 <= len(chain) <= 26 or len(chain) != len(vertices):
            continue
        points = [v.co.copy() for v in vertices]
        span = [max(p[i] for p in points) - min(p[i] for p in points) for i in range(3)]
        # Leave pond beds and wide retaining-wall cuts alone.
        if not (max(span[0], span[1]) < 1.25 and span[2] < .48 and span[0] * span[1] > .002):
            continue
        if not any(f.material_index in grass for edge in chain for f in edge.link_faces):
            continue
        result = bmesh.ops.holes_fill(bm, edges=chain, sides=26)["faces"]
        for face in result:
            face.material_index = next(iter(grass))
        filled.extend(result)
    if filled:
        bmesh.ops.triangulate(bm, faces=filled)

    bm.normal_update()
    bm.transform(transform.inverted())
    bm.to_mesh(mesh)
    mesh.update()
    bm.free()

    # Rebuild the missing sloping earth under the garden stair's lower flight.
    # Heights are taken from the two banks of the source cut, with overlap buried.
    tree_points = [terrain.matrix_world @ v.co for v in mesh.vertices]
    tree = BVHTree.FromPolygons(tree_points, [tuple(p.vertices) for p in mesh.polygons])
    points, has_surface = [], []
    cols, rows = 21, 18
    for j in range(rows):
        y = 31.83 + j * .112
        for i in range(cols):
            x = 19.72 + i * .116
            height = -.636 - .592 * (x - 20.) - .031 * (y - 33.25)
            hit, *_ = tree.ray_cast(Vector((x, y, height + .36)), Vector((0, 0, -1)), .65)
            has_surface.append(hit is not None)
            points.append((x, y, hit.z - .035 if hit is not None else height))
    faces = []
    for j in range(rows - 1):
        for i in range(cols - 1):
            a = j * cols + i
            corners = [a, a + 1, a + cols + 1, a + cols]
            if not all(has_surface[k] for k in corners):
                faces.append(corners)
    restored = create_model("Garden stair earth infill", points, faces, mesh.materials[next(iter(grass))], collection)
    restored["walk_surface"] = True
    print(f"Terrace edges: {len(candidates)} fillets, {len(mesh.polygons) - before} net faces, {len(faces)} infill panels")

    stairs = bpy.data.materials.get("Concrete - 04")
    if stairs is None:
        stairs = mesh.materials[3]
    # Match the existing concrete landing at Villa 3. The slope rises toward
    # the garden, so the new stairs bridge the reverse grade over the cut.
    left, right = -1.20, -.02
    start, end = 35.06, 37.40
    base, upper = 7.14, 7.931
    segments = 6
    profile = [(start, 6.45), (end, 6.45), (end, upper)]
    for i in range(segments - 1, -1, -1):
        start_of_tread = start + i * (end - start) / segments
        profile.append((start_of_tread, base + (upper - base) * (i + 1) / segments))
        if i:
            profile.append((start_of_tread, base + (upper - base) * i / segments))
    points = [(x, y, z) for x in (left, right) for y, z in profile]
    length = len(profile)
    faces = [tuple(reversed(range(length))), tuple(range(length, length * 2))]
    faces.extend((i, (i + 1) % length, (i + 1) % length + length, i + length) for i in range(length))
    steps = create_model("Vila 3 garden entry stair", points, faces, stairs, collection)
    steps["showcase_collision"] = "skip"
    bevel = steps.modifiers.new("Rounded concrete nosings", "BEVEL")
    bevel.width, bevel.segments = .018, 3
    bevel.limit_method = "ANGLE"
    bpy.context.view_layer.objects.active = steps
    bpy.ops.object.modifier_apply(modifier=bevel.name)
    # The camera follows a continuous walking surface through the rounded
    # nosings. The visible stair keeps its full treads and risers.
    ramp = create_model("Vila 3 stair walk surface", [
        (left, start - .10, 7.04), (right, start - .10, 7.04),
        (right, end + .08, upper), (left, end + .08, upper),
    ], [(0, 1, 2, 3)], None, collection)
    ramp["showcase_collision"] = "walk-only"
    ramp.display_type = "WIRE"
    ramp.hide_render = True

    # Keep the door leaves and their handles together so opening them is also
    # visible in Blender and in the actual collision mesh.
    swing(("Component_13280588.004",), (-.233, 42.327, 7.98), 91)
    swing_leaf("Component#170", (5.35, 10.351, 9.61), -91)
    swing_leaf("Component#170.001", (5.35, 15.751, 9.61), -91)
    swing_leaf("Component#170.002", (6.172, 23.789, 9.61), -91)
    bpy.context.view_layer.update()


def create_model(name, points, faces, material, collection):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    if material:
        mesh.materials.append(material)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    collection.objects.link(obj)
    return obj


def swing(names, hinge, degrees):
    bpy.context.view_layer.update()
    pivot = Matrix.Translation(hinge)
    rotation = pivot @ Matrix.Rotation(math.radians(degrees), 4, "Z") @ pivot.inverted()
    for name in names:
        obj = bpy.data.objects.get(name)
        if obj:
            obj.matrix_world = rotation @ obj.matrix_world
            obj["showcase_door_open"] = True


def swing_leaf(name, hinge, degrees):
    leaf = bpy.data.objects.get(name)
    if leaf and leaf.parent:
        handles = [obj.name for obj in leaf.parent.children if obj.name.startswith("tay+nắm+cửa")]
        swing((name, *handles), hinge, degrees)
