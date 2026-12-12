"""Build the Foundry enemies from the approved concept sheets.

Blender +Y faces the player (glTF -Z); root motion belongs to gameplay.
Run: blender -b -t 1 --python-exit-code 1 -P scripts/assets/build-foundry-enemies.py -- ID OUTPUT
OUTPUT is a staging directory; copy verified outputs into the matching project paths.
"""
from __future__ import annotations
import hashlib
import importlib.util
import json
import math
import sys
from pathlib import Path

import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

REPO = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('hound', REPO / 'scripts/assets/build-spring-hound.py')
h = importlib.util.module_from_spec(spec)
spec.loader.exec_module(h)

IDS = ('glasswing-scrivener', 'furnace-mite', 'null-crown-auditor')
ID, OUT = sys.argv[sys.argv.index('--') + 1:][:2]
assert ID in IDS
OUT = Path(OUT).resolve()
OUT.mkdir(parents=True, exist_ok=True)
CONCEPT = {'glasswing-scrivener':'glasswing-scrivener', 'furnace-mite':'twin-furnace-mites', 'null-crown-auditor':'null-crown-auditor'}[ID]
BONES = [('root', None, (0,0,0), (0,0,.2)), ('body','root',(0,0,.65),(0,0,.85))]
if ID == 'glasswing-scrivener':
    for s,n in [(-1,'L'),(1,'R')]:
        BONES += [(f'wing.{n}','body',(s*.19,-.12,.92),(s*.65,-.12,1.12)),
                  (f'nib.{n}','body',(s*.22,.28,.72),(s*.45,.67,.38))]
        for i,y in enumerate((-.30,0,.25)):
            BONES += [(f'leg{i}.{n}','body',(s*.24,y,.66),(s*.55,y,.30))]
elif ID == 'furnace-mite':
    for s,n in [(-1,'L'),(1,'R')]:
        BONES += [(f'shutter.{n}','body',(s*.36,.42,.63),(s*.36,.42,.9))]
        for i,y in enumerate((-.22,.24)):
            BONES += [(f'leg{i}.{n}','body',(s*.37,y,.45),(s*.63,y,.15))]
else:
    BONES += [('stamp','body',(-.36,0,.88),(-.78,.06,.55)),('abacus','body',(.36,0,.88),(.78,.06,.66)),
              ('cover.L','body',(-.04,.10,.72),(-.34,.10,.72)),('cover.R','body',(.04,.10,.72),(.34,.10,.72))]
    for i in range(3): BONES.append((f'bead.{i}','abacus',(.74,.1,.54+i*.12),(.79,.1,.54+i*.12)))
h.BONES = BONES
h.BONE_NAMES = [b[0] for b in BONES]
P = h.Parts(bmesh, 'low')
EXTRA = h.Parts(bmesh, 'low') if ID=='furnace-mite' else None
# Material indices: warm brass, dark gunmetal, jewel red, amber glow, ivory/variant.
BRASS, DARK, RUBY, GLOW, IVORY, BLUE, WING_RED, WING_BLUE = range(8)
MATS = ['foundry-brass','foundry-dark','foundry-glow', 'foundry-glass' if ID=='glasswing-scrivener' else 'foundry-mark']

def rod(a,b,r,mat,bone,r2=None):
    r2 = r if r2 is None else r2
    P.loft([(a,r,r,r,2),(b,r2,r2,r2,2)],mat,bone,sub=1,n=8,bevel=.15)

def ellipsoid(c,scale,mat,bone):
    x,y,z=c; a,b,d=scale
    P.loft([((x,y,z-d*.88),a*.48,b*.48,b*.48,2),((x,y,z-d*.5),a*.88,b*.88,b*.88,2),
            ((x,y,z),a,b,b,2),((x,y,z+d*.5),a*.88,b*.88,b*.88,2),((x,y,z+d*.88),a*.48,b*.48,b*.48,2)],mat,bone,ref=(1,0,0),sub=1,n=12)

def plate(points,depth,mat,bone):
    # front/back polygon surfaces with closed edges
    P.surface([[Vector((x,y-depth/2,z)) for x,y,z in points], [Vector((x,y+depth/2,z)) for x,y,z in points]], [bone,bone],mat,False,cap_depth=(0,0))

def border(points,mat,bone,r=.018):
    for a,b in zip(points,points[1:]+points[:1]): rod(a,b,r,mat,bone)

def gem(c,r,bone):
    P.disc(c,(0,1,0),r,.025,BRASS,bone,n=12)
    P.disc((c[0],c[1]+.018,c[2]),(0,1,0),r*.67,.025,RUBY,bone,n=12)

wing_leads: dict[str, list[list[Vector]]] = {}


def leaded_wing(side: int, bone: str) -> None:
    # All panes share their boundary vertices with the centre lines of the brass.
    nodes = {
        'a': (.17, .94), 'b': (.59, 1.49), 'c': (.94, 1.66), 'd': (1.22, 1.70),
        'e': (1.08, 1.49), 'f': (.99, 1.27), 'g': (.70, 1.03), 'h': (.45, .98),
        'x': (.49, 1.17), 'y': (.86, 1.37), 'u': (.65, 1.10),
    }
    curves = {
        'ab': (.30, 1.30), 'bc': (.74, 1.60), 'cd': (1.08, 1.70), 'de': (1.11, 1.63),
        'ef': (1.04, 1.34), 'fg': (.87, 1.10), 'gh': (.58, .986), 'ha': (.30, .95),
        'ax': (.30, 1.11), 'xy': (.67, 1.235), 'ye': (.99, 1.49),
        'bx': (.575, 1.31), 'cy': (.89, 1.59), 'yf': (.95, 1.34),
        'xu': (.58, 1.16), 'uh': (.57, 1.005), 'ug': (.68, 1.07),
    }
    edges = {}
    for key, control in curves.items():
        a, b = (Vector(nodes[k]) for k in key)
        path = []
        for i in range(7):
            t = i / 6
            x, z = a * (1-t)**2 + Vector(control) * (2*t*(1-t)) + b * t**2
            path.append(Vector((side*x, -.08 - (x-.17)*.095, z)))
        edges[key] = path
        radius = .015 if key in ('ab','bc','cd','de','ef','fg','gh','ha') else .009
        P.loft([(p, radius, radius, radius, 2) for p in path], BRASS, bone,
               ref=(0, 1, 0), sub=1, n=8, bevel=.25)
    assert all(sum(node in edge for edge in edges) >= 2 for node in nodes)
    wing_leads[bone] = list(edges.values())
    vertices = {}
    for cell, mat in [('abx', WING_RED), ('bcyx', WING_RED), ('cdey', WING_RED),
                      ('axuh', WING_BLUE), ('xyfgu', WING_BLUE), ('ugh', WING_BLUE),
                      ('yef', WING_BLUE)]:
        ring = []
        for i, j in zip(cell, cell[1:] + cell[0]):
            path = edges[i+j] if i+j in edges else edges[j+i][::-1]
            for p in path[:-1]:
                key = tuple(p)
                if key not in vertices:
                    vertices[key] = P.bm.verts.new(p)
                ring.append(vertices[key])
        P.bm.faces.new(ring).material_index = mat
    P._tag(vertices.values(), bone)
    gem((side*.20,-.080,.96), .055, bone)


