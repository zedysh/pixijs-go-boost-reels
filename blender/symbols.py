# Go!Boost Reels: every reel symbol, modelled procedurally and rendered with Cycles.
#
#   python3 blender/symbols.py [out_dir] [size] [samples] [name ...]
#
# Runs headless with the `bpy` Python module (pip install bpy) or inside Blender's Text Editor.
# Each symbol is built at the origin inside a 2 x 2 unit square, rendered through one orthographic
# camera with one light rig, then removed. scripts/pack-symbols.py turns the PNGs into the atlas.
# No external models or textures: geometry and materials are all in this file.
import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
args = [a for a in sys.argv[1:] if not a.startswith("-")] if "symbols.py" in " ".join(sys.argv) else []
OUT = args[0] if len(args) > 0 else os.path.join(HERE, "..", "art", "symbols")
SIZE = int(args[1]) if len(args) > 1 else 400
SAMPLES = int(args[2]) if len(args) > 2 else 128
ONLY = set(args[3:])
FONT_PATH = os.path.join(HERE, "fonts", "Unbounded-900.ttf")  # OFL, see ASSET_LICENSES.md

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
FONT = bpy.data.fonts.load(FONT_PATH) if os.path.exists(FONT_PATH) else None


def lin(hex_color):
    out = []
    for shift in (16, 8, 0):
        c = ((hex_color >> shift) & 255) / 255
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


def mat(name, color, metallic=0.0, rough=0.4, coat=0.0, emission=None, strength=0.0, aniso=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = lin(color)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.05
    b.inputs["Anisotropic"].default_value = aniso
    if emission is not None:
        b.inputs["Emission Color"].default_value = lin(emission)
        b.inputs["Emission Strength"].default_value = strength
    return m


def grooved(name, color):
    """Vinyl: near-black, anisotropic, with concentric grooves in the bump."""
    m = mat(name, color, metallic=0.85, rough=0.32, aniso=0.9)
    nt = m.node_tree
    tc, wave, bump = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeTexWave"), nt.nodes.new("ShaderNodeBump")
    wave.wave_type, wave.rings_direction = "RINGS", "Z"
    wave.inputs["Scale"].default_value = 70.0
    bump.inputs["Strength"].default_value = 0.25
    nt.links.new(tc.outputs["Object"], wave.inputs["Vector"])
    nt.links.new(wave.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], nt.nodes["Principled BSDF"].inputs["Normal"])
    return m


M = {}


def materials():
    M.update({
        "chrome": mat("Chrome", 0xE6E8EC, metallic=1, rough=0.08),
        "steel": mat("Steel", 0x9AA0AA, metallic=1, rough=0.28),
        "gold": mat("Gold", 0xFFC24A, metallic=1, rough=0.16),
        "gold_lit": mat("GoldLit", 0xFFC24A, metallic=1, rough=0.2, emission=0xFFB020, strength=0.35),
        "graphite": mat("Graphite", 0x1A1C22, metallic=0.4, rough=0.35, coat=0.4),
        "black": mat("Black", 0x08080A, rough=0.3, coat=0.6),
        "leather": mat("Leather", 0x121216, rough=0.62),
        "cream": mat("Cream", 0xEFE3CB, rough=0.38, coat=0.3),
        "amber": mat("Amber", 0xFFA51E, rough=0.3, coat=0.6),
        "red": mat("Red", 0xE8203A, metallic=0.5, rough=0.2, coat=0.8),
        "smoke": mat("Smoke", 0x0B0C10, rough=0.2, coat=0.5),
        "label_red": mat("LabelRed", 0xD81E34, rough=0.55),
        "label_amber": mat("LabelAmber", 0xF29A12, rough=0.55),
        "white": mat("White", 0xF4F4F0, rough=0.4),
        "vinyl": grooved("Vinyl", 0x0A0A0C),
        "plate": mat("Plate", 0x1B1140, metallic=0.2, rough=0.35, coat=0.6),
        "mirror": mat("Mirror", 0xF2F4FF, metallic=1, rough=0.03),
    })


