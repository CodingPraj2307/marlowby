"""Studio renders of the six things in Box No. 01 (Savannah).

One shared studio - the same curved sweep, the same four lights, the same lens -
so all six read as a single product shoot rather than six separate experiments.
Each item is modelled procedurally, so the whole set is reproducible from this
file and nothing is downloaded from anywhere.

Run one item:
    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
        --python tools/render-items.py -- --item praline --out /tmp/praline.png

Fast preview while iterating on shape:
    ... -- --item praline --samples 64 --width 400 --height 560

Every item is a fictional product for a concept site; no real brand is depicted.
"""
import bpy
import bmesh
import math
import os
import random
import sys

# ----------------------------------------------------------------- arguments
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


def arg(name, default=None):
    key = '--' + name
    return argv[argv.index(key) + 1] if key in argv else default


ITEM = arg('item', 'praline')
OUT = arg('out', f'/tmp/mb/out/{ITEM}.png')
SAMPLES = int(arg('samples', 320))
WIDTH = int(arg('width', 768))
HEIGHT = int(arg('height', 1080))

random.seed(11)


# ------------------------------------------------------------------- helpers
def socket(node, names, value):
    """Set whichever socket name exists; Blender renames these between versions."""
    for n in names:
        if n in node.inputs:
            node.inputs[n].default_value = value
            return True
    return False


def material(name, base, rough=0.5, **kw):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    b = mat.node_tree.nodes['Principled BSDF']
    socket(b, ['Base Color'], (*base, 1))
    socket(b, ['Roughness'], rough)
    for k, v in kw.items():
        socket(b, [k.replace('_', ' ').title(), k], v)
    return mat, b


def roughen(mat, bsdf, scale=140.0, strength=0.18):
    """Micro surface variation. Perfectly uniform roughness is the fastest way
    to make a render look synthetic."""
    nt = mat.node_tree
    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = scale
    noise.inputs['Detail'].default_value = 10.0
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = strength
    nt.links.new(noise.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])


def smooth(obj, bevel=0.0015, angle=35):
    for p in obj.data.polygons:
        p.use_smooth = True
    if bevel:
        m = obj.modifiers.new('bevel', 'BEVEL')
        m.width = bevel
        m.segments = 3
        m.limit_method = 'ANGLE'
        m.angle_limit = math.radians(angle)
    return obj


def conform(obj, target, offset=0.0016):
    """Press a flat piece of print down onto a creased sheet."""
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_add(type='SUBSURF')
    obj.modifiers['Subdivision'].subdivision_type = 'SIMPLE'
    obj.modifiers['Subdivision'].levels = 5
    obj.modifiers['Subdivision'].render_levels = 5
    sw = obj.modifiers.new('conform', 'SHRINKWRAP')
    sw.target = target
    sw.wrap_method = 'PROJECT'
    sw.use_project_z = True
    sw.use_negative_direction = True
    sw.use_positive_direction = True
    sw.offset = offset
    return obj


def revolve(profile, segments=96, name='revolved'):
    """Spin a 2D (radius, z) profile around Z. Used for anything turned:
    jars, bottles, candle glass."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    prev = None
    for (r, z) in profile:
        ring = [bm.verts.new((math.cos(i / segments * math.tau) * r,
                              math.sin(i / segments * math.tau) * r, z))
                for i in range(segments)]
        bm.verts.ensure_lookup_table()
        if prev:
            for i in range(segments):
                j = (i + 1) % segments
                bm.faces.new((prev[i], prev[j], ring[j], ring[i]))
        prev = ring
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def band(radius, height, z, thickness=0.0018, name='band'):
    """A paper label wrapped around a cylinder: side wall only."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=radius, depth=height,
                                        location=(0, 0, z))
    o = bpy.context.object
    o.name = name
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if abs(f.normal.z) > 0.9], context='FACES')
    bm.to_mesh(o.data)
    bm.free()
    s = o.modifiers.new('paper', 'SOLIDIFY')
    s.thickness = thickness
    for p in o.data.polygons:
        p.use_smooth = True
    return o