def build_scrivener() -> None:
    ellipsoid((0,-.06,.72),(.32,.43,.24),DARK,'body')
    ellipsoid((0,-.10,.84),(.30,.37,.14),BRASS,'body')
    ellipsoid((0,.38,.83),(.19,.20,.20),DARK,'body')
    ellipsoid((0,.43,.90),(.17,.18,.12),BRASS,'body')
    P.disc((0,.556,.84),(0,1,0),.11,.045,DARK,'body')
    P.disc((0,.585,.84),(0,1,0),.075,.035,GLOW,'body')
    for s in (-1,1):
        rod((s*.03,.58,.91),(s*.14,.53,.96),.018,BRASS,'body')
    P.disc((0,.39,.67),(0,1,0),.13,.04,BRASS,'body')
    P.disc((0,.42,.67),(0,1,0),.087,.04,GLOW,'body')
    for y in (-.24,-.10,.04):
        P.ring((0,y,.73),(0,1,0),.29,.20,.018,.013,BRASS,'body',n=20)
    for s,n in [(-1,'L'),(1,'R')]:
        wing=f'wing.{n}'; nib=f'nib.{n}'
        leaded_wing(s, wing)
        rod((s*.22,.30,.72),(s*.37,.58,.51),.055,BRASS,nib,.045)
        rod((s*.37,.58,.51),(s*.43,.79,.35),.053,BRASS,nib,.036)
        nibpts=[(s*.34,.76,.39),(s*.52,.76,.39),(s*.50,1.09,.08),(s*.44,1.18,-.01),(s*.38,1.09,.08)]
        plate(nibpts,.055,IVORY,nib); border(nibpts,BRASS,nib,.012)
        rod((s*.36,.78,.39),(s*.50,.78,.39),.018,BRASS,nib)
        rod((s*.39,1.06,.10),(s*.44,1.15,.015),.009,BRASS,nib)
        rod((s*.44,.81,.35),(s*.44,1.12,.05),.009,DARK,nib)
        P.disc((s*.44,.96,.20),(0,1,0),.018,.02,DARK,nib,n=8)
        for i,y in enumerate((-.30,0,.25)):
            b=f'leg{i}.{n}'; a=(s*.26,y,.64); knee=(s*.52,y+.05,.42); foot=(s*.68,y+.12,.04)
            rod(a,knee,.045,DARK,b,.035); rod(knee,foot,.038,BRASS,b,.014); gem((knee[0],knee[1]+.03,knee[2]),.043,b)

GILT, AGED, IRON, LINER = range(8, 12)


def turned(profile: list[tuple[float, float]], mat: int, depth: float = 1, n: int = 24) -> None:
    P.loft([((0,0,z), r, r*depth, r*depth, 2) for z,r in profile], mat, 'body', n=n, sub=1, bevel=0)


def boss(c: tuple | Vector, axis: tuple | Vector, radius: float, depth: float,
         mat: int, bone: str, n: int = 12) -> None:
    # Planar caps need no inset fans on the turned fasteners.
    frame, _ = h.axis_frame(c, Vector(c)+Vector(axis))
    half = depth/2
    bevel = min(half*.48, radius*.2)
    rings = []
    for z,r in [(-half,radius-bevel),(-half+bevel,radius),(half-bevel,radius),(half,radius-bevel)]:
        ring = [P.bm.verts.new(frame @ Vector((x,y,z))) for x,y in h.superellipse(n,r,r,r,2)]
        P._tag(ring, bone)
        rings.append(ring)
    for a,b in zip(rings,rings[1:]):
        for i in range(n):
            face = P.bm.faces.new((a[i-1],a[i],b[i],b[i-1]))
            face.material_index = mat
            face.smooth = True
    for end in (rings[0],rings[-1]):
        P.bm.faces.new(end).material_index = mat


