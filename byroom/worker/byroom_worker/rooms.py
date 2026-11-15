"""Rebuild room boundaries from wall linework and check each one against the area printed in its tag.

Walls are separate lines with gaps at doors. The linework is thickened and morphologically closed
(grow by R, shrink by R): gaps narrower than 2R close, rooms survive. Several R are tried per room and the
boundary is kept only when its area agrees with the tag. A boundary that does not agree is never used as if
it were right: it is graded "near" (shown as estimated) or dropped.

15.11.26 — in two steps, so the area may come from another sheet of the set:
  candidates()  every distinct face that holds each tag (per linework variant and R), and the walled areas that
                hold two tags or more ("open space": rooms divided by partitions or not at all);
  resolve()     grades them against the room's area — its own tag's, or (in the cross-check) another sheet's.
Linework variants: with / without the linked models, and with / without the partitions (Q-CASE). A partition
closes a booth only when the booth's area then matches; otherwise the walled area holding several rooms is
proposed as one "Open Space", checked by the sum of its rooms' areas.
"""
from shapely import STRtree
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

from .dxf_reader import WALL_LAYERS, BOUNDARY_EXTRA_LAYERS, PARTITION_LAYERS

RADII = (10, 30, 50, 70, 90, 120)
GROUP_TOL = 0.12          # an open space matches when its area is within 12% of the sum of its rooms' areas
GROUP_MAX_M2 = 150.0      # an open space whose rooms' areas are not all known is proposed only up to this size
NO_AREA_MAX_M2 = 60.0     # a room with no area anywhere: its own face is proposed (estimated) only up to this size


def grade(tag_area, geom_area):
    if geom_area is None or tag_area is None:
        return "none"
    d = abs(geom_area - tag_area)
    if d <= max(1.0, 0.07 * tag_area):     # Revit prints whole m2
        return "match"
    if d <= 0.25 * tag_area:
        return "near"
    return "wrong"


def _faces(lines, R, buf=2.0):
    walls = unary_union([g.buffer(buf, cap_style=2) for g in lines])
    closed = walls.buffer(R, join_style=2).buffer(-R, join_style=2)
    polys = closed.geoms if hasattr(closed, "geoms") else [closed]
    return [Polygon(ring) for p in polys for ring in p.interiors]


def boundary_lines(d, with_links=True, with_partitions=False):
    lines = []
    for L, segs in d["segments"].items():
        if L in WALL_LAYERS or (with_links and L in BOUNDARY_EXTRA_LAYERS) or (with_partitions and L in PARTITION_LAYERS):
            lines += [LineString([(s[0], s[1]), (s[2], s[3])]) for s in segs if (s[0], s[1]) != (s[2], s[3])]
    for ring in d["wall_fill"]:
        if len(ring) >= 2:
            lines.append(LineString(list(ring) + [ring[0]]))
    return lines


def dxf_variants(d):
    """{name: (lines, links, partitions)} — L = with linked models, W = walls only, P = with partitions."""
    out = {}
    has_links = any(L in BOUNDARY_EXTRA_LAYERS for L in d["segments"])
    has_parts = any(L in PARTITION_LAYERS for L in d["segments"])
    for links in (True, False):
        if not links and not has_links:
            continue
        for parts in (False, True):
            if parts and not has_parts:
                continue
            lines = boundary_lines(d, links, parts)
            if lines:
                out[("L" if links else "W") + ("P" if parts else "")] = (lines, links, parts)
    return out


def _ring(poly, simplify):
    p = poly.simplify(simplify)
    return [[round(x, 1), round(y, 1)] for x, y in p.exterior.coords]


def candidates(variants, tags, radii=RADII, area_k=1e-4, buf=2.0, simplify=1.0, per_tag=10):
    """variants: {name: (lines, links, partitions)}; tags: [{room, anchor, number_pos}]; area_k: drawing units² -> m².
    Returns (cands {room: [{a, R, v, links, parts, via, poly}]}, groups [{rooms, a, R, v, links, poly}])."""
    cands = {t["room"]: [] for t in tags}
    seen = {t["room"]: set() for t in tags}
    groups, gseen = [], set()
    for v, (lines, links, parts) in variants.items():
        for R in radii:
            faces = _faces(lines, R, buf)
            if not faces:
                continue
            tree = STRtree(faces)
            holder = {}
            for t in tags:
                for via, p in (("anchor", t["anchor"]), ("number", t["number_pos"])):
                    pt = Point(p)
                    hit = [i for i in tree.query(pt) if faces[i].contains(pt)]
                    if not hit:
                        continue
                    i = min(hit, key=lambda k: faces[k].area)
                    if via == "anchor":
                        holder[t["room"]] = i
                    a = round(faces[i].area * area_k, 2)
                    key = (round(a, 1), parts)
                    if key in seen[t["room"]] or len(cands[t["room"]]) >= per_tag:
                        continue
                    seen[t["room"]].add(key)
                    cands[t["room"]].append({"a": a, "R": R, "v": v, "links": links, "parts": parts, "via": via,
                                             "poly": _ring(faces[i], simplify)})
            # an area holding two tags or more (with the partitions too: two booths may share one)
            by_face = {}
            for n, i in holder.items():
                by_face.setdefault(i, []).append(n)
            for i, ns in by_face.items():
                if len(ns) < 2:
                    continue
                key = tuple(sorted(ns))
                if key in gseen:
                    continue
                gseen.add(key)
                groups.append({"rooms": list(key), "a": round(faces[i].area * area_k, 2), "R": R, "v": v, "links": links,
                               "parts": parts, "poly": _ring(faces[i], simplify)})
    return cands, groups


