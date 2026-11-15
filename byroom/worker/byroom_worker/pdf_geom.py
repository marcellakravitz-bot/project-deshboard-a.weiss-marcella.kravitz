"""Room boundaries from the linework of a PDF sheet (15.11.26).

A PDF exported or printed from a DWG keeps every line as a vector, but usually without layers. Walls are thin
double lines, so walls cannot be told by thickness; what works (measured on Roche floor 8, AR_02_08: 41 of 49
rooms closed with the right area) is:
  * dark strokes only — dimensions and notes are blue, revision clouds red / magenta, hatch is grey;
  * long strokes only — furniture, the frame around a room tag, text drawn as lines and hatch are short;
then the same closing as the DXF walls (rooms.candidates) at radii in PDF points. Areas are kept in pt²; the
cross-check turns them into m² with the sheet's scale (printed "1:50", or found from the rooms' areas) and keeps
a boundary only when it matches the area printed for that room on any sheet of the set.
"""
import math
import re
from collections import Counter

from shapely.geometry import LineString

from . import rooms

PDF_RADII = (10, 18, 26, 34, 44, 56)          # PDF points; a door of 90 cm at 1:50 is ~51 pt
MAX_STROKES = 250_000                          # a sheet with more is not worth closing (pure hatch)
SCALES = (20, 25, 50, 75, 100, 200)


def _skip_colour(c):
    if c is None:
        return True
    r, g, b = (list(c) + [0, 0, 0])[:3]
    if b > 0.6 and r < 0.4:                    # blue: dimensions, notes
        return True
    if r > 0.6 and b > 0.6 and g < 0.4:        # magenta
        return True
    if r > 0.6 and g < 0.4 and b < 0.4:        # red: revision clouds
        return True
    return False


def _strokes(page, box=None):
    """[(points, darkness, length)] of every stroked path on the page, in the page's visual (rotated) frame."""
    M = page.rotation_matrix
    out = []
    for dr in page.get_drawings():
        c = dr.get("color")
        if _skip_colour(c):
            continue
        dark = max((list(c) + [0, 0, 0])[:3])
        for it in dr["items"]:
            k = it[0]
            if k == "l":
                pts = [it[1], it[2]]
            elif k == "re":
                r = it[1]
                pts = [r.tl, r.tr, r.br, r.bl, r.tl]
            elif k == "qu":
                q = it[1]
                pts = [q.ul, q.ur, q.lr, q.ll, q.ul]
            elif k == "c":
                pts = [it[1], it[2], it[3], it[4]]   # a curve: its control polygon is close enough to close a room
            else:
                continue
            pts = [(p * M) for p in pts]
            pts = [(p.x, p.y) for p in pts]
            if box and not any(box[0] <= x <= box[2] and box[1] <= y <= box[3] for x, y in pts):
                continue
            ln = sum(math.dist(pts[i], pts[i + 1]) for i in range(len(pts) - 1))
            if ln > 0:
                out.append((pts, dark, ln))
    return out


def scale_hint(page):
    """The scale printed on the sheet ("1:50", "1/50"), the most frequent one, or None."""
    found = Counter(int(m) for m in re.findall(r"\b1\s*[:/]\s*(\d{2,3})\b", page.get_text() or "") if int(m) in SCALES)
    return found.most_common(1)[0][0] if found else None


def candidates(path, page_no, tags, box=None):
    """tags: the sheet's room tags [{room, x, y}] -> {"cands", "groups", "scale_hint", "strokes"} with areas in pt²."""
    import pymupdf as fitz
    doc = fitz.open(path)
    page = doc[page_no - 1]
    pad = 300
    b = None
    if box:
        b = (box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad)
    elif tags:
        xs, ys = [t["x"] for t in tags], [t["y"] for t in tags]
        b = (min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad)
    st = _strokes(page, b)
    hint = scale_hint(page)
    if not st or len(st) > MAX_STROKES or not tags:
        return {"cands": {}, "groups": [], "scale_hint": hint, "strokes": len(st)}
    line = lambda pts: LineString(pts)
    variants = {
        "D40": ([line(p) for p, d, ln in st if d < 0.35 and ln >= 40], True, False),
        "D20": ([line(p) for p, d, ln in st if d < 0.35 and ln >= 20], True, True),
        "M40": ([line(p) for p, d, ln in st if d < 0.6 and ln >= 40], True, True),
    }
    variants = {k: v for k, v in variants.items() if v[0]}
    tg = [{"room": t["room"], "anchor": (t["x"], t["y"]), "number_pos": (t["x"], t["y"])} for t in tags]
    cands, groups = rooms.candidates(variants, tg, PDF_RADII, area_k=1.0, buf=0.6, simplify=1.0, per_tag=6)
    return {"cands": cands, "groups": groups, "scale_hint": hint, "strokes": len(st)}


def pt2_to_m2(scale):
    """One pt² on the sheet, in m², at 1:scale."""
    return (25.4 / 72 * scale / 1000) ** 2


def best_scale(cands, area_of_room, hint=None):
    """The scale under which most rooms match their printed area; the printed scale first on a tie."""
    best = (0, hint or 50)
    for s in ([hint] if hint else []) + [x for x in SCALES if x != hint]:
        k = pt2_to_m2(s)
        n = 0
        for room, cs in cands.items():
            A = area_of_room(room)
            if A is not None and any(rooms.grade(A, c["a"] * k) == "match" for c in cs):
                n += 1
        if n > best[0]:
            best = (n, s)
    return best[1], best[0]