def boiler() -> None:
    turned([(.125,.105),(.155,.19),(.21,.29),(.32,.407),(.45,.472),(.58,.495),
            (.70,.487),(.815,.436),(.95,.275),(.983,.13)], DARK, .858, 32)
    for z,r,w,mat in [(.25,.338,.012,AGED),(.393,.447,.018,AGED),(.42,.465,.009,GILT),
                      (.735,.482,.023,AGED),(.76,.485,.011,GILT)]:
        P.ring((0,0,z),(0,0,1),r,r*.858,w,w,mat,'body',n=32)
    for i in range(12):
        a = i*math.pi/6
        axis = (math.sin(a),math.cos(a),-.38)
        boss((.405*axis[0],.349*axis[1],.325),axis,.031,.024,BRASS,'body',n=8)
    # The enamel shares the dome's measured profile, including its rolled lower edge.
    crown = [(.74,.497),(.78,.50),(.845,.474),(.902,.425),(.955,.353),
             (1.002,.25),(1.025,.152),(1.032,.095)]
    turned(crown, BRASS, .89, 40)
    for degrees in (55, 90, 125, 235, 270, 305):
        a = math.radians(degrees)
        stations = [((r*math.sin(a),r*.89*math.cos(a),z),.013,.013,.013,2) for z,r in crown]
        P.loft(stations, GILT, 'body', ref=(math.cos(a),-math.sin(a),0), n=6, sub=1)
    for direction in (-1,1):
        for x in (-.138,.138):
            trim = [((x,direction*(math.sqrt(r*r-x*x)*.89+.002),z),.011,.011,.011,2)
                    for z,r in crown[2:-1]]
            P.loft(trim,GILT,'body',ref=(1,0,0),n=6,sub=1)
    for x,parts in [(-.071,P),(.071,EXTRA)]:
        for direction in (-1,1):
            strips = []
            for i,(z,r) in enumerate(crown[2:-1]):
                section = []
                for dx,offset in [(-.057,-.012),(-.057,.004),(-.049,.012),(0,.013),
                                  (.049,.012),(.057,.004),(.057,-.012)]:
                    y = math.sqrt(r*r-(x+dx)**2)*.89+offset
                    height = z if i else z-.025+.023*abs(x+dx)/.13
                    section.append((x+dx,direction*y,height))
                strips.append(section)
            parts.surface(strips, ['body']*len(strips), IVORY)
    plate([(0,.446,.775),(-.037,.446,.833),(0,.446,.895),(.037,.446,.833)],.038,AGED,'body')
    plate([(0,.465,.793),(-.024,.465,.833),(0,.465,.879),(.024,.465,.833)],.014,GILT,'body')
    for side in (-1,1):
        for i in (-1,0,1):
            angle = math.radians(90+14*i)
            axis = Vector((side*math.sin(angle),math.cos(angle),0))
            c = Vector((.49*axis.x,.421*axis.y,.625))
            boss(c,axis,.047,.025,AGED,'body',n=10)
            boss(c+axis*.013,axis,.032,.021,DARK,'body',n=10)
            boss(c+axis*.025,axis,.012,.012,GILT,'body',n=6)
        for y in (-.17,.17):
            axis = Vector((side*.91, y*2, .15)).normalized()
            c = Vector((side*.458,y,.764))
            boss(c,axis,.083,.033,AGED,'body')
            boss(c+axis*.018,axis,.064,.026,GILT,'body')
            boss(c+axis*.036,axis,.047,.029,RUBY,'body')
    turned([(1.009,.126),(1.026,.167),(1.046,.165),(1.056,.134),(1.07,.13)],AGED)
    turned([(1.047,.137),(1.054,.152),(1.066,.148),(1.07,.126)],GILT)
    turned([(1.059,.109),(1.17,.107)],GLOW)
    for i in range(10):
        a = math.pi*i/5
        x,y = .114*math.sin(a), .114*math.cos(a)
        rod((x,y,1.06),(x,y,1.17),.016,AGED,'body',.013)
    turned([(1.157,.114),(1.163,.168),(1.18,.172),(1.206,.143),(1.225,.09),(1.232,.043)],BRASS)
    P.ring((0,0,1.173),(0,0,1),.168,.168,.008,.009,GILT,'body',n=24)


def firebox(s: int, bone: str) -> None:
    x = s*.172

    def arch(y: float, w: float, base: float, top: float) -> list[tuple]:
        return [(x+dx*w,y,z) for dx,z in [
            (-.79,base),(.79,base),(1,base+.03),(1,top-.071),(.86,top-.034),
            (.48,top-.009),(0,top),(-.48,top-.009),(-.86,top-.034),(-1,top-.071),(-1,base+.03)]]

    def casting(y: float, w: float, base: float, top: float, thickness: float, mat: int, joint: str) -> None:
        rims = [arch(y-thickness,w-.009,base+.008,top-.008),arch(y-thickness+.008,w,base,top),
                arch(y-.008,w,base,top),arch(y,w-.009,base+.008,top-.008)]
        P.surface(rims,[joint]*4,mat,smooth=False)

    casting(.426,.172,.412,.85,.159,AGED,'body')
    casting(.435,.15,.436,.82,.037,DARK,'body')
    for dx in (-.078,0,.078):
        socket = [(x+dx+u,.436,v) for u,v in [(-.037,.476),(.037,.476),(.037,.709),
                  (.026,.737),(0,.751),(-.026,.737),(-.037,.709)]]
        plate(socket,.012,AGED,'body')
        slot = [(x+dx+u,.44,v) for u,v in [(-.029,.49),(.029,.49),(.029,.706),
                (.021,.728),(0,.737),(-.021,.728),(-.029,.706)]]
        plate(slot,.011,GLOW,'body')
    # Heavy rebated doors with refractory tiles inside and a split-leaf casting outside.
    casting(.503,.164,.435,.829,.052,BRASS,bone)
    casting(.511,.139,.46,.801,.03,AGED,bone)
    casting(.516,.127,.474,.787,.024,IRON,bone)
    casting(.466,.134,.46,.797,.018,LINER,bone)
    for dx in (-.103,.103):
        for z in (.504,.723):
            boss((x+dx,.518,z),(0,1,0),.024,.016,AGED,bone,n=8)
            boss((x+dx,.529,z),(0,1,0),.015,.015,GILT,bone,n=8)
    rod((x,.521,.507),(x,.521,.615),.009,GILT,bone)
    for sign in (-1,1):
        path = [((x,.52,.613),.009),((x+sign*.03,.52,.672),.013),
                ((x+sign*.076,.52,.698),.016),((x+sign*.1,.52,.677),.002)]
        P.loft([(c,r,.01,.01,2) for c,r in path],GILT,bone,ref=(1,0,0),sub=2,n=6)
    plate([(x,.526,.628),(x-.032,.526,.715),(x,.526,.753),(x+.032,.526,.715)],.017,GILT,bone)
    # Fixed saddle and segmented hinge barrels bridge the jamb to the moving leaf.
    for z in (.487,.732):
        rod((s*.30,.388,z),(s*.36,.46,z),.035,AGED,'body')
    boss((s*.356,.461,.615),(0,0,1),.027,.317,DARK,'body',n=10)
    for z in (.501,.615,.729):
        boss((s*.356,.461,z),(0,0,1),.039,.077,BRASS,'body',n=10)
        for dz in (-.029,.029):
            boss((s*.356,.461,z+dz),(0,0,1),.041,.012,GILT,'body',n=8)
    brow = [(x+u,.401,z) for u,z in [(-.168,.789),(-.126,.833),(-.072,.851),(0,.86),
                                     (.072,.851),(.126,.833),(.168,.789)]]
    P.loft([(c,.019,.052,.052,2) for c in brow],GILT,'body',ref=(0,0,1),n=8,sub=2)


