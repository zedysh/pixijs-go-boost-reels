# Go!Boost Reels: the room behind the reels and the frame around them.
#
#   python3 blender/set.py [out_dir] [samples]
#
# Runs headless with the `bpy` Python module (pip install bpy) or inside Blender.
#   studio.png  a night-time studio: monitors left and right, neon on the wall, city lights out
#               of focus behind. The middle is kept quiet because the reels cover it.
#   frame.png   a brushed-aluminium bezel, rendered square. The game draws it as a nine-slice
#               sprite, so one small image frames the reels at any size.
# Geometry and materials are procedural; nothing is imported.
import bpy, bmesh, math, os, sys, random
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
args = [a for a in sys.argv[1:] if not a.startswith("-")] if "set.py" in " ".join(sys.argv) else []
OUT = args[0] if len(args) > 0 else os.path.join(HERE, "..", "art", "set")
SAMPLES = int(args[1]) if len(args) > 1 else 96
os.makedirs(OUT, exist_ok=True)


def lin(hex_color):
    out = []
    for shift in (16, 8, 0):
        c = ((hex_color >> shift) & 255) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


def mat(name, color, metallic=0.0, rough=0.5, coat=0.0, emission=None, strength=0.0, aniso=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = lin(color)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Anisotropic"].default_value = aniso
    if emission is not None:
        b.inputs["Emission Color"].default_value = lin(emission)
        b.inputs["Emission Strength"].default_value = strength
    return m


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"
    return scene


def add(ob, material, smooth=False):
    ob.data.materials.append(material)
    if smooth:
        for p in ob.data.polygons:
            p.use_smooth = True
    return ob


def box(material, size, loc, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    ob = bpy.context.object
    ob.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        mod = ob.modifiers.new("Bevel", "BEVEL")
        mod.width, mod.segments = bevel, 3
    return add(ob, material)


def cyl(material, r, depth, loc, rot=(math.pi / 2, 0, 0), r2=None):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=r, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=64, radius1=r, radius2=r2, depth=depth, location=loc, rotation=rot)
    return add(bpy.context.object, material, smooth=True)


def area(scene, loc, target, size, power, color):
    li = bpy.data.lights.new("Area", "AREA")
    li.size, li.energy, li.color = size, power, color
    ob = bpy.data.objects.new("Area", li)
    scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob


# =====================================================================================
# studio.png
# =====================================================================================
def studio():
    scene = reset()
    scene.render.resolution_x, scene.render.resolution_y = 1280, 720  # a soft backdrop: this is plenty
    scene.render.film_transparent = False
    wall = mat("Wall", 0x0B1A26, rough=0.85)
    desk = mat("Desk", 0x070B10, rough=0.16, coat=0.6)
    cabinet = mat("Cabinet", 0x101318, rough=0.45, coat=0.2)
    cone = mat("Cone", 0x1B1E24, rough=0.5)
    ring = mat("Ring", 0x8E99A6, metallic=1, rough=0.25)
    dust_cap = mat("DustCap", 0xD9A441, metallic=1, rough=0.3)
    cyan = mat("NeonCyan", 0x39D0D8, emission=0x39D0D8, strength=14)
    amber = mat("NeonAmber", 0xFFB52E, emission=0xFFB52E, strength=10)
    led = mat("Led", 0x3DE07A, emission=0x3DE07A, strength=20)

    box(wall, (60, 0.2, 30), (0, 7, 8))            # back wall
    box(desk, (60, 14, 0.2), (0, 1, -0.1))         # desk top, glossy enough to mirror the neon
    # acoustic panels: a quiet grid on the wall so it is not a flat colour
    panel = mat("Panel", 0x0E2231, rough=0.95)
    for i in range(-7, 8):
        for j in range(0, 4):
            if (i + j) % 2 == 0:
                box(panel, (1.9, 0.12, 1.9), (i * 2.05, 6.86, 1.2 + j * 2.05), bevel=0.06)

    # neon: one long cyan line high on the wall, two amber bars low at the sides
    box(cyan, (15.5, 0.07, 0.07), (0, 6.7, 6.2))
    for sx in (-1, 1):
        box(amber, (0.07, 0.07, 2.6), (sx * 9.6, 6.7, 2.4))

    # studio monitors on the desk, turned in a little
    for sx in (-1, 1):
        root = bpy.data.objects.new("Speaker", None)
        scene.collection.objects.link(root)
        parts = [
            box(cabinet, (1.9, 1.6, 2.9), (0, 0, 1.45), bevel=0.08),
            cyl(cone, 0.66, 0.1, (0, -0.8, 1.05), r2=0.3),
            cyl(ring, 0.72, 0.05, (0, -0.79, 1.05)),
            cyl(cone, 0.68, 0.06, (0, -0.8, 1.05)),
            cyl(dust_cap, 0.2, 0.08, (0, -0.84, 1.05)),
            cyl(ring, 0.3, 0.05, (0, -0.79, 2.25)),
            cyl(cone, 0.24, 0.07, (0, -0.8, 2.25)),
            box(led, (0.06, 0.03, 0.06), (0.7, -0.81, 0.22)),
        ]
        for ob in parts:
            ob.parent = root
        root.location = (sx * 6.6, 2.6, 0)
        root.rotation_euler = (0, 0, -sx * math.radians(16))

    # small coloured lights along the wall, thrown far out of focus into bokeh discs
    rng = random.Random(5)
    palette = [0xFFB52E, 0xFF3B4E, 0x39D0D8, 0xF2E6CF, 0xFF8A2E]
    for _ in range(46):
        m = mat("Bokeh", 0x000000, emission=rng.choice(palette), strength=rng.uniform(60, 160))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=rng.uniform(0.03, 0.055),
                                             location=(rng.uniform(-9.5, 9.5), 6.3, rng.uniform(1.6, 5.8)))
        add(bpy.context.object, m)

    cam = bpy.data.cameras.new("Cam")
    cam.lens = 30
    # focus well in front of everything: the room is a backdrop and must not compete with the reels
    cam.dof.use_dof, cam.dof.focus_distance, cam.dof.aperture_fstop = True, 5.0, 0.32
    ob = bpy.data.objects.new("Cam", cam)
    scene.collection.objects.link(ob)
    ob.location = (0, -10.5, 2.6)
    ob.rotation_euler = (Vector((0, 0, 2.5)) - ob.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = ob

    area(scene, (-7, -3, 7), (-6.6, 2.6, 1.5), 4, 380, (0.6, 0.85, 1.0))   # cool key on the left monitor
    area(scene, (7, -3, 7), (6.6, 2.6, 1.5), 4, 380, (1.0, 0.8, 0.6))      # warm key on the right one
    world = bpy.data.worlds.new("World")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = lin(0x05090E)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.6
    scene.world = world
    scene.render.filepath = os.path.join(OUT, "studio.png")
    bpy.ops.render.render(write_still=True)
    print("rendered studio", flush=True)


# =====================================================================================
# frame.png
# =====================================================================================
def rounded(x0, y0, x1, y1, r, n=10):
    pts = []
    for cx, cy, a0 in ((x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180), (x1 - r, y0 + r, 270)):
        pts += [(cx + r * math.cos(math.radians(a0 + 90 * k / n)), cy + r * math.sin(math.radians(a0 + 90 * k / n))) for k in range(n + 1)]
    return pts


def frame():
    scene = reset()
    scene.render.resolution_x = scene.render.resolution_y = 512
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = "RGBA"
    # A ring between two rounded squares, raised in the middle like an extruded rack bezel.
    outer, inner = rounded(-1, -1, 1, 1, 0.2), rounded(-0.78, -0.78, 0.78, 0.78, 0.06)
    crest = rounded(-0.9, -0.9, 0.9, 0.9, 0.14)
    bm = bmesh.new()
    rings = [[bm.verts.new((x, y, z)) for (x, y) in pts] for pts, z in ((outer, 0.0), (crest, 0.07), (inner, 0.02), (inner, -0.2))]
    n = len(outer)
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("Bezel")
    bm.to_mesh(me)
    bm.free()
    bezel = bpy.data.objects.new("Bezel", me)
    scene.collection.objects.link(bezel)
    add(bezel, mat("Alu", 0xAEB6C0, metallic=1, rough=0.34, aniso=0.6), smooth=True)
    screw, slot = mat("Screw", 0x3A424C, metallic=1, rough=0.3), mat("Slot", 0x0A0D10, rough=0.6)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cyl(screw, 0.035, 0.03, (sx * 0.885, sy * 0.885, 0.075), rot=(0, 0, 0))
            box(slot, (0.05, 0.01, 0.01), (sx * 0.885, sy * 0.885, 0.092))

    cam = bpy.data.cameras.new("Cam")
    cam.type, cam.ortho_scale = "ORTHO", 2.04
    ob = bpy.data.objects.new("Cam", cam)
    scene.collection.objects.link(ob)
    ob.location = (0, 0, 5)
    scene.camera = ob
    # Lit from above and slightly behind, so the top edge is bright and the bottom edge falls away.
    area(scene, (0, 3.5, 4.5), (0, 0, 0), 6, 420, (1, 0.98, 0.95))
    area(scene, (0, -4, 3), (0, 0, 0), 6, 90, (0.7, 0.85, 1.0))
    world = bpy.data.worlds.new("World")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = lin(0x1A222B)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.7
    scene.world = world
    scene.render.filepath = os.path.join(OUT, "frame.png")
    bpy.ops.render.render(write_still=True)
    print("rendered frame", flush=True)


if not os.path.exists(os.path.join(OUT, "frame.png")) or "--all" in sys.argv:
    frame()
studio()