# -------------------------------------------------------------------- studio
def studio(focus=3.9, height=0.74, lens=70, fstop=5.0, distance=3.85):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'GPU'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = (d.type == 'METAL')
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 20
    scene.cycles.transmission_bounces = 14
    scene.cycles.caustics_refractive = False
    scene.render.resolution_x = WIDTH
    scene.render.resolution_y = HEIGHT
    scene.render.film_transparent = True   # the carousel supplies its own background
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'

    # Curved sweep: a floor that bends up behind the product, so there is no
    # horizon line. It stays in shot for the contact shadow even though the
    # film is transparent.
    bpy.ops.mesh.primitive_plane_add(size=7)
    sweep = bpy.context.object
    bm = bmesh.new()
    bm.from_mesh(sweep.data)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=44, use_grid_fill=True)
    bm.to_mesh(sweep.data)
    bm.free()
    for v in sweep.data.vertices:
        if v.co.y > 0.5:
            v.co.z += (((v.co.y - 0.5) / 3.0) ** 2) * 4.6
    m, b = material('sweep', (0.86, 0.845, 0.815), 0.6)
    socket(b, ['Specular IOR Level', 'Specular'], 0.22)
    sweep.data.materials.append(m)
    # Keep the sweep out of the picture entirely. As a shadow catcher it wrote
    # the whole lit floor into the alpha, which showed on the cards as a grey
    # slab with a hard edge rather than a shadow. Hidden from the camera it
    # still bounces light into the object, and tools/frame-items.mjs adds a
    # contact shadow afterwards, sized to the object.
    sweep.visible_camera = False
    # Also hide it from refraction. Hiding it from the camera alone still left
    # it visible *through* the glass, which put a grey slab inside the jar and
    # the bottle. With this off, the card's own colour shows through them.
    sweep.visible_transmission = False
    for p in sweep.data.polygons:
        p.use_smooth = True

    def light(name, loc, rot, size, energy, color=(1, 1, 1)):
        d = bpy.data.lights.new(name, 'AREA')
        d.shape = 'RECTANGLE'
        d.size, d.size_y = size
        d.energy = energy
        d.color = color
        o = bpy.data.objects.new(name, d)
        o.location, o.rotation_euler = loc, rot
        bpy.context.collection.objects.link(o)

    # Tall softbox front-left: gives glass its long vertical highlight.
    light('key', (-1.6, -1.6, 2.0), (math.radians(58), 0, math.radians(-44)),
          (1.9, 2.8), 230, (1.0, 0.97, 0.92))
    # Broad weak fill from the right, opening the shadow side.
    light('fill', (2.0, -1.1, 1.05), (math.radians(78), 0, math.radians(62)),
          (2.6, 2.2), 62, (0.95, 0.97, 1.0))
    # Rim from behind and above, separating the object from the sweep.
    light('rim', (0.95, 2.1, 2.4), (math.radians(-35), 0, math.radians(160)),
          (1.5, 1.1), 165, (1.0, 0.95, 0.88))
    # Low warm light behind, to carry light through anything translucent.
    light('through', (0, 1.5, 0.38), (math.radians(90), 0, math.radians(180)),
          (1.2, 0.95), 110, (1.0, 0.86, 0.6))

    world = bpy.data.worlds.new('world')
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.27, 0.28, 0.30, 1)
    bg.inputs['Strength'].default_value = 0.22

    cam_data = bpy.data.cameras.new('cam')
    cam_data.lens = lens
    cam_data.dof.use_dof = True
    cam_data.dof.focus_distance = focus
    cam_data.dof.aperture_fstop = fstop
    cam = bpy.data.objects.new('cam', cam_data)
    cam.location = (0.0, -distance, height)
    cam.rotation_euler = (math.radians(86.5), 0, 0)
    bpy.context.collection.objects.link(cam)
    scene.camera = cam
    return scene