def mite_leg(s: int, y: float, bone: str) -> None:
    hip = Vector((s*.36,y,.403))
    knee = Vector((s*.553,y,.297))
    ankle = Vector((s*.642,y+.033,.121))
    for c,r in [(hip,.1),(knee,.081)]:
        boss(c,(0,1,0),r,.142,DARK,bone,n=12)
        for front in (-1,1):
            normal = Vector((0,front,0))
            boss(c+normal*.067, normal, r*.84,.036,AGED,bone,n=10)
            boss(c+normal*.085, normal, r*.58,.032,BRASS,bone,n=10)
            boss(c+normal*.103, normal, r*.31,.019,RUBY,bone,n=8)
    P.loft([(hip,.057,.075,.075,3),(hip.lerp(knee,.48)+Vector((0,0,.035)),.065,.073,.073,3),
            (knee,.049,.065,.065,3)],BRASS,bone,ref=(0,1,0),n=10,sub=2)
    rod(knee,ankle,.052,DARK,bone,.039)
    P.loft([(knee,.071,.071,.071,3),(knee.lerp(ankle,.28),.079,.075,.075,3),
            (knee.lerp(ankle,.73),.048,.05,.05,3)],AGED,bone,ref=(0,1,0),n=10,sub=1)
    for t,r in [(.28,.08),(.73,.055),(.95,.06)]:
        boss(knee.lerp(ankle,t),ankle-knee,r,.026,BRASS,bone,n=10)
    # Preserve the original sole datum so all skeletal and socket offsets stay fixed.
    sole = .0229605548083782
    P.loft([((s*.663,y+.055,sole),.066,.087,.087,3.5),
            ((s*.663,y+.055,.043),.069,.09,.09,3.5)],DARK,bone,sub=1,n=12,bevel=0)
    boot = [(s*.663,y+.055,.039,.065,.086), (s*.663,y+.055,.052,.066,.087),
            (s*.648,y+.041,.104,.054,.062), (*ankle,.045,.052)]
    P.surface([[(x+u,cy+v,z) for u,v in h.superellipse(12,w,d,d,3.5)]
               for x,cy,z,w,d in boot], [bone]*len(boot), BRASS)



def build_mite() -> None:
    boiler()
    for s,n in [(-1,'L'),(1,'R')]:
        firebox(s, f'shutter.{n}')
        for i,y in enumerate((-.22,.24)):
            mite_leg(s,y,f'leg{i}.{n}')


def build_auditor():
    ellipsoid((0,-.08,.77),(.30,.19,.40),DARK,'body')
    rod((0,0,.47),(0,0,1.02),.065,GLOW,'body')
    for z in (.53,.62,.71,.80,.89): P.ring((0,0,z),(0,0,1),.08,.08,.012,.009,BRASS,'body',n=12)
    for s in (-1,1):
        P.disc((s*.27,-.05,.91),(0,1,0),.15,.07,BRASS,'body',n=16)
        P.disc((s*.27,.00,.91),(0,1,0),.09,.08,DARK,'body',n=16)
    # Two hinged ledger covers and their pale page edges.
    for s,n in [(-1,'L'),(1,'R')]:
        bone=f'cover.{n}';
        for j in range(3):
            page=[(s*.035,.095+j*.012,.94+j*.025),(s*(.25+j*.02),.095+j*.012,1.02+j*.035),(s*(.31+j*.015),.095+j*.012,1.00+j*.035),(s*.035,.095+j*.012,.90+j*.025)]
            plate(page,.009,IVORY,bone)
        p=[(s*.035,.13,.53),(s*.34,.13,.49),(s*.37,.13,1.00),(s*.035,.13,.92)]
        plate(p,.06,DARK,bone); border(p,BRASS,bone,.022)
        rod((s*.10,.18,.57),(s*.29,.18,.88),.009,BRASS,bone)
        for z in (.62,.70,.78):
            rod((s*.10,.175,z),(s*.23,.175,z+.025),.006,IVORY,bone)
        gem((s*.31,.18,.55),.035,bone); gem((s*.32,.18,.94),.035,bone)
    rod((0,-.01,1.0),(0,0,1.32),.045,BRASS,'body')
    mask=[(-.13,.10,1.39),(0,.16,1.19),(.13,.10,1.39),(.11,.10,1.56),(0,.10,1.64),(-.11,.10,1.56)]
    plate(mask,.08,IVORY,'body'); border(mask,BRASS,'body',.015)
    for s in (-1,1):
        rod((s*.12,.0,1.27),(s*.31,0,1.36),.04,BRASS,'body')
        rod((s*.31,0,1.36),(s*.39,0,1.62),.04,BRASS,'body')
        rod((s*.39,0,1.62),(s*.27,0,1.75),.035,BRASS,'body')
        gem((s*.31,.06,1.38),.045,'body')
    # Left arm ends in a large broad stamp; right arm carries a three-row abacus.
    rod((-.28,0,.94),(-.56,.02,.75),.105,BRASS,'stamp'); rod((-.56,.02,.75),(-.77,.06,.48),.085,DARK,'stamp')
    ellipsoid((-.56,.05,.75),(.12,.12,.12),BRASS,'stamp')
    P.disc((-.56,.16,.75),(0,1,0),.075,.04,DARK,'stamp',n=12)
    ellipsoid((-.77,.06,.49),(.12,.12,.10),BRASS,'stamp')
    # A stepped shoulder flares into the broad face of the press.
    p=[(-1.16,.06,.17),(-.50,.06,.17),(-.58,.06,.40),(-.67,.06,.48),(-1.00,.06,.48),(-1.08,.06,.40)]
    plate(p,.34,DARK,'stamp'); border(p,BRASS,'stamp',.045)
    sole=[(-1.19,.06,.15),(-.47,.06,.15),(-.49,.06,.22),(-1.17,.06,.22)]
    plate(sole,.38,BRASS,'stamp'); border(sole,DARK,'stamp',.018)
    inset=[(-1.08,.25,.25),(-.58,.25,.25),(-.62,.25,.39),(-1.04,.25,.39)]
    border(inset,BRASS,'stamp',.015)
    for x in (-1.01,-.83,-.65): gem((x,.25,.31),.025,'stamp')
    rod((.28,0,.94),(.56,.02,.72),.095,BRASS,'abacus')
    frame=[(.60,.08,.42),(1.00,.08,.42),(1.00,.08,.92),(.60,.08,.92)]
    border(frame,BRASS,'abacus',.024)
    for i in range(3):
        z=.52+i*.14; rod((.63,.09,z),(.97,.09,z),.012,BRASS,'abacus')
        ellipsoid((.71+(i%2)*.14,.10,z),(.04,.045,.045),RUBY,f'bead.{i}')

