"""Rigid armor courses and vertex finishes for the two stone dungeon automatons."""
from __future__ import annotations

from functools import partial
from math import atan2, cos, sin, sqrt, tau

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

IRON, BRASS, STEEL, FIRE = "dark-iron", "aged-brass", "armor-steel", "amber-core"
Point = tuple[float, float, float]
# Each profile station gives axial fraction, radius and finish of the band leading to it.
Profile = list[tuple[float, float, str]]


def turned(pieces: list, bone: str, start: Point, end: Point, profile: Profile,
           sides: int = 12, aspect: float = 1., flare: float = 0.) -> None:
    """Build one solid, with sharp edges between the turned courses."""
    start, end = Vector(start), Vector(end)
    axis = end - start
    z = axis.normalized()
    x = (Vector((0, 1, 0)) if abs(z.y) < .9 else Vector((0, 0, 1))).cross(z).normalized()
    y = z.cross(x)
    vertices, faces, slots = [], [], []
    for row, (t, radius, slot) in enumerate(profile):
        for i in range(sides):
            angle = tau * i / sides
            q = start.lerp(end, t) + radius * (cos(angle) * x + aspect * sin(angle) * y)
            q += z * (flare * (1 - t) * cos(2 * angle))
            vertices.append(q)
            if row:
                a = (row-1)*sides + i
                b = (row-1)*sides + (i+1) % sides
                faces.append((a, b, b+sides, a+sides))
                slots.append(slot)
    faces.extend([tuple(reversed(range(sides))), tuple(range(len(vertices)-sides, len(vertices)))])
    slots.extend([profile[0][2], profile[-1][2]])
    mesh = bpy.data.meshes.new(bone + "-fitting")
    mesh.from_pydata(vertices, [], faces)
    for name in dict.fromkeys(slots):
        mesh.materials.append(bpy.data.materials[name])
    for face, name in zip(mesh.polygons, slots):
        face.material_index = mesh.materials.find(name)
        face.use_smooth = sides >= 10 and len(face.vertices) == 4
    for edge in mesh.edges:
        a, b = edge.vertices
        edge.use_edge_sharp = a // sides == b // sides
    mesh.update()
    obj = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.vertex_groups.new(name=bone).add(list(range(len(vertices))), 1., "REPLACE")
    pieces.append(obj)