# --------------------------------------------------------------------- items
def build_praline():
    """Benne praline jar: squat preserves jar, brass lid, packed with pralines."""
    jar = revolve([(0.000, 0.000), (0.300, 0.000), (0.330, 0.012), (0.336, 0.050),
                   (0.340, 0.300), (0.338, 0.560), (0.330, 0.640), (0.300, 0.700),
                   (0.250, 0.735), (0.228, 0.760), (0.226, 0.830)], name='jar')
    s = jar.modifiers.new('thickness', 'SOLIDIFY')
    s.thickness, s.offset = 0.016, -1
    smooth(jar)
    glass, gb = material('glass', (0.96, 0.97, 0.95), 0.025, IOR=1.46)
    socket(gb, ['Transmission Weight', 'Transmission'], 1.0)
    jar.data.materials.append(glass)

    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=0.248, depth=0.115,
                                        location=(0, 0, 0.862))
    lid = smooth(bpy.context.object, 0.004, 60)
    bm = bmesh.new()
    bm.from_mesh(lid.data)
    for v in bm.verts:                      # knurled rim
        r = math.hypot(v.co.x, v.co.y)
        if r > 0.2:
            a = math.atan2(v.co.y, v.co.x)
            v.co.x += math.cos(a) * math.sin(a * 60) * 0.0035
            v.co.y += math.sin(a) * math.sin(a * 60) * 0.0035
    bm.to_mesh(lid.data)
    bm.free()
    brass, bb = material('brass', (0.60, 0.46, 0.21), 0.26, Metallic=1.0)
    roughen(brass, bb, 300, 0.05)
    lid.data.materials.append(brass)

    pm, pb = material('praline', (0.150, 0.065, 0.026), 0.50)
    socket(pb, ['Subsurface Weight', 'Subsurface'], 0.05)
    socket(pb, ['Subsurface Radius'], (0.012, 0.005, 0.002))
    roughen(pm, pb, 60, 0.4)
    # Packed in layers, each disc resting on the one below and tilted. An evenly
    # spaced column floating in clear glass is the giveaway of a CG render.
    layers = [(0.050, 9), (0.105, 9), (0.160, 9), (0.214, 8), (0.267, 8),
              (0.318, 8), (0.368, 7), (0.416, 7), (0.462, 6), (0.505, 6),
              (0.545, 5), (0.582, 4)]
    for li, (z, count) in enumerate(layers):
        for k in range(count):
            ang = (k / count) * math.tau + li * 0.7 + random.uniform(-0.18, 0.18)
            rad = random.uniform(0.03, 0.225) if count > 5 else random.uniform(0.0, 0.13)
            bpy.ops.mesh.primitive_uv_sphere_add(
                segments=26, ring_count=13, radius=random.uniform(0.070, 0.088),
                location=(math.cos(ang) * rad, math.sin(ang) * rad,
                          z + random.uniform(-0.008, 0.008)))
            p = bpy.context.object
            p.scale = (1.0, random.uniform(0.88, 1.04), random.uniform(0.40, 0.50))
            p.rotation_euler = (random.uniform(-0.22, 0.22), random.uniform(-0.22, 0.22), ang)
            for poly in p.data.polygons:
                poly.use_smooth = True
            p.data.materials.append(pm)

    lab = band(0.3435, 0.20, 0.165, name='label')
    km, kb = material('kraft', (0.74, 0.63, 0.45), 0.84)
    roughen(km, kb, 420, 0.1)
    socket(kb, ['Specular IOR Level', 'Specular'], 0.18)
    lab.data.materials.append(km)
    return dict(height=0.74, focus=3.9)