{'glasswing-scrivener':build_scrivener,'furnace-mite':build_mite,'null-crown-auditor':build_auditor}[ID]()
# Lower the suspended elite and its raised stamp within the seated camera.
model_scale=.84 if ID=='null-crown-auditor' else 1
if model_scale!=1:
    for v in P.bm.verts: v.co*=model_scale
    BONES=[(name,parent,tuple(v*model_scale for v in a),tuple(v*model_scale for v in b)) if name!='root' else (name,parent,a,b) for name,parent,a,b in BONES]
# Put the lowest authored point on the floor while keeping the ledger body suspended.
z_offset=min(v.co.z for v in P.bm.verts)
if ID == 'furnace-mite':
    assert math.isclose(z_offset, .0229605548083782, abs_tol=1e-8), z_offset
for v in P.bm.verts: v.co.z-=z_offset
if EXTRA:
    for v in EXTRA.bm.verts: v.co.z-=z_offset
BONES=[(name,parent,(a[0],a[1],a[2]-z_offset),(b[0],b[1],b[2]-z_offset)) if name!='root' else (name,parent,a,b) for name,parent,a,b in BONES]
h.BONES=BONES
# Assemble rigid-weighted islands into one skinned mesh.
bmesh.ops.recalc_face_normals(P.bm, faces=P.bm.faces[:])
bmesh.ops.triangulate(P.bm, faces=P.bm.faces[:], quad_method='FIXED', ngon_method='EAR_CLIP')
color=P.bm.loops.layers.float_color.new('tint')
shades={DARK:(.075,.051,.038,1),RUBY:(.36,.015,.035,1),BLUE:(.08,.18,.34,1), WING_RED:(.42,.025,.04,1),WING_BLUE:(.10,.24,.48,1)}
remap={BRASS:0,DARK:1,RUBY:1,GLOW:2,IVORY:3,BLUE:1,WING_RED:3,WING_BLUE:3}
if ID=='glasswing-scrivener':
    remap[IVORY]=3; shades[IVORY]=(.65,.80,.92,1)
if ID == 'furnace-mite':
    from mathutils.bvhtree import BVHTree

    shades.update({
        BRASS:(.60,.292,.072,1), GILT:(.91,.542,.153,1), AGED:(.32,.125,.043,1),
        DARK:(.057,.036,.029,1), IRON:(.109,.071,.047,1), LINER:(.56,.404,.223,1),
    })
    remap.update({GILT:0, AGED:0, IRON:1, LINER:1})
    P.bm.normal_update()
    metal_tree = BVHTree.FromBMesh(P.bm)
    rays = []
    for i in range(24):
        z = (i+.5)/12 - 1
        radius = math.sqrt(1-z*z)
        rays.append(Vector((math.cos(i*2.39996)*radius, math.sin(i*2.39996)*radius, z)))
    patina = {}
    for v in P.bm.verts:
        x,y,z = v.co
        origin = v.co + v.normal*.001
        shadow = 0
        for ray in rays:
            weight = v.normal.dot(ray)
            if weight > 0:
                dist = metal_tree.ray_cast(origin,ray,.075)[3]
                if dist is not None:
                    shadow += weight * (1-dist/.075)
        grain = .055*math.sin(37*x+15*y-24*z) + .044*math.sin(81*z-66*x+57*y)
        patina[v] = max(.35, .975+grain-shadow*.11)
for face in P.bm.faces:
    mat = face.material_index
    rgba = shades.get(mat,(1,1,1,1))
    for loop in face.loops:
        if ID == 'furnace-mite' and mat not in (GLOW,IVORY):
            gain = patina[loop.vert]
            loop[color] = (*[min(1,c*gain) for c in rgba[:3]],1)
        elif mat in (WING_RED,WING_BLUE):
            x,y,z = loop.vert.co
            gain = .95 + .18*math.sin(19*abs(x)+11*z) + .10*math.sin(47*z-31*abs(x))
            loop[color] = (*[c*gain for c in rgba[:3]],1)
        else:
            loop[color] = rgba
    face.material_index = remap[mat]
