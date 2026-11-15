"""Per-file step: read one uploaded file and keep only what the cross-check needs (a small JSON).

DXF -> room tags, rebuilt boundaries, finish-code tags, leader lines, wall outline for the phone map
PDF -> room numbers and finish codes with positions on the main sheet, revision/date hints
RVT -> rooms (number, name, location), finish type marks, file information
"""
import time

from shapely.geometry import LineString
from shapely.ops import unary_union

from . import dxf_reader, pdf_geom, pdf_reader, rooms, rvt_reader
from .dxf_reader import WALL_LAYERS, PARTITION_LAYERS

MAP_LAYERS = WALL_LAYERS | {"S-STRS"} | PARTITION_LAYERS    # 15.11.26 — the partitions too: booths show on the map


def walls_outline(d):
    """One simplified outline of the walls and glazing, for the phone map (a few tens of KB)."""
    lines = [LineString([(s[0], s[1]), (s[2], s[3])]) for L, segs in d["segments"].items() if L in MAP_LAYERS
             for s in segs if (s[0], s[1]) != (s[2], s[3]) and L not in ("A-DOOR", "A-DOOR-OPNG")]
    if not lines:
        return None
    g = unary_union([l.buffer(3, cap_style=2) for l in lines]).simplify(4)
    polys = g.geoms if hasattr(g, "geoms") else [g]
    return [[[[round(x, 1), round(y, 1)] for x, y in ring.coords] for ring in [p.exterior, *p.interiors]] for p in polys]


def extract(path, fmt):
    t0 = time.time()
    if fmt == "dxf":
        d = dxf_reader.read(path)
        tags, loose = dxf_reader.room_tags(d)
        codes = dxf_reader.code_tags(d)
        hint, kinds = dxf_reader.content_hint(d)
        bounds, cands, groups = rooms.rebuild(d, tags) if tags else ({}, {}, [])
        out = {"kind": "dxf", "tags": tags, "loose_names": [{"t": f["t"], "x": f["x"], "y": f["y"]} for f in loose],
               "codes": codes, "marks": dxf_reader.mark_tags(d), "leaders": dxf_reader.leader_lines(d), "boundaries": bounds,
               # 15.11.26 — every face that holds each tag, and the walled areas holding several: the cross-check
               # grades them again with the areas of the other sheets (a tag with no area of its own)
               "cands": cands, "groups": groups,
               "walls": walls_outline(d) if tags else None, "converted_from_pdf": False,
               "content_hint": hint, "code_kinds": kinds, "integrity": d["integrity"], "warnings": d["warnings"]}
        if not tags:
            # a PDF converted to DXF: one layer, the text broken into single letters — nothing a PDF does not already say
            single = sum(1 for t in d["texts"] if len(t["t"].strip()) <= 1)
            if d["texts"] and single > 0.8 * len(d["texts"]) and len(d["layers"]) <= 2:
                out["converted_from_pdf"] = True
                out["warnings"].append("ה-DXF הזה הומר מ-PDF (הטקסט מפורק לאותיות) — אין בו מידע שאין ב-PDF; הקריאה תיעשה מקובצי ה-PDF")
            else:
                out["warnings"].append("אין תוויות חדרים ב-DXF הזה")
    elif fmt == "pdf":
        d = pdf_reader.read(path)
        hint, kinds = pdf_reader.content_hint(d)
        page = pdf_reader.main_page(d)
        out = {"kind": "pdf", "page": page, "content_hint": hint, "code_kinds": kinds,
               "integrity": d["integrity"], "warnings": d["warnings"]}
        # 15.11.26 — the sheet's linework, closed into room candidates (areas in pt²; the cross-check scales them)
        if page and page.get("tags"):
            try:
                g = pdf_geom.candidates(path, page["page"], page["tags"], page.get("plan_box"))
                out["geom"] = g
                out["integrity"]["pdf_strokes"] = g["strokes"]
            except Exception as ex:                       # the text reading stands without it
                out["warnings"].append(f"לא ניתן היה לקרוא את קווי הגיליון: {ex}")
    elif fmt == "rvt":
        d = rvt_reader.read(path)
        out = {"kind": "rvt", "rooms": d["rooms"], "finish_codes": d["finish_codes"], "info": d["info"],
               "content_hint": "MODEL", "integrity": d["integrity"], "warnings": d["warnings"]}
    else:
        raise ValueError(f"unsupported format {fmt}")
    out["integrity"]["extract_sec"] = round(time.time() - t0)
    return out