# ---------- geometry helpers: everything is linked to `parts`, then grouped under one empty ----------
parts = []


def keep(ob, material, smooth=True):
    ob.data.materials.append(material)
    if smooth and hasattr(ob.data, "polygons"):
        for p in ob.data.polygons:
            p.use_smooth = True
        try:
            ob.data.set_sharp_from_angle(angle=math.radians(40))
        except Exception:
            pass
    parts.append(ob)
    return ob


def cyl(material, r, depth, loc=(0, 0, 0), rot=(0, 0, 0), r2=None, verts=72):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=depth, location=loc, rotation=rot)
    return keep(bpy.context.object, material)


def box(material, size, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.03):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    ob = bpy.context.object
    ob.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        mod = ob.modifiers.new("Bevel", "BEVEL")
        mod.width, mod.segments = bevel, 4
    return keep(ob, material)


def torus(material, major, minor, loc=(0, 0, 0), rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=72, minor_segments=18, location=loc, rotation=rot)
    return keep(bpy.context.object, material)


def sphere(material, r, loc=(0, 0, 0), scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=r, location=loc)
    bpy.context.object.scale = scale
    return keep(bpy.context.object, material)


def tube(material, points, radius, sides=14):
    """Sweep a circle along a polyline that lies in the XZ plane."""
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(points):
        a, b = Vector(points[max(i - 1, 0)]), Vector(points[min(i + 1, len(points) - 1)])
        t = (b - a).normalized()
        n = Vector((0, 1, 0))
        s = t.cross(n).normalized()
        rings.append([bm.verts.new(Vector(p) + radius * (math.cos(2 * math.pi * k / sides) * n + math.sin(2 * math.pi * k / sides) * s)) for k in range(sides)])
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(sides):
            bm.faces.new((r0[k], r0[(k + 1) % sides], r1[(k + 1) % sides], r1[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("Tube")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("Tube", me)
    scene.collection.objects.link(ob)
    return keep(ob, material)


def text(material, body, size, extrude=0.12, bevel=0.022, loc=(0, 0, 0), spacing=1.0):
    cu = bpy.data.curves.new("Text", "FONT")
    cu.body, cu.size, cu.extrude, cu.bevel_depth, cu.bevel_resolution = body, size, extrude, bevel, 4
    cu.align_x, cu.align_y, cu.space_character = "CENTER", "CENTER", spacing
    if FONT:
        cu.font = FONT
    cu.materials.append(material)
    ob = bpy.data.objects.new("Text", cu)
    ob.location = loc
    ob.rotation_euler = (math.pi / 2, 0, 0)  # stand it up, facing the camera
    scene.collection.objects.link(ob)
    parts.append(ob)
    return ob


def group(rot_deg=(0, 0, 0), scale=1.0, loc=(0, 0, 0)):
    root = bpy.data.objects.new("Root", None)
    scene.collection.objects.link(root)
    for ob in parts:
        if ob.parent is None:
            ob.parent = root
    root.rotation_euler = tuple(math.radians(a) for a in rot_deg)
    root.scale = (scale,) * 3
    root.location = loc
    return root


# ---------- symbols ----------
X90 = (math.pi / 2, 0, 0)   # cylinder axis towards the camera
Y90 = (0, math.pi / 2, 0)   # cylinder axis left-right


def letter(body, color, size=1.9):
    face = mat(f"Enamel_{body}", color, metallic=0.55, rough=0.16, coat=1.0)
    text(face, body, size, extrude=0.16, bevel=0.03, spacing=0.92)
    return group((8, 0, 0) if len(body) > 1 else (8, 0, -14), scale=1.0)


def vinyl():
    cyl(M["vinyl"], 0.93, 0.03, rot=X90, verts=128)
    cyl(M["label_red"], 0.36, 0.034, rot=X90)
    cyl(M["label_amber"], 0.27, 0.036, rot=X90)
    cyl(M["cream"], 0.12, 0.038, rot=X90)
    cyl(M["black"], 0.035, 0.05, rot=X90)
    torus(M["black"], 0.925, 0.012, rot=X90)
    return group((-14, 0, 22))


def cassette():
    box(M["cream"], (1.84, 0.2, 1.16), bevel=0.06)
    box(M["label_red"], (1.56, 0.02, 0.2), loc=(0, -0.1, 0.36), bevel=0.0)           # label stripes
    box(M["label_amber"], (1.56, 0.02, 0.07), loc=(0, -0.1, 0.2), bevel=0.0)
    box(M["smoke"], (0.98, 0.03, 0.36), loc=(0, -0.1, -0.06), bevel=0.012)            # window
    for sx in (-0.3, 0.3):
        cyl(M["white"], 0.13, 0.035, loc=(sx, -0.115, -0.06), rot=X90)
        cyl(M["black"], 0.06, 0.04, loc=(sx, -0.118, -0.06), rot=X90)
        for k in range(6):
            a = k * math.pi / 3
            box(M["white"], (0.03, 0.04, 0.05), loc=(sx + 0.075 * math.cos(a), -0.12, -0.06 + 0.075 * math.sin(a)), rot=(0, -a + math.pi / 2, 0), bevel=0.0)
    box(M["graphite"], (1.2, 0.21, 0.2), loc=(0, -0.005, -0.47), bevel=0.02)          # head opening
    for sx, sz in ((-0.8, 0.47), (0.8, 0.47), (-0.8, -0.47), (0.8, -0.47), (0, -0.44)):
        cyl(M["steel"], 0.028, 0.02, loc=(sx, -0.1, sz), rot=X90, verts=16)
    return group((-10, 8, -16), scale=0.98)


def microphone():
    sphere(M["black"], 0.4, loc=(0, 0, 0.5))
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=0.43, location=(0, 0, 0.5))
    grille = keep(bpy.context.object, M["chrome"], smooth=False)
    wire = grille.modifiers.new("Wire", "WIREFRAME")
    wire.thickness = 0.014
    torus(M["chrome"], 0.435, 0.03, loc=(0, 0, 0.5))
    cyl(M["chrome"], 0.25, 0.1, loc=(0, 0, 0.1), r2=0.33)
    cyl(M["graphite"], 0.15, 0.9, loc=(0, 0, -0.4), r2=0.23)
    cyl(M["gold"], 0.235, 0.04, loc=(0, 0, 0.03))
    cyl(M["chrome"], 0.15, 0.05, loc=(0, 0, -0.87), r2=0.15)
    return group((6, -32, 0), scale=1.0, loc=(0.12, 0, -0.02))


def headphones():
    R = 0.74
    arc = [(R * math.cos(a), 0, R * math.sin(a) + 0.05) for a in [math.radians(d) for d in range(-8, 189, 4)]]
    tube(M["graphite"], arc, 0.05)
    pad = [(R * 1.0 * math.cos(a), 0, R * math.sin(a) + 0.05) for a in [math.radians(d) for d in range(52, 129, 4)]]
    tube(M["leather"], pad, 0.085)
    for sx in (-1, 1):
        x = sx * R
        cyl(M["graphite"], 0.36, 0.2, loc=(x, 0, -0.18), rot=Y90)
        cyl(M["red"], 0.3, 0.05, loc=(x + sx * 0.11, 0, -0.18), rot=Y90)
        torus(M["chrome"], 0.3, 0.022, loc=(x + sx * 0.12, 0, -0.18), rot=Y90)
        torus(M["leather"], 0.27, 0.1, loc=(x - sx * 0.12, 0, -0.18), rot=Y90)
        tube(M["chrome"], [(x, 0, 0.12), (x, 0, -0.02)], 0.03)
    return group((-6, 0, 38), scale=0.98, loc=(0, 0, -0.1))


def mirrorball():
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=16, radius=0.8, location=(0, 0, -0.08))
    keep(bpy.context.object, M["mirror"], smooth=False)   # flat facets: the mirror tiles
    cyl(M["steel"], 0.1, 0.1, loc=(0, 0, 0.74))
    torus(M["steel"], 0.09, 0.02, loc=(0, 0, 0.86), rot=X90)
    return group((0, 0, 8))


def wild():
    box(M["plate"], (1.78, 0.14, 1.78), bevel=0.2)
    # frame: a rounded-square tube around the plate
    r, h, pts = 0.2, 0.89, []
    for cx, cz, a0 in ((h - r, h - r, 0), (-h + r, h - r, 90), (-h + r, -h + r, 180), (h - r, -h + r, 270)):
        pts += [(cx + r * math.cos(math.radians(a0 + d)), 0, cz + r * math.sin(math.radians(a0 + d))) for d in range(0, 91, 10)]
    tube(M["gold"], pts + pts[:2], 0.065)
    text(M["gold_lit"], "WILD", 0.56, extrude=0.12, bevel=0.022, loc=(0, -0.09, 0))
    return group((6, 0, -10), scale=0.96)


SYMBOLS = {
    "ten": lambda: letter("10", 0x26C4B0, size=1.36),
    "jack": lambda: letter("J", 0x3A86FF),
    "queen": lambda: letter("Q", 0x9A6BFF, size=1.72),
    "king": lambda: letter("K", 0xFF9226),
    "ace": lambda: letter("A", 0xFF3D57),
    "cassette": cassette,
    "vinyl": vinyl,
    "headphones": headphones,
    "microphone": microphone,
    "wild": wild,
    "scatter": mirrorball,
}


# ---------- one camera, one light rig ----------
def area(name, loc, size, power, color):
    li = bpy.data.lights.new(name, "AREA")
    li.size, li.energy, li.color = size, power, color
    ob = bpy.data.objects.new(name, li)
    scene.collection.objects.link(ob)
    ob.location = loc
    ob.rotation_euler = (-Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return ob


def studio():
    cam = bpy.data.cameras.new("Cam")
    cam.type, cam.ortho_scale = "ORTHO", 2.16
    ob = bpy.data.objects.new("Cam", cam)
    scene.collection.objects.link(ob)
    ob.location, ob.rotation_euler = (0, -10, 0), (math.pi / 2, 0, 0)
    scene.camera = ob
    area("Key", (-3.2, -5.5, 4.2), 4.5, 760, (1.0, 0.95, 0.88))
    area("Rim", (3.8, 3.0, 2.6), 3.0, 800, (0.55, 0.9, 1.0))       # cool edge light from behind
    area("Fill", (3.0, -5.0, -1.6), 4.0, 220, (1.0, 0.8, 0.9))
    area("Top", (0, -1.0, 5.5), 5.0, 260, (1, 1, 1))
    area("Front", (0.6, -8.0, 1.2), 6.0, 160, (1, 0.96, 0.9))    # something for front-facing metal to reflect
    world = bpy.data.worlds.new("World")
    world.use_nodes = True
    nt = world.node_tree
    tc, wave, ramp = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeTexWave"), nt.nodes.new("ShaderNodeValToRGB")
    wave.wave_type, wave.bands_direction = "BANDS", "Z"   # studio strips for the metal to reflect
    wave.inputs["Scale"].default_value = 1.4
    wave.inputs["Distortion"].default_value = 0.8
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.55, lin(0x0C0E16)
    ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 0.82, (1, 0.97, 0.94, 1)
    nt.links.new(tc.outputs["Generated"], wave.inputs["Vector"])
    nt.links.new(wave.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], nt.nodes["Background"].inputs["Color"])
    nt.nodes["Background"].inputs["Strength"].default_value = 0.4
    scene.world = world
    scene.render.engine = "CYCLES"
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x = scene.render.resolution_y = SIZE


def main():
    os.makedirs(OUT, exist_ok=True)
    materials()
    studio()
    for name, build in SYMBOLS.items():
        if ONLY and name not in ONLY:
            continue
        parts.clear()
        root = build()
        scene.render.filepath = os.path.join(OUT, f"{name}.png")
        bpy.ops.render.render(write_still=True)
        for ob in parts + [root]:
            bpy.data.objects.remove(ob, do_unlink=True)
        print("rendered", name, flush=True)


main()