def _none(t, best=None):
    return {"grade": "none", "geom_area": best["a"] if best else None, "R": None, "poly": None,
            "rejected_area": best["a"] if best else None}


def group_label(rooms):
    ns = sorted(rooms, key=lambda n: (len(n), n))
    return f"Open Space {ns[0]}–{ns[-1]}" if len(ns) > 1 else f"Open Space {ns[0]}"


def resolve(tags, cands, groups, area_of):
    """area_of(tag) -> m² or None. Same output as before: {room: {grade, geom_area, R, links, poly}}; a room in an
    open space also carries group (its rooms), group_label, group_sum (the rooms' areas added up)."""
    out = {}
    for t in tags:
        A = area_of(t)
        cs = [dict(c, grade=grade(A, c["a"])) for c in cands.get(t["room"], [])]
        m = [c for c in cs if c["grade"] == "match"]
        if m:
            best = min(m, key=lambda c: (abs(c["a"] - A) > 1.0, c["parts"], c["R"], not c["links"], c["via"] != "anchor"))
        elif cs and A is not None:
            best = min(cs, key=lambda c: (abs(c["a"] - A), c["parts"]))
        else:
            best = None
        if best is None or best["grade"] in ("wrong", "none"):
            out[t["room"]] = _none(t, best)
        else:
            out[t["room"]] = {"grade": best["grade"], "geom_area": best["a"], "R": best["R"], "links": best["links"], "poly": best["poly"]}

    # open spaces: walled areas holding several rooms none of which closed on its own
    free = {t["room"] for t in tags if out[t["room"]]["grade"] != "match"}
    by_no = {t["room"]: t for t in tags}
    rank = {"match": 0, "near": 1}
    judged = []
    for g in groups:
        if not set(g["rooms"]) <= free:
            continue
        areas = [area_of(by_no[n]) for n in g["rooms"] if n in by_no]
        known = [a for a in areas if a is not None]
        s = round(sum(known), 2)
        if len(known) == len(areas) and areas:
            if abs(s - g["a"]) <= max(1.0, GROUP_TOL * g["a"]):
                gr = "match"
            elif g["a"] <= 2.5 * s:
                gr = "near"
            else:
                continue
        elif s < g["a"] <= GROUP_MAX_M2:
            gr = "near"
        else:
            continue
        judged.append((rank[gr], len(g["rooms"]), g["R"], g, gr, s))
    taken = set()
    for _, _, _, g, gr, s in sorted(judged, key=lambda j: j[:3]):
        if taken & set(g["rooms"]):
            continue
        taken |= set(g["rooms"])
        for n in g["rooms"]:
            out[n] = {"grade": gr, "geom_area": g["a"], "R": g["R"], "links": g["links"], "poly": g["poly"],
                      "group": g["rooms"], "group_label": group_label(g["rooms"]), "group_sum": s}
    # a room no sheet gives an area for (toilets, storage): its own small walled face, shown as estimated —
    # never a face that also holds another room
    taken_polys = [Polygon(v["poly"]) for v in out.values() if v.get("poly") and v["grade"] == "match"]
    shared = {}
    for g in groups:
        for n in g["rooms"]:
            shared.setdefault(n, set()).add(round(g["a"], 1))
    for t in tags:
        n = t["room"]
        if out[n]["grade"] != "none" or area_of(t) is not None:
            continue
        own = [c for c in cands.get(n, []) if not c["parts"] and c["via"] == "anchor" and c["a"] <= NO_AREA_MAX_M2
               and round(c["a"], 1) not in shared.get(n, set()) and not _overlaps(c["poly"], taken_polys)]
        if own:
            c = min(own, key=lambda c: (c["R"], not c["links"]))
            out[n] = {"grade": "near", "geom_area": c["a"], "R": c["R"], "links": c["links"], "poly": c["poly"], "no_area": True}
    return out


def _overlaps(ring, polys, share=0.1):
    """Does this face cover a good part of a room that already closed (a corridor around rooms, not a room)?"""
    try:
        p = Polygon(ring)
        return any(p.intersection(q).area > share * min(p.area, q.area) for q in polys if p.intersects(q))
    except Exception:
        return True


def rebuild(d, tags, radii=RADII):
    """The boundaries of one DXF with its own tag areas (the cross-check may resolve again with other sheets')."""
    cands, groups = candidates(dxf_variants(d), tags, radii)
    return resolve(tags, cands, groups, lambda t: t["area"]), cands, groups