def build_candle():
    """Saltmarsh candle: amber glass tumbler, pale wax, a lit wick."""
    glass_obj = revolve([(0.000, 0.000), (0.280, 0.000), (0.300, 0.014),
                         (0.305, 0.060), (0.312, 0.300), (0.316, 0.560),
                         (0.318, 0.690)], name='tumbler')
    s = glass_obj.modifiers.new('thickness', 'SOLIDIFY')
    s.thickness, s.offset = 0.020, -1
    smooth(glass_obj)
    g, gb = material('amberglass', (0.92, 0.80, 0.58), 0.045, IOR=1.48)
    socket(gb, ['Transmission Weight', 'Transmission'], 1.0)
    glass_obj.data.materials.append(g)

    wax = revolve([(0.000, 0.055), (0.286, 0.055), (0.292, 0.080),
                   (0.293, 0.430), (0.288, 0.487), (0.250, 0.500),
                   (0.120, 0.506), (0.000, 0.504)], name='wax')
    smooth(wax, 0.003)
    wm, wb = material('wax', (0.88, 0.84, 0.74), 0.46)
    socket(wb, ['Subsurface Weight', 'Subsurface'], 0.45)
    socket(wb, ['Subsurface Radius'], (0.22, 0.17, 0.12))
    roughen(wm, wb, 90, 0.18)
    wax.data.materials.append(wm)

    bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=0.009, depth=0.075,
                                        location=(0, 0, 0.535))
    wick = smooth(bpy.context.object, 0)
    wick.rotation_euler = (0.16, 0.05, 0)
    cm, _ = material('wick', (0.06, 0.05, 0.045), 0.9)
    wick.data.materials.append(cm)

    # The flame is emissive geometry rather than a light, so it shows in frame
    # and still spills warm light into the wax.
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=0.034,
                                         location=(0.004, 0, 0.596))
    flame = bpy.context.object
    flame.scale = (1.0, 1.0, 2.3)
    for p in flame.data.polygons:
        p.use_smooth = True
    fm = bpy.data.materials.new('flame')
    fm.use_nodes = True
    nt = fm.node_tree
    nt.nodes.remove(nt.nodes['Principled BSDF'])
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Color'].default_value = (1.0, 0.62, 0.22, 1)
    em.inputs['Strength'].default_value = 90.0
    nt.links.new(em.outputs['Emission'], nt.nodes['Material Output'].inputs['Surface'])
    flame.data.materials.append(fm)

    lab = band(0.3215, 0.26, 0.230, name='label')
    km, kb = material('candlelabel', (0.90, 0.88, 0.82), 0.80)
    roughen(km, kb, 400, 0.08)
    lab.data.materials.append(km)
    return dict(height=0.66, focus=3.9)


def build_sauce():
    """Small-batch pepper sauce: tall thin bottle, red contents, wax-dipped neck."""
    bottle = revolve([(0.000, 0.000), (0.175, 0.000), (0.192, 0.014),
                      (0.196, 0.060), (0.198, 0.520), (0.190, 0.600),
                      (0.120, 0.700), (0.082, 0.780), (0.078, 0.960),
                      (0.086, 1.000)], name='bottle')
    s = bottle.modifiers.new('thickness', 'SOLIDIFY')
    s.thickness, s.offset = 0.012, -1
    smooth(bottle)
    g, gb = material('bottleglass', (0.93, 0.96, 0.92), 0.03, IOR=1.47)
    socket(gb, ['Transmission Weight', 'Transmission'], 1.0)
    bottle.data.materials.append(g)

    sauce = revolve([(0.000, 0.020), (0.184, 0.020), (0.186, 0.500),
                     (0.178, 0.590), (0.110, 0.690), (0.070, 0.770),
                     (0.000, 0.775)], name='sauce')
    smooth(sauce, 0)
    sm, sb = material('sauce', (0.42, 0.045, 0.022), 0.30)
    socket(sb, ['Subsurface Weight', 'Subsurface'], 0.30)
    socket(sb, ['Subsurface Radius'], (0.06, 0.012, 0.006))
    sauce.data.materials.append(sm)

    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.094, depth=0.085,
                                        location=(0, 0, 1.012))
    cap = smooth(bpy.context.object, 0.003, 60)
    wm, wb = material('capwax', (0.34, 0.055, 0.035), 0.62)
    roughen(wm, wb, 160, 0.35)   # dipped wax is lumpy, never smooth
    cap.data.materials.append(wm)

    lab = band(0.2005, 0.30, 0.300, name='label')
    km, kb = material('saucelabel', (0.92, 0.89, 0.80), 0.78)
    roughen(km, kb, 420, 0.08)
    lab.data.materials.append(km)
    return dict(height=0.80, focus=3.8, lens=80)