me=bpy.data.meshes.new(ID+'-mesh'); P.bm.to_mesh(me); P.bm.free()
me.color_attributes.active_color_name='tint'; me.color_attributes.render_color_index=me.color_attributes.active_color_index
bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
scene=bpy.context.scene; scene.render.fps=30
arm=h.build_armature(bpy,scene,ID)
body=bpy.data.objects.new(ID+'-body',me); scene.collection.objects.link(body)
for name in h.BONE_NAMES: body.vertex_groups.new(name=name)
body.parent=arm; body.modifiers.new('armature','ARMATURE').object=arm
extra_obj=None
if EXTRA:
    bmesh.ops.recalc_face_normals(EXTRA.bm,faces=EXTRA.bm.faces[:]); bmesh.ops.triangulate(EXTRA.bm,faces=EXTRA.bm.faces[:])
    for face in EXTRA.bm.faces: face.material_index=0
    extra_mesh=bpy.data.meshes.new('furnace-mark-extra'); EXTRA.bm.to_mesh(extra_mesh); EXTRA.bm.free()
    extra_obj=bpy.data.objects.new('furnace-mark-extra',extra_mesh); scene.collection.objects.link(extra_obj)
    for name in h.BONE_NAMES: extra_obj.vertex_groups.new(name=name)
    extra_obj.parent=arm; extra_obj.modifiers.new('armature','ARMATURE').object=arm
colors=[((.64,.39,.12,1),.32,.8),((1,1,1,1),.44,.65),((1,.22,.012,1),.38,.1),(((1,1,1,1) if ID=='glasswing-scrivener' else (.8,.68,.48,1)),.35,.25)]
for name,(rgba,rough,metal) in zip(MATS,colors):
    m=bpy.data.materials.new(name); m.diffuse_color=rgba; m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF'); bs.inputs['Base Color'].default_value=rgba;
    if name in ('foundry-dark','foundry-glass') or (ID == 'furnace-mite' and name == 'foundry-brass'):
        attr=m.node_tree.nodes.new('ShaderNodeVertexColor'); attr.layer_name='tint'; m.node_tree.links.new(attr.outputs['Color'],bs.inputs['Base Color'])
    bs.inputs['Roughness'].default_value=rough; bs.inputs['Metallic'].default_value=metal
    if name=='foundry-glass':
        bs.inputs['Alpha'].default_value=.68; bs.inputs['Metallic'].default_value=0; bs.inputs['Roughness'].default_value=.25
        m.surface_render_method='DITHERED'
    if name=='foundry-glow': bs.inputs['Emission Color'].default_value=rgba; bs.inputs['Emission Strength'].default_value=.8
    me.materials.append(m)
    if extra_obj and name=='foundry-mark': extra_obj.data.materials.append(m)

# Static held intent poses are explicit, individually selectable clips. Each pose starts at rest and
# transitions to its held tell, so the caller can clamp it until the enemy acts.
if ID=='glasswing-scrivener':
    tells={'intent-inscribe':{'nib.R':(30,0,-25)},'intent-cross-out':{'nib.L':(0,-45,0),'nib.R':(0,45,0)},'intent-proof':{'wing.L':(0,0,0),'wing.R':(0,0,0)}}
elif ID=='furnace-mite':
    tells={'intent-double-spark':{'shutter.L':(0,0,75),'shutter.R':(0,0,-75)},'intent-stoke':{'shutter.R':(0,0,-75)},'intent-clink':{'leg0.L':(0,0,18),'leg0.R':(0,0,-18),'leg1.L':(0,0,18),'leg1.R':(0,0,-18)}}
else:
    tells={'intent-tally':{'bead.0':(0,25,0),'bead.1':(0,-25,0)},'intent-reconcile':{'stamp':(0,130,0),'cover.L':(0,0,35),'cover.R':(0,0,-35)},'intent-levy':{'stamp':(0,145,0)}}
clips={'idle':(2,'repeat',{}),'attack':(1,'once',{'impact':.6}),'hit':(.5,'once',{}),'death':(1.5,'once',{'down':1.2}),'frozen':(1,'repeat',{})}
clips.update({name:(.6,'once',{}) for name in tells})
if ID=='null-crown-auditor': clips['action-levy']=(1,'once',{'impact':.6})
arm.animation_data_create(); actions={}
for name,(duration,loop,events) in clips.items():
    act=bpy.data.actions.new(name); act.use_fake_user=True; arm.animation_data.action=act
    for frame in ((0,9,18,30) if name in ('attack','action-levy') else (0,3,9,18) if name=='intent-cross-out' else (0, round(duration*30/2), round(duration*30))):
        for pb in arm.pose.bones:
            if pb.name=='root': continue
            pose={}
            if name in tells and frame>0 and (name!='intent-cross-out' or frame>=9): pose=tells[name]
            elif name=='attack' and frame in (9,18):
                if ID=='glasswing-scrivener': pose={'nib.R':((8 if frame==9 else 20),0,0)}
                elif ID=='furnace-mite': pose={'body':(4,0,0),'shutter.L':(0,0,35 if frame==9 else 110),'shutter.R':(0,0,-35 if frame==9 else -110)}
                else: pose={'bead.0':(0,0,0),'bead.1':(0,0,0)}
            elif name=='action-levy' and frame in (0,9,30): pose={'stamp':(0,45 if frame==30 else 145,0)}
            elif name=='hit' and frame==round(duration*30/2):
                pose=({'nib.L':(0,0,-12),'nib.R':(0,0,12)} if ID=='glasswing-scrivener' else {'shutter.L':(0,0,12),'shutter.R':(0,0,-12)} if ID=='furnace-mite' else {'cover.L':(0,0,12),'cover.R':(0,0,-12)})
            elif name=='death' and frame>0:
                pitch=65 if frame==round(duration*30/2) else 90
                pose={'body':((0,pitch,0) if ID=='glasswing-scrivener' else (pitch,0,0))}
                if ID=='glasswing-scrivener':
                    for bone in h.BONE_NAMES:
                        if bone.startswith(('wing.','nib.','leg')): pose[bone]=(0,-pitch,0)
            elif name=='idle' and frame==round(duration*30/2): pose={'body':(0,0,2)}
            angles=pose.get(pb.name,(0,0,0)); rot=Euler(tuple(math.radians(a) for a in angles),'XYZ').to_quaternion()
            basis=pb.bone.matrix_local.to_quaternion(); pb.rotation_mode='QUATERNION'; pb.rotation_quaternion=basis.inverted() @ rot @ basis
            pb.keyframe_insert(data_path='rotation_quaternion',frame=frame)
            if ID=='glasswing-scrivener' and pb.name.startswith(('wing.','nib.','leg')):
                factor=(.72 if frame==round(duration*30/2) else .42) if name=='death' and frame>0 else 1
                pb.scale=(factor,factor,factor); pb.keyframe_insert(data_path='scale',frame=frame)
            if pb.name.startswith('wing.') or pb.name.startswith('nib.'):
                shift=Vector((0,0,0))
                if name=='attack' and frame==18 and pb.name=='nib.R':
                    shift=Vector((0,.36,-.08))
                elif frame>0 and name=='intent-proof' and pb.name.startswith('wing.'):
                    shift=Vector((.45 if pb.name.endswith('L') else -.45,.68,-.75))
                elif frame>0 and name=='intent-cross-out' and pb.name.startswith('nib.'):
                    shift=Vector((0,0,.12))
                pb.location=basis.inverted() @ shift; pb.keyframe_insert(data_path='location',frame=frame)
            if pb.name.startswith('bead.'):
                shift=.10 if ((name=='intent-tally' and frame>0) or (name=='attack' and frame in (9,18))) and pb.name in ('bead.0','bead.1') else 0
                pb.location=basis.inverted() @ Vector((shift,0,0)); pb.keyframe_insert(data_path='location',frame=frame)
            if pb.name=='body' and ID=='furnace-mite' and name=='attack':
                lift=.025 if frame in (9,18) else 0
                pb.location=basis.inverted() @ Vector((0,0,lift)); pb.keyframe_insert(data_path='location',frame=frame)
            if pb.name.startswith('shutter.'):
                shift=Vector((0,.12 if name=='attack' and frame==18 else 0,0))
                pb.location=basis.inverted() @ shift; pb.keyframe_insert(data_path='location',frame=frame)
            if pb.name=='stamp':
                shift=Vector((0,0,0))
                pb.location=basis.inverted() @ shift; pb.keyframe_insert(data_path='location',frame=frame)
    actions[name]=act