def bailiff(pieces: list) -> None:
    fit = partial(turned, pieces)

    # Telescoping waist links the two halves, including during the backward wind-up.
    fit("pelvis", (0,0,.815), (0,0,1.015), [
        (0,.13,IRON),(.17,.155,STEEL),(.23,.155,BRASS),(.29,.10,IRON),
        (.43,.10,IRON),(.46,.113,BRASS),(.56,.113,BRASS),(.59,.094,IRON),
        (.75,.094,IRON),(.83,.131,BRASS),(1,.131,IRON)], 16, .83)
    fit("pelvis", (0,.123,.82), (0,.205,.82), [
        (0,.075,IRON),(.56,.082,STEEL),(.71,.082,BRASS),(.79,.070,BRASS),
        (.79,.056,IRON),(.89,.037,IRON),(1,.029,BRASS)], 16)
    for i in range(8):
        a = i*tau/8
        fit("pelvis", (.026*cos(a),.192,.82+.026*sin(a)), (.064*cos(a),.192,.82+.064*sin(a)),
            [(0,.008,BRASS),(1,.007,BRASS)], 5)
    # Stepped chimney on the caged chest and a flared gorget below the head.
    fit("chest", (0,.032,1.292), (0,.012,1.392), [
        (0,.166,IRON),(.17,.174,BRASS),(.32,.174,BRASS),(.43,.151,IRON),
        (.78,.106,STEEL),(.88,.113,BRASS),(1,.113,BRASS)], 16, .87)
    fit("head", (0,0,1.594), (0,0,1.704), [
        (0,.104,IRON),(.11,.132,BRASS),(.225,.132,BRASS),(.26,.108,IRON),
        (.49,.101,STEEL),(.76,.079,STEEL),(.93,.042,STEEL),(1,.035,BRASS)], 16, 1.05)
    for s, side in [(-1,"L"), (1,"R")]:
        for z in (1.00,1.31):
            fit("chest", (0,.23,z), (s*.105,.20,1.155), [(0,.012,BRASS),(1,.01,BRASS)], 6)
        fit("head", (s*.039,.105,1.575), (s*.039,.131,1.575), [
            (0,.033,IRON),(.58,.033,IRON),(.8,.029,BRASS),(.86,.023,BRASS),(1,.017,IRON)], 12)
        fit("head", (s*.106,0,1.56), (s*.138,0,1.56), [
            (0,.046,IRON),(.3,.046,IRON),(.4,.038,BRASS),(.76,.036,BRASS),
            (.78,.028,IRON),(1,.017,STEEL)], 10)
        # Each spaulder ends in a pointed scallop over the upper arm.
        fit("upper."+side, (s*.323,0,1.22), (s*.252,0,1.446), [
            (0,.132,IRON),(.04,.153,BRASS),(.13,.154,BRASS),(.16,.15,IRON),
            (.27,.148,STEEL),(.51,.141,STEEL),(.75,.117,STEEL),
            (.91,.078,STEEL),(.94,.075,BRASS),(1,.052,BRASS)], 14, .91, -.023)
        fit("upper."+side, (s*.315,.016,1.135), (s*.285,.009,1.269), [
            (0,.082,IRON),(.09,.091,BRASS),(.25,.091,BRASS),(.31,.084,IRON),(1,.077,STEEL)], 10)
        wrist = (-.46,.16,1.02) if s < 0 else (.34,.04,.82)
        fit("fore."+side, wrist, (s*.32,.025,1.04), [
            (0,.051,IRON),(.08,.060,BRASS),(.18,.060,BRASS),(.22,.052,IRON),
            (.29,.054,BRASS),(.62,.067,BRASS),(.74,.082,BRASS),(.8,.083,IRON),
            (.86,.085,BRASS),(.94,.079,BRASS),(1,.061,IRON)], 10)
        fit("thigh."+side, (s*.163,0,.594), (s*.128,0,.789), [
            (0,.095,IRON),(.05,.11,BRASS),(.14,.11,BRASS),(.18,.105,IRON),
            (.83,.096,STEEL),(.87,.10,BRASS),(.95,.10,BRASS),(1,.089,IRON)], 10, .82, -.018)
        fit("shin."+side, (s*.16,.022,.46), (s*.16,.102,.46), [
            (0,.067,IRON),(.5,.073,BRASS),(.67,.072,BRASS),(.7,.061,IRON),
            (.92,.056,STEEL),(1,.025,BRASS)], 10)
        fit("foot."+side, (s*.17,.026,.012), (s*.17,.026,.095), [
            (0,.076,IRON),(.14,.083,IRON),(.29,.083,BRASS),(.34,.080,IRON),
            (.82,.074,STEEL),(1,.063,BRASS)], 10, 1.85)
    for z, r, top in [(.532,.074,.569),(.686,.082,.734)]:
        fit("pendant", (-.46,.17,z), (-.46,.17,top), [
            (0,r*.83,IRON),(.12,r,BRASS),(.28,r,BRASS),(.35,r*.95,IRON),
            (.79,r*.67,STEEL),(1,r*.55,BRASS)], 10)