def build_grits():
    """Stone-ground grits in a kraft bag with a rolled top.

    Lofted from rounded-rectangle rings rather than deformed from a cube. The
    cube version shaded flat however it was smoothed, because subdividing a box
    and pushing vertices around leaves normals fighting each other at the old
    edges. Lofting gives clean rings and clean shading."""
    def ring(bm, z, hw, hd, corner, bulge):
        verts = []
        n = 64
        for i in range(n):
            a = (i / n) * math.tau
            # Superellipse: corner -> 1 is a rectangle, -> 2 is an ellipse.
            c, s_ = math.cos(a), math.sin(a)
            x = math.copysign(abs(c) ** (2 / corner), c) * hw
            y = math.copysign(abs(s_) ** (2 / corner), s_) * hd
            # Paper gussets: a soft crease down each of the four corners.
            g = 1.0 - 0.055 * abs(math.sin(a * 2)) * bulge
            verts.append(bm.verts.new((x * g, y * g, z)))
        return verts

    # (height, half-width, half-depth, corner sharpness, crease strength)
    rings = [
        (0.000, 0.300, 0.150, 1.35, 0.2), (0.030, 0.312, 0.162, 1.45, 0.4),
        (0.110, 0.330, 0.182, 1.65, 0.8), (0.220, 0.338, 0.190, 1.75, 1.0),
        (0.340, 0.332, 0.186, 1.72, 1.0), (0.450, 0.316, 0.174, 1.68, 1.0),
        (0.550, 0.292, 0.156, 1.60, 1.0), (0.640, 0.258, 0.130, 1.52, 1.0),
        (0.710, 0.222, 0.100, 1.44, 0.9), (0.762, 0.196, 0.062, 1.35, 0.7),
        (0.792, 0.188, 0.034, 1.25, 0.5),
    ]
    mesh = bpy.data.meshes.new('bag')
    bm = bmesh.new()
    prev = None
    for (z, hw, hd, corner, bulge) in rings:
        cur = ring(bm, z, hw, hd, corner, bulge)
        bm.verts.ensure_lookup_table()
        if prev:
            for i in range(len(cur)):
                j = (i + 1) % len(cur)
                bm.faces.new((prev[i], prev[j], cur[j], cur[i]))
        prev = cur
    # Close the base.
    bm.faces.new([v for v in bm.verts if abs(v.co.z) < 1e-6][::-1])
    bm.to_mesh(mesh)
    bm.free()
    bag = bpy.data.objects.new('bag', mesh)
    bpy.context.collection.objects.link(bag)
    # Soft wrinkling, strongest low down where the grain presses the paper out.
    for v in bag.data.vertices:
        t = v.co.z / 0.792
        w = math.sin(v.co.x * 29 + v.co.z * 37) * math.cos(v.co.y * 33) * 0.0045
        v.co.x += w * (1 - t * 0.6)
        v.co.y += w * 0.7 * (1 - t * 0.6)
    smooth(bag, 0.004, 52)
    km, kb = material('bagkraft', (0.330, 0.232, 0.128), 0.90)
    roughen(km, kb, 240, 0.6)
    socket(kb, ['Specular IOR Level', 'Specular'], 0.12)
    bag.data.materials.append(km)

    # Rolled-over top, overlapping the neck so the two read as one bag.
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=0.040, depth=0.392,
                                        location=(0, 0, 0.784),
                                        rotation=(0, math.radians(90), 0))
    roll = smooth(bpy.context.object, 0.004)
    roll.scale = (1.0, 0.70, 1.0)
    roll.data.materials.append(km)

    # Stitched paper tape across the roll, the way a mill closes a sack.
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.044, 0.778))
    tape = smooth(bpy.context.object, 0.002, 60)
    tape.scale = (0.372, 0.006, 0.044)
    tm, tb = material('bagtape', (0.56, 0.47, 0.30), 0.86)
    roughen(tm, tb, 360, 0.25)
    tape.data.materials.append(tm)

    # A printed band low on the front.
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, -0.186, 0.300))
    face = bpy.context.object
    face.scale = (0.206, 0.004, 0.150)
    fm, fb = material('bagprint', (0.80, 0.755, 0.655), 0.88)
    roughen(fm, fb, 420, 0.12)
    face.data.materials.append(fm)
    return dict(height=0.62, focus=3.8, lens=74)


