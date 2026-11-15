"""Cross-check a plan set that has no usable DXF: rooms and marks read from the PDF sheets alone.

Used when no DXF of the set carries room tags (no DXF at all, or a DXF converted from a PDF, whose text is
broken into single letters). The base sheet is the one with the most room tags; every other sheet is placed on it
by the room numbers they share. Without walls there are no room boundaries: a mark belongs to the room whose tag
is nearest, and is never "certain" unless two sheets agree. The phone map is a light picture of the base sheet.
"""
import math
import re
from collections import Counter, defaultdict

from shapely.geometry import Point, Polygon

from . import align, pdf_geom, rooms

KINDS = ("FL", "FN", "CL")
PLAN_KIND = {"FL": "FL", "FN": "FN", "CL": "CL", "JOIN": "joinery", "LIGHT": "lighting", "SAN": "plumbing"}
CODE_RE = re.compile(r"^([A-Za-z]{1,4})[-.]?(\d{1,3}[A-Za-z]?)$")


def canon(code):
    return re.sub(r"[^A-Z0-9]", "", (code or "").upper())


def _prefix(code):
    m = CODE_RE.match(code or "")
    return m.group(1).upper() if m else None


class PdfFloor:
    """Rooms as points (their tags), in the base sheet's coordinates (PDF points, y down)."""

    def __init__(self, tags, box):
        self.tags = tags
        self.box = box
        pts = [(t["x"], t["y"]) for t in tags.values()]
        nn = sorted(min(math.hypot(a[0] - b[0], a[1] - b[1]) for b in pts if b is not a) for a in pts) if len(pts) > 1 else [200.0]
        self.reach = 2.2 * nn[len(nn) // 2]            # a mark further than this from every tag belongs to no room
        self.polys = {}                                 # room -> (Polygon, grade, group) once the linework closed it

    def inside(self, x, y):
        b = self.box
        return b is None or (b[0] <= x <= b[2] and b[1] <= y <= b[3])

    def place(self, x, y):
        # 15.11.26 — inside a room closed from the sheet's linework: that room
        if self.polys:
            p = Point(x, y)
            inside = [n for n, (poly, gr, grp) in self.polys.items() if poly.contains(p)]
            if len(inside) == 1:
                n = inside[0]
                return n, "certain" if self.polys[n][1] == "match" else "estimated", "בתוך גבול החדר (מקווי ה-PDF)"
            if len(inside) > 1 and len({tuple(self.polys[n][2] or [n]) for n in inside}) == 1:
                n = min(inside, key=lambda k: math.hypot(self.tags[k]["x"] - x, self.tags[k]["y"] - y) if k in self.tags else 1e9)
                return n, "estimated", "באזור פתוח (Open Space) — לפי תווית החדר הקרובה"
        d = sorted((math.hypot(t["x"] - x, t["y"] - y), n) for n, t in self.tags.items())
        if not d or d[0][0] > self.reach:
            return None, "unassigned", "רחוק מכל תווית חדר"
        if len(d) > 1 and d[1][0] < 1.25 * d[0][0] and d[1][1] != d[0][1]:
            return None, "review", f"בין החדרים {d[0][1]} ו-{d[1][1]} — אין גבולות חדרים ב-PDF"
        return d[0][1], "estimated", f"לפי תווית החדר הקרובה ({d[0][0]:.0f} נק׳) — אין גבולות חדרים ב-PDF"


def _floor_digit(pages, set_floor):
    if set_floor and str(set_floor).strip().isdigit():
        return str(int(set_floor))[-1] if len(str(int(set_floor))) == 1 else None
    firsts = Counter(t["room"][0] for p in pages for t in p.get("tags", []) if t.get("area") is not None)
    return firsts.most_common(1)[0][0] if firsts else None


def _path(ring, box):
    return "M" + " ".join(f"{round(x - box[0], 1)} {round(y - box[1], 1)}" for x, y in ring[:-1]) + "Z"


def run(files, current, set_meta, defined, item_api):
    """item_api: (current_value, same) from crosscheck, so both modes judge changes the same way."""
    current_value, same = item_api
    warnings, sources, views, items = [], [], [], []
    pdfs = [f for f in files if f["format"] == "pdf" and f["data"].get("page")]
    rvts = [f for f in files if f["format"] == "rvt"]
    dxfs = [f for f in files if f["format"] == "dxf"]
    for f in dxfs:
        warnings.append(f"{f['name']}: אין ב-DXF תוויות חדרים שאפשר לקרוא"
                        + (" — נראה שהוא הומר מ-PDF (הטקסט מפורק לאותיות). הקריאה נעשתה מקובצי ה-PDF." if f["data"].get("converted_from_pdf") else "."))
    if not pdfs:
        return None
    floor_d = _floor_digit([f["data"]["page"] for f in pdfs], (set_meta or {}).get("floor"))
    is_room = lambda n: bool(re.match(r"^\d{3}[A-Za-z]?$", n)) and (floor_d is None or n.startswith(floor_d))

    def room_tags(f):
        out = {}
        for t in f["data"]["page"].get("tags", []):
            if is_room(t["room"]) and t["room"] not in out:
                out[t["room"]] = t
        return out

    base = max(pdfs, key=lambda f: (sum(t.get("area") is not None for t in room_tags(f).values()), len(room_tags(f)), f["plan_type"] == "FL"))
    btags = room_tags(base)
    if len(btags) < 3:
        warnings.append("לא נמצאו בגיליונות מספרי חדרים של הקומה — אין על מה להצליב")
        return {"items": [], "sources": [], "views": [], "map": None, "warnings": warnings, "summary": {}}
    F = PdfFloor(btags, base["data"]["page"].get("plan_box"))
    warnings.append(f"אין DXF עם תוויות חדרים — החדרים נקראו מ-PDF ({base['name']})")

    # ---------------------------------------------------------------- place every sheet on the base sheet
    placed = {base["id"]: None}
    for f in pdfs:
        if f is base:
            continue
        nums = [{"room": t["room"], "x": t["x"], "y": t["y"]} for t in room_tags(f).values()]
        fit = align.by_numbers({n: (t["x"], t["y"]) for n, t in btags.items()}, nums, tol=8.0)
        if not fit:
            warnings.append(f"{f['name']}: לא ניתן למקם את הגיליון על גיליון הבסיס (מעט מדי מספרי חדרים משותפים)")
            continue
        placed[f["id"]] = fit
        views.append({"file_id": f["id"], "page": f["data"]["page"]["page"], "transform": fit["M"], "method": "room numbers (PDF)",
                      "fit_error": fit["fit_error_pt"], "page_size": [f["data"]["page"]["width"], f["data"]["page"]["height"]]})
    to_base = {fid: (align.invert(fit["M"]) if fit else (lambda x, y: (x, y))) for fid, fit in placed.items()}

    # ---------------------------------------------------------------- room boundaries from the linework (15.11.26)
    # every sheet closed its own rooms (pdf_geom, areas in pt²); the sheet whose rooms match their printed areas best
    # gives the boundaries, at the scale under which they match; the area may be printed on any sheet of the set
    room_area = {}
    for f in pdfs:
        for t in f["data"]["page"].get("tags", []):
            if t.get("area") is not None and is_room(t["room"]):
                room_area.setdefault(t["room"], t["area"])
    bounds, geo = {}, None
    for f in pdfs:
        g = f["data"].get("geom") or {}
        if f["id"] not in placed or not g.get("cands"):
            continue
        cands = {n: c for n, c in g["cands"].items() if is_room(n)}
        sc, n_ok = pdf_geom.best_scale(cands, room_area.get, g.get("scale_hint"))
        if geo is None or n_ok > geo[0]:
            geo = (n_ok, f, sc)
    if geo and geo[0] >= 3:
        n_ok, gf, sc = geo
        k = pdf_geom.pt2_to_m2(sc)
        g = gf["data"]["geom"]
        cands = {n: [dict(c, a=round(c["a"] * k, 2)) for c in cs] for n, cs in g["cands"].items() if is_room(n)}
        groups = [dict(x, a=round(x["a"] * k, 2)) for x in g.get("groups", []) if all(is_room(r) for r in x["rooms"])]
        res = rooms.resolve([{"room": n} for n in cands], cands, groups, lambda t: room_area.get(t["room"]))
        tr = to_base[gf["id"]]
        for n, v in res.items():
            if v.get("poly") and v["grade"] in ("match", "near"):
                ring = [list(tr(x, y)) for x, y in v["poly"]]
                bounds[n] = dict(v, poly=ring)
                try:
                    F.polys[n] = (Polygon(ring), v["grade"], v.get("group"))
                except Exception:
                    pass
        warnings.append(f"גבולות החדרים נקראו מקווי הגיליון {gf['name']} (1:{sc}) — {sum(1 for v in bounds.values() if v['grade'] == 'match')} "
                        f"חדרים בשטח מתאים, {sum(1 for v in bounds.values() if v['grade'] == 'near')} משוערים")
    elif any(f["data"].get("geom") for f in pdfs):
        warnings.append("קווי הגיליונות לא סגרו חדרים בשטח מתאים — החדרים מוצגים כנקודות")

    # ---------------------------------------------------------------- marks
    inst = []
    for f in pdfs:
        if f["id"] not in placed:
            continue
        page = f["data"]["page"]
        tr = to_base[f["id"]]
        found = []
        for c in (page.get("codes") or []) + (page.get("marks") or []):
            x, y = tr(c["x"], c["y"])
            if F.inside(x, y):
                found.append((c, x, y))
        # the sheet's own codes: the prefix that repeats on a flooring / finishes / ceiling ... sheet is that sheet's mark
        own = None
        if f["plan_type"] in PLAN_KIND:
            pc = Counter(_prefix(c["code"]) for c, _, _ in found if _prefix(c["code"]))
            if pc and pc.most_common(1)[0][1] >= 3:
                own = pc.most_common(1)[0][0]
        for c, x, y in found:
            d = defined.get(canon(c["code"]))
            if d:
                code, kind = d
            elif c["code"][:2].upper() in KINDS and re.match(r"^(FL|FN|CL)-?\d", c["code"], re.I):
                code, kind = c["code"], c["code"][:2].upper()
            elif own and _prefix(c["code"]) == own:
                code, kind = c["code"].upper(), PLAN_KIND[f["plan_type"]]
            else:
                continue
            n, conf, how = F.place(x, y)
            inst.append({"file": f, "kind": kind, "code": code, "room": n, "conf": conf, "how": how, "x": round(x, 1), "y": round(y, 1)})
    for i in inst:
        sources.append({"file_id": i["file"]["id"], "room_no": i["room"], "field": i["kind"], "value": i["code"],
                        "x": i["x"], "y": i["y"], "method": i["how"], "confidence": i["conf"]})
    kinds = sorted({i["kind"] for i in inst}, key=lambda k: (k not in KINDS, k))

    # ---------------------------------------------------------------- RVT (confirms names, never adds rooms here)
    rvt_rooms = {}
    if rvts:
        for x in rvts[-1]["data"].get("rooms", []):
            if x["room"] in btags:
                rvt_rooms[x["room"]] = x

    # ---------------------------------------------------------------- per room
    tags_by_file = {f["id"]: room_tags(f) for f in pdfs if f["id"] in placed}

    def item(no, field, proposed, status, srcs, note=None, rvt=False):
        cur = current.get(no)
        cv = current_value(cur, field)
        change = "new" if cur is None else ("same" if same(field, cv, proposed) else "changed")
        items.append({"room_no": no, "field": field, "proposed": proposed, "current": cv, "change_type": change,
                      "status": status, "rvt_verified": rvt, "sources": srcs, "note": note,
                      "decision": "unchanged" if change == "same" else "pending"})

    all_rooms = sorted(set().union(*[set(t) for t in tags_by_file.values()]),
                       key=lambda n: (int(re.match(r"\d+", n).group(0)), n))
    for no in all_rooms:
        seen = [(fid, t[no]) for fid, t in tags_by_file.items() if no in t]
        fname = {f["id"]: f["name"] for f in pdfs}
        srcs = [{"src": "PDF", "file": fname[fid], "how": "תווית חדר בגיליון"} for fid, _ in seen]
        rv = rvt_rooms.get(no)
        if rv:
            srcs.append({"src": "RVT", "file": rvts[-1]["name"], "how": f"חדר במודל ({rv['name']})"})
        item(no, "room", {"value": no}, "certain" if len(seen) >= 2 else "single", srcs,
             None if len(seen) >= 2 else "מופיע בגיליון אחד בלבד", rvt=bool(rv))
        names = [(fid, t["name"]) for fid, t in seen if t.get("name")]
        if names:
            cnt = Counter(re.sub(r"\s+", " ", n).strip().lower() for _, n in names)
            best = max(names, key=lambda p: cnt[re.sub(r"\s+", " ", p[1]).strip().lower()])[1]
            st = "certain" if len(cnt) == 1 and len(names) >= 2 else ("conflict" if len(cnt) > 1 else "estimated")
            rvt_ok = bool(rv and rv.get("name") and rv["name"].strip().lower() == best.strip().lower())
            if rvt_ok and st == "estimated":
                st = "certain"
            item(no, "name", {"value": best}, st, [{"src": "PDF", "file": fname[fid], "how": "שם בתווית החדר", "value": n} for fid, n in names],
                 None if st != "conflict" else "שמות שונים בגיליונות: " + " / ".join(sorted({n for _, n in names})), rvt=rvt_ok)
        areas = [(fid, t["area"]) for fid, t in seen if t.get("area") is not None]
        if areas:
            vals = sorted({a for _, a in areas})
            item(no, "area", {"value": vals[0]}, "certain" if len(vals) == 1 and len(areas) >= 2 else ("conflict" if len(vals) > 1 else "estimated"),
                 [{"src": "PDF", "file": fname[fid], "how": "שטח בתווית החדר", "value": a} for fid, a in areas],
                 None if len(vals) == 1 else "שטחים שונים בגיליונות: " + ", ".join(str(v) for v in vals))
        t = btags.get(no) or seen[0][1]
        bd = bounds.get(no)
        if bd:
            st = "certain" if bd["grade"] == "match" else "estimated"
            prop = {"poly": bd["poly"], "x": round(t["x"], 1), "y": round(t["y"], 1), "geom_area": bd["geom_area"]}
            if bd.get("group"):
                prop.update(group=bd["group"], group_label=bd["group_label"])
                how = f"{bd['group_label']}: שטח האזור {bd['geom_area']} מ\"ר מול {bd['group_sum']} מ\"ר — סכום תוויות החדרים שבו"
            else:
                how = f"נסגר מקווי הגיליון: {bd['geom_area']} מ\"ר מול {room_area.get(no)} מ\"ר בתווית"
            note = None if st == "certain" else ("אין שטח לחדר באף גיליון — הגבול לא נבדק מול שטח" if room_area.get(no) is None
                                                 else "שטח הגבול שונה מהתווית ב-7%–25%")
            item(no, "boundary", prop, st, [{"src": "PDF", "file": geo[1]["name"], "how": how}], note)
        else:
            item(no, "boundary", {"poly": None, "x": round(t["x"], 1), "y": round(t["y"], 1)}, "missing",
                 [{"src": "PDF", "file": base["name"], "how": "מיקום תווית החדר"}], "הקווים לא סוגרים את החדר בשטח מתאים — החדר מוצג כנקודה")
        for k in kinds:
            mine = [i for i in inst if i["room"] == no and i["kind"] == k]
            had = (current_value(current.get(no), k) or {}).get("codes") or []
            if not mine:
                if had:
                    item(no, k, {"codes": [], "alternatives": {}}, "missing", [], "אושר בעבר, ולא נמצא בגיליונות של הגרסה הזו")
                continue
            by_file = defaultdict(set)
            for i in mine:
                by_file[i["file"]["name"]].add(i["code"])
            codes = sorted({i["code"] for i in mine})
            agree = len(by_file) >= 2 and len({tuple(sorted(v)) for v in by_file.values()}) == 1
            st = "certain" if agree else ("conflict" if len(by_file) >= 2 else "estimated")
            item(no, k, {"codes": codes, "alternatives": {fn: sorted(v) for fn, v in by_file.items()}}, st,
                 [{"src": "PDF", "file": i["file"]["name"], "value": i["code"], "how": i["how"], "confidence": i["conf"]} for i in mine],
                 None if st != "conflict" else "גיליונות שונים נותנים קודים שונים")
    for no, cur in current.items():
        if cur.get("status") == "active" and no not in all_rooms:
            items.append({"room_no": no, "field": "room", "proposed": {"value": None}, "current": {"value": no}, "change_type": "removed",
                          "status": "missing", "rvt_verified": False, "sources": [], "note": "אושר בעבר, ולא נמצא באף גיליון בגרסה הזו",
                          "decision": "pending"})

    # ---------------------------------------------------------------- phone map: a picture of the base sheet + a dot per room
    pv = base["data"]["page"].get("preview")
    box = pv["bbox"] if pv else F.box or [0, 0, base["data"]["page"]["width"], base["data"]["page"]["height"]]
    fmap = {"w": round(box[2] - box[0]), "h": round(box[3] - box[1]), "walls": "", "fs": 9, "focus": 260,
            "image": pv["img"] if pv else None,
            "rooms": [{"n": n, "d": _path(bounds[n]["poly"], box) if n in bounds else None,
                       "x": round(t["x"] - box[0], 1), "y": round(t["y"] - box[1], 1)} for n, t in btags.items()]}
    unassigned = sum(1 for i in inst if not i["room"])
    if unassigned:
        warnings.append(f"{unassigned} קודים בגיליונות לא שויכו לחדר (רחוקים מכל תווית או בין שני חדרים) — הם מופיעים במקורות לבדיקה")
    summary = {"mode": "pdf", "rooms": len(all_rooms), "boundaries": dict(Counter(v["grade"] for v in bounds.values())), "items": len(items), "mark_kinds": kinds, "placed_pdfs": len(placed),
               "status": dict(Counter(i["status"] for i in items)), "changes": dict(Counter(i["change_type"] for i in items))}
    return {"items": items, "sources": sources, "views": views, "map": fmap, "warnings": warnings, "summary": summary}