def finish(body: bpy.types.Object) -> None:
    """Bake local contact shadows and warm reflected light into rigid vertex colors."""
    mesh = body.data
    mesh.update()
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices], [f.vertices[:] for f in mesh.polygons])
    colors = mesh.color_attributes.get("Stone")
    if colors is None:
        colors = mesh.color_attributes.new(name="Stone", type="FLOAT_COLOR", domain="CORNER")
        colors.data.foreach_set("color", [1.] * (4 * len(colors.data)))
    uv = mesh.uv_layers.active or mesh.uv_layers.new()
    tones = {
        IRON: ((.055,.048,.047),.74,.45),
        STEEL: ((.16,.135,.138),.73,.355),
        BRASS: ((.62,.325,.097),.76,.34),
        "limestone": ((.24,.183,.166),.02,.78),
    }
    for mat in mesh.materials:
        if mat.name in tones:
            rgb, metallic, roughness = tones[mat.name]
            node = mat.node_tree.nodes.get("Principled BSDF")
            node.inputs["Base Color"].default_value = (*rgb,1.)
            node.inputs["Metallic"].default_value = metallic
            node.inputs["Roughness"].default_value = roughness
    lamps = ([(Vector((0,.115,1.15)),.285), (Vector((-.46,.17,.63)),.13)]
             if STEEL in mesh.materials else [(Vector((0,.45,.32)),.224)])
    # One deterministic hemisphere per vertex. Keep cavities readable in low ambient light.
    rays = [Vector((cos(i*2.4)*sqrt(1-h*h), sin(i*2.4)*sqrt(1-h*h), h))
            for i in range(16) for h in [(i+.5)/16]]
    shades = []
    for vertex in mesh.vertices:
        p = vertex.co
        normal = vertex.normal
        q = normal.to_track_quat("Z","Y")
        occluded = 0.
        for direction in rays:
            hit = tree.ray_cast(p + .0006*normal, q @ direction, .065)[3]
            if hit is not None:
                occluded += 1. - hit/.065
        hot = sum(max(0,1.-(p-c).length/r) * max(0,normal.dot((c-p).normalized())) for c,r in lamps)
        variation = .93 + .058*sin(43*p.z + 18*p.x)*cos(36*p.y - 17*p.x)
        value = variation*(1.-.78*occluded/len(rays))
        shades.append((value+hot*.55, value+hot*.12, value-hot*.22))
    for face in mesh.polygons:
        name = mesh.materials[face.material_index].name
        if name == FIRE:
            continue
        axis = max(range(3), key=lambda j: abs(face.normal[j]))
        for i in face.loop_indices:
            k = mesh.loops[i].vertex_index
            p = mesh.vertices[k].co
            if name == "limestone":
                # Keep each lamella inside the uninterrupted slab in the stone-floor atlas.
                joint = body.vertex_groups[mesh.vertices[k].groups[0].group].name
                row = int(joint[-1])
                u = atan2(abs(p.x)*.72, p.z-.29-.031*row)/1.5
                v = (p.y+.37-.215*row+.045*u*u)/.255
                # Both shared texture paths store rows bottom-up. glTF flips Blender's V.
                uv.data[i].uv = (.64+.264*u, .361-.196*(v if p.x>0 else 1.-v))
            else:
                uv.data[i].uv = (p[(axis+1)%3]*2, p[(axis+2)%3]*2)
            color = colors.data[i].color
            for j, value in enumerate(shades[k]):
                color[j] *= min(1.,value)


def slots(names: list[str] | tuple[str, ...]) -> dict:
    result = {name: {"set": None, "factorOnly": True} for name in names}
    result[FIRE]["emissive"] = True
    result[BRASS] = {"set": "brass-aged", "vertexColors": True, "tileMeters": .5,
                     "normalScale": .43, "tint": [.97,.82,.69]}
    if STEEL in names:
        result[STEEL] = {"set": "brass-aged", "vertexColors": True, "tileMeters": .5,
                         "normalScale": .25, "tint": [.18,.28,.97]}
    if "limestone" in names:
        result["limestone"] = {"set": "stone-floor", "vertexColors": True,
                               "normalScale": .7, "tint": [.92,.89,.95]}
    return result