def build_coaster():
    """Sweetgrass coaster: a coiled bundle bound with palmetto stitching.

    The coil is a spiral curve with a round bevel; the stitches are small loops
    crossing it. Sweetgrass is the hardest of the six to fake, because the
    craft is the texture."""
    curve = bpy.data.curves.new('coil', 'CURVE')
    curve.dimensions = '3D'
    spline = curve.splines.new('POLY')
    turns, per_turn = 7.0, 120
    pts = int(turns * per_turn)
    spline.points.add(pts - 1)
    for i in range(pts):
        t = i / per_turn
        r = 0.055 + t * 0.0455
        a = t * math.tau
        # Rising very slightly keeps each coil from z-fighting with its neighbour.
        spline.points[i].co = (math.cos(a) * r, math.sin(a) * r,
                               0.030 + math.sin(t * 1.3) * 0.0030, 1)
    curve.bevel_depth = 0.0265
    curve.bevel_resolution = 6
    coil = bpy.data.objects.new('coil', curve)
    bpy.context.collection.objects.link(coil)
    gm, gb = material('sweetgrass', (0.335, 0.250, 0.125), 0.78)
    # Strong directional grain along the bundle: this is what sells it as grass.
    nt = gm.node_tree
    wave = nt.nodes.new('ShaderNodeTexWave')
    wave.wave_type = 'BANDS'
    wave.inputs['Scale'].default_value = 1.6
    wave.inputs['Distortion'].default_value = 22.0
    wave.inputs['Detail'].default_value = 8.0
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.85
    nt.links.new(wave.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], gb.inputs['Normal'])
    coil.data.materials.append(gm)

    # Binding stitches, crossing the coil at intervals.
    sm, sb = material('palmetto', (0.47, 0.395, 0.225), 0.70)
    roughen(sm, sb, 220, 0.3)
    for i in range(0, pts - per_turn, 11):
        t = i / per_turn
        r = 0.055 + t * 0.0455
        a = t * math.tau
        bpy.ops.mesh.primitive_torus_add(
            major_radius=0.0245, minor_radius=0.0042,
            major_segments=18, minor_segments=8,
            location=(math.cos(a) * (r + 0.0228), math.sin(a) * (r + 0.0228), 0.030),
            rotation=(math.radians(90), 0, a))
        st = bpy.context.object
        for p in st.data.polygons:
            p.use_smooth = True
        st.data.materials.append(sm)
    return dict(height=2.32, focus=3.45, lens=80, fstop=7.0, distance=2.64, pitch=46)