# Keep the collapsed mesh above the floor and settle its final pose onto it.
arm.animation_data.action=actions['death']
body_pose=arm.pose.bones['body']; basis=body_pose.bone.matrix_local.to_quaternion()
for frame in range(1,46):
    scene.frame_set(frame); body_pose.location=(0,0,0); bpy.context.view_layer.update()
    evaluated=body.evaluated_get(bpy.context.evaluated_depsgraph_get()); temp=evaluated.to_mesh()
    zmin=min((evaluated.matrix_world @ v.co).z for v in temp.vertices); evaluated.to_mesh_clear()
    correction=max(-zmin,0)
    if frame>30 and zmin>0: correction=-zmin*((frame-30)/15)
    body_pose.location=basis.inverted() @ Vector((0,0,correction)); body_pose.keyframe_insert(data_path='location',frame=frame)
arm.animation_data.action=None
for pb in arm.pose.bones: pb.rotation_quaternion=(1,0,0,0); pb.location=(0,0,0); pb.scale=(1,1,1)
socket_positions={'socket-hit':(0,0,.7),'socket-eye':(0,.35,.85),'socket-weapon':((-.8,.1,.35) if ID=='null-crown-auditor' else (0,.55,.6))}
socket_positions={name:(pos[0]*model_scale,pos[1]*model_scale,pos[2]*model_scale-z_offset) for name,pos in socket_positions.items()}
sockets=[]
for name,pos in socket_positions.items():
    o=bpy.data.objects.new(name,None); scene.collection.objects.link(o); o.parent=arm; o.parent_type='BONE'; o.parent_bone='body'; bpy.context.view_layer.update(); o.matrix_world=Matrix.Translation(pos); sockets.append(o)
