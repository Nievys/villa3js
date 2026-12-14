"""Prepare the editable SKP import and export the selected villa site for the web."""
import bpy
import re
import sys
from pathlib import Path
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import runpy

out = Path(sys.argv[sys.argv.index("--") + 1])
bpy.context.view_layer.update()
view = bpy.context.view_layer
objects = [o for o in view.objects if o.type == "MESH" and o.visible_get() and o.data.polygons]

def world_bounds(obj):
    points = [obj.matrix_world @ Vector(p) for p in obj.bound_box]
    return [min(p[axis] for p in points) for axis in range(3)], [max(p[axis] for p in points) for axis in range(3)]

def terrain_material(material):
    return material and re.match(r"\[?grass (?:- green|light green|dark green)", material.name, re.I)

verts = []
faces = []
for obj in objects:
    terrain_slots = {i for i, m in enumerate(obj.data.materials) if terrain_material(m)}
    if not terrain_slots:
        continue
    base = len(verts)
    verts.extend(obj.matrix_world @ v.co for v in obj.data.vertices)
    faces.extend(tuple(i + base for i in p.vertices) for p in obj.data.polygons if p.material_index in terrain_slots)
terrain = BVHTree.FromPolygons(verts, faces)

supports = []
for obj in objects:
    if not obj.name.startswith("Component#65."):
        continue
    (left, near, floor), (right, far, top) = world_bounds(obj)
    # Only the sloping site under Vila 3 has source columns with exposed feet.
    if near < 40 or not .55 < right - left < .65 or not .55 < far - near < .65 or top - floor < 1.8:
        continue
    heights = []
    for x in (left + .025, (left + right) / 2, right - .025):
        for y in (near + .025, (near + far) / 2, far - .025):
            hit, *_ = terrain.ray_cast(Vector((x, y, floor + .45)), Vector((0, 0, -1)), 3)
            if hit is not None:
                heights.append(hit.z)
    if len(heights) < 7 or floor - min(heights) < .065:
        continue
    obj.data = obj.data.copy()
    inverse = obj.matrix_world.inverted()
    for vertex in obj.data.vertices:
        point = obj.matrix_world @ vertex.co
        if abs(point.z - floor) < .012:
            point.z = min(heights) - .065
            vertex.co = inverse @ point
    obj.data.update()
    obj["showcase_support_extension_m"] = round(floor - min(heights) + .065, 3)
    supports.append((obj.name, obj["showcase_support_extension_m"]))

# Give the flat water planes a real, shallow tiled bed. The already-modelled
# basin rims and the stepped water courses stay in place.
bed_material = bpy.data.materials.new("Pool basin tile")
bed_material.diffuse_color = (.18, .35, .32, 1)
bed_material.use_nodes = True
principled = bed_material.node_tree.nodes.get("Principled BSDF")
principled.inputs["Base Color"].default_value = (.18, .35, .32, 1)
principled.inputs["Roughness"].default_value = .72
beds = bpy.data.collections.new("Showcase | Pool finishes")
bpy.context.scene.collection.children.link(beds)
ponds = []
for obj in objects:
    low, high = world_bounds(obj)
    names = [m.name for m in obj.data.materials if m]
    if high[2] - low[2] > .02 or not any(re.search(r"Water Pool Light", name, re.I) for name in names):
        continue
    obj["pond"] = True
    if not obj.name.startswith("pond-"):
        obj.name = "pond-" + obj.name
    depth = .61 if obj.name.endswith(("27209308", "32756775")) else .44
    mesh = obj.data
    mesh.calc_loop_triangles()
    points = []
    triangles = []
    by_xy = {}
    used = set()
    for loop in mesh.loop_triangles:
        corners = []
        for k in loop.vertices:
            p = obj.matrix_world @ mesh.vertices[k].co
            key = (round(p.x, 4), round(p.y, 4))
            if key not in by_xy:
                by_xy[key] = len(points)
                points.append((p.x, p.y, low[2] - depth))
            corners.append(by_xy[key])
        key = tuple(sorted(corners))
        if len(set(corners)) < 3 or key in used:
            continue
        used.add(key)
        a, b, c = (Vector(points[i]) for i in corners)
        triangles.append(corners if (b - a).cross(c - a).z > 0 else corners[::-1])
    bed = bpy.data.meshes.new(obj.name + " tiled floor")
    bed.from_pydata(points, [], triangles)
    bed.materials.append(bed_material)
    floor = bpy.data.objects.new("Pool floor " + obj.name.removeprefix("pond-"), bed)
    floor["showcase_depth_m"] = depth
    beds.objects.link(floor)
    ponds.append(obj.name)

site_repairs = bpy.data.collections.new("Showcase | Terrain and walkway")
bpy.context.scene.collection.children.link(site_repairs)
terrain_model = bpy.data.objects.get("Component_13453379.001")
if terrain_model:
    terrain_model.data = terrain_model.data.copy()
    refine_site = runpy.run_path(str(Path(__file__).with_name("refine-site.py")))
    refine_site["finish_access"](terrain_model, site_repairs)

out.mkdir(parents=True, exist_ok=True)
print("SUPPORT EXTENSIONS", supports, flush=True)
print("TILED BASINS", ponds, flush=True)
bpy.ops.wm.save_as_mainfile(filepath=str(out / "villa-showcase.blend"), compress=True)

bpy.context.view_layer.update()
bpy.ops.object.select_all(action="DESELECT")
selected = 0
for obj in view.objects:
    if obj.type != "MESH" or not obj.visible_get() or not obj.data.polygons:
        continue
    (left, back, bottom), (right, front, top) = world_bounds(obj)
    near, far = -front, -back
    if left > 44 or right < -12 or near > 13 or far < -66 or top < -11 or bottom > 17:
        continue
    if far - near > 140 and top - bottom < .01:
        continue
    if left >= 24.7 and -58 < (near + far) * .5 < -40 and far - near < 20 and (left + right) * .5 >= 27.2:
        continue
    obj.select_set(True)
    selected += 1
print("EXPORT SELECTED", selected, flush=True)
bpy.ops.export_scene.gltf(filepath=str(out / "villa-showcase.glb"), export_format="GLB", use_selection=True,
    export_extras=True, export_normals=True, export_materials="EXPORT", export_animations=False,
    export_cameras=False, export_lights=False, export_yup=True, export_texcoords=True, export_image_quality=86)