def build_map():
    """Fold-out walking map: creased paper, half unfolded, printed side up."""
    bpy.ops.mesh.primitive_plane_add(size=1)
    paper = bpy.context.object
    paper.scale = (0.62, 0.46, 1)
    bpy.ops.object.transform_apply(scale=True)
    bm = bmesh.new()
    bm.from_mesh(paper.data)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=90, use_grid_fill=True)
    bm.to_mesh(paper.data)
    bm.free()
    # Fold memory: a map that has been opened keeps its creases, so the sheet
    # never lies flat. Two vertical folds and one horizontal.
    for v in paper.data.vertices:
        u, w = v.co.x, v.co.y
        v.co.z += math.cos(u * math.pi / 0.207) * 0.012
        v.co.z += math.cos(w * math.pi / 0.46) * 0.009
        v.co.z += math.sin(u * 7.0 + w * 4.0) * 0.0035
        v.co.z += 0.016
    smooth(paper, 0)
    sol = paper.modifiers.new('stock', 'SOLIDIFY')
    sol.thickness = 0.0022
    pm, pb = material('mappaper', (0.90, 0.875, 0.80), 0.80)
    roughen(pm, pb, 520, 0.07)
    socket(pb, ['Specular IOR Level', 'Specular'], 0.2)
    paper.data.materials.append(pm)

    # Printed detail: Savannah's grid of squares, as raised ink blocks. Real
    # print would need a texture; at card size the blocks read as a street plan.
    im, ib = material('mapink', (0.145, 0.215, 0.125), 0.88)
    for gx in range(-2, 3):
        for gy in range(-1, 2):
            bpy.ops.mesh.primitive_plane_add(
                size=1, location=(gx * 0.205, gy * 0.148, 0.0355))
            sq = bpy.context.object
            sq.scale = (0.072, 0.058, 1)
            sq.rotation_euler = (0, 0, random.uniform(-0.02, 0.02))
            sq.data.materials.append(im)
            conform(sq, paper)
    nm, nb = material('mapline', (0.30, 0.33, 0.30), 0.90)
    for gx in range(-2, 3):
        bpy.ops.mesh.primitive_plane_add(size=1, location=(gx * 0.205 + 0.102, 0, 0.0352))
        ln = bpy.context.object
        ln.scale = (0.004, 0.44, 1)
        ln.data.materials.append(nm)
        conform(ln, paper)
    for gy in range(-2, 3):
        bpy.ops.mesh.primitive_plane_add(size=1, location=(0, gy * 0.148 + 0.074, 0.0352))
        ln = bpy.context.object
        ln.scale = (0.60, 0.004, 1)
        ln.data.materials.append(nm)
        conform(ln, paper)
    return dict(height=3.24, focus=4.04, lens=78, fstop=7.0, distance=2.45, pitch=38)


BUILDERS = {
    'praline': build_praline, 'candle': build_candle, 'sauce': build_sauce,
    'grits': build_grits, 'coaster': build_coaster, 'map': build_map,
}

if ITEM not in BUILDERS:
    raise SystemExit(f'unknown item {ITEM!r}; choose from {", ".join(BUILDERS)}')

# The builder reports the camera it wants, so each object is framed on its own
# terms while the lighting stays identical across the set.
scene = studio()
opts = BUILDERS[ITEM]() or {}
cam = scene.camera
cam.location = (0.0, -opts.get('distance', 3.85), opts.get('height', 0.74))
cam.data.lens = opts.get('lens', 70)
cam.data.dof.focus_distance = opts.get('focus', 3.9)
cam.data.dof.aperture_fstop = opts.get('fstop', 5.0)
cam.rotation_euler = (math.radians(opts.get('pitch', 86.5)), 0, 0)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.context.scene.render.filepath = OUT
bpy.context.scene.render.image_settings.file_format = 'PNG'
bpy.context.scene.render.image_settings.color_mode = 'RGBA'
bpy.ops.render.render(write_still=True)
print('RENDER DONE', ITEM, OUT)