bpy.context.view_layer.update()
staged=OUT/(ID+'.glb')
h.export_glb(bpy,[arm,body,*([extra_obj] if extra_obj else []),*sockets],arm,staged)
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/(ID+'.blend')))
# Verify the actual exported bytes with the existing parser and Blender's importer.
g,acc,_=h.parse_glb(staged.read_bytes()); names=[n.get('name','') for n in g['nodes']]; skins=g.get('skins',[])
assert len(skins)==1 and len(skins[0]['joints'])==len(BONES)
assert all(name in names for name in socket_positions)
assert {a['name'] for a in g.get('animations',[])}==set(clips)
import numpy as np
prims=[p for mesh in g['meshes'] for p in mesh['primitives']]
triangles=sum(g['accessors'][p['indices']]['count']//3 for p in prims)
positions=np.concatenate([acc(p['attributes']['POSITION']) for p in prims])
for p in prims:
    weights=acc(p['attributes']['WEIGHTS_0']); assert np.allclose(weights.sum(axis=1),1,atol=.002)
assert triangles < 25000 and len(g.get('materials',[]))<=4, triangles
assert np.isfinite(positions).all() and np.isfinite(acc(skins[0]['inverseBindMatrices'])).all()
root_index=names.index('root'); measured_clips={}
for animation in g['animations']:
    times=[acc(sampler['input']) for sampler in animation['samplers']]
    duration=max(float(t.max()) for t in times); start=min(float(t.min()) for t in times)
    assert abs(duration-clips[animation['name']][0])<.05 and abs(start)<.001
    for channel in animation['channels']:
        if channel['target']['node']==root_index:
            values=acc(animation['samplers'][channel['sampler']]['output'])
            assert np.allclose(values,values[0],atol=1e-5)
    measured_clips[animation['name']]={'start':start,'duration':duration,'channels':len(animation['channels'])}


def check_wing_contacts() -> dict:
    """Rigid weighting preserves these exported contacts throughout every animation."""
    from mathutils.bvhtree import BVHTree

    contacts = {}
    for bone, paths in wing_leads.items():
        joint = skins[0]['joints'].index(names.index(bone))
        meshes = {}
        for prim in prims:
            mat = g['materials'][prim['material']]['name']
            if mat not in ('foundry-glass', 'foundry-brass'):
                continue
            attr = prim['attributes']
            coords = acc(attr['POSITION'])
            selected = (acc(attr['JOINTS_0'])[:, 0] == joint) & (acc(attr['WEIGHTS_0'])[:, 0] == 1)
            faces = acc(prim['indices']).reshape((-1,3))
            tris = faces[selected[faces].all(axis=1)]
            assert len(tris) > 0
            meshes[mat] = BVHTree.FromPolygons(coords.tolist(), tris.tolist(), all_triangles=True)
            if mat == 'foundry-brass':
                x, height, depth = coords[selected].T
                # The root's jewel bezel seats proud of the pane.
                lead = np.hypot(np.abs(x)-.20, height+z_offset-.96) > .06
                deviation = np.abs(depth-.08-(np.abs(x)-.17)*.095) / math.hypot(1,.095)
                outer = float(deviation[lead].max())
                assert outer <= .01501, (bone,outer)
        samples = [a.lerp(b, i/4) for path in paths for a,b in zip(path,path[1:]) for i in range(5)]
        points = [(v.x, v.z-z_offset, -v.y) for v in samples]
        glass = max(meshes['foundry-glass'].find_nearest(p)[3] for p in points)
        brass = max(meshes['foundry-brass'].find_nearest(p)[3] for p in points)
        assert glass < 1e-5 and brass < .0151, (bone, glass, brass)
        contacts[bone] = {'samples':len(points), 'maxCentreToPaneMetres':glass,
                          'maxCentreToBrassSurfaceMetres':brass, 'maxLeadToPlaneMetres':outer, 'rigidJoint':bone}
    return contacts


reimport=h.blender_reimport(bpy,staged)
assert reimport['bones']==len(BONES) and {name.rsplit('.',1)[0] for name in reimport['actions']}==set(clips)
manifest={'id':ID,'version':1,'glb':ID+'.glb','frame':{'units':'m','up':'+Y','forward':'-Z','origin':'floor'},'root':ID,'mesh':ID+'-body',
 'bounds':{'min':positions.min(axis=0).round(4).tolist(),'max':positions.max(axis=0).round(4).tolist()},
 'skeleton':{'root':'root','bones':len(BONES),'joints':h.BONE_NAMES,'maxInfluences':1},'rootMotion':'code-owned; root joint fixed',
 'clips':{n:{'duration':d,'loop':l,'events':e,**({'held':True} if n=='frozen' else {})} for n,(d,l,e) in clips.items() if not n.startswith(('intent-','action-'))},
 'intentClips':{n.removeprefix('intent-'):n for n in tells},
 **({'actionClips':{'levy':'action-levy'}} if ID=='null-crown-auditor' else {}),
 'sockets':{n:{'bone':'body','parent':'body','position':[p[0],p[2],-p[1]]} for n,p in socket_positions.items()},
 'emissive':{'material':'foundry-glow','color':'#F3BE65','intensity':.8,'nodes':['socket-hit']},
 'materialSlots':{n:{'set':None,'factorOnly':True,**({'emissive':True} if n=='foundry-glow' else {})} for n in MATS},
 'budget':{'tris':triangles,'materials':len(MATS),'bones':len(BONES),'influences':1}}
(OUT/(ID+'.manifest.json')).write_text(json.dumps(manifest,indent=2)+'\n')
sha=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
report={'concept':str((REPO/'assets-source/concepts/foundry'/f'{CONCEPT}.png').relative_to(REPO)),'conceptSha256':sha(REPO/'assets-source/concepts/foundry'/f'{CONCEPT}.png'),
 'conceptApproval':'Paul, 2026-11-18','author':'Codex Blender author','blender':bpy.app.version_string,'generator':'scripts/assets/build-foundry-enemies.py',
 'maxInfluences':int(max((acc(p['attributes']['WEIGHTS_0']) > 1e-6).sum(axis=1).max() for p in prims)),'maxWeightSumError':float(max(np.abs(acc(p['attributes']['WEIGHTS_0']).sum(axis=1)-1).max() for p in prims)),'unweightedVertices':int(sum((acc(p['attributes']['WEIGHTS_0']).sum(axis=1)<1e-6).sum() for p in prims)),
 'glbSha256':sha(staged),'blendSha256':sha(OUT/(ID+'.blend')),'generatorSha256':sha(Path(__file__)),'triangles':triangles,'bones':len(BONES),'measuredClips':measured_clips,'reimport':reimport,'visualApproval':'pending','independentReview':'pending','gameplayLifecycle':'pending'}
if wing_leads:
    report['wingContacts'] = check_wing_contacts()
assert not g.get('images') and len(BONES) <= 40
assert report['maxInfluences'] == 1 and not report['unweightedVertices']
checks = ['skin weights', 'finite bind matrices and vertex positions', 'one skin', 'budget',
          'clip inventory and durations', 'fixed root', 'Blender glTF reimport']
if wing_leads:
    checks.append('exported brass centre lines on glass, both rigidly weighted to the same wing')
reimport_report = {
    'pass': True, 'glb_sha256': report['glbSha256'], 'max_influences': report['maxInfluences'],
    'unweighted_vertices': report['unweightedVertices'], 'max_weight_sum_error': report['maxWeightSumError'],
    'triangles': triangles, 'bone_count': len(BONES), 'clips': measured_clips, 'blender_reimport': reimport,
    'checks': checks, 'notChecked': ['sampled reimported floor clearance', 'action metrics at gameplay impact',
                                     'visual acceptance', 'actual gameplay lifecycle'],
}
(OUT/'reimport.json').write_text(json.dumps(reimport_report, indent=2)+'\n')
(OUT/'provenance.json').write_text(json.dumps(report,indent=2)+'\n')
print('FOUNDRY_RESULT',json.dumps(report))
