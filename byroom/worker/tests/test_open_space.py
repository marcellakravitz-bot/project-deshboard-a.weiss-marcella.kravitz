"""Layer names of NCS Revit exports, partitions, open spaces and areas from another sheet (15.11.26)."""
from byroom_worker.dxf_reader import canon_layer
from byroom_worker import rooms


def test_canon_layer():
    assert canon_layer("A-WALL-____-MCUT") == "A-WALL"
    assert canon_layer("A-WALL-____-PATT") == "A-WALL-PATT"
    assert canon_layer("A-GLAZ-CWMG-OTLN") == "A-GLAZ-CWMG"
    assert canon_layer("A-DOOR-FRAM-OTLN") == "A-DOOR"
    assert canon_layer("A-AREA-____-IDEN") == "A-AREA-IDEN"
    assert canon_layer("Q-CASE-____-OTLN") == "PARTITION"
    assert canon_layer("A-WALL") == "A-WALL" and canon_layer("0") == "0"


def _sq(x0, y0, x1, y1):
    return [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]


def test_open_space_by_sum_of_areas():
    tags = [{"room": n, "area": 5.0, "anchor": (50 + 100 * i, 50), "number_pos": (50 + 100 * i, 50)} for i, n in enumerate(["815", "816"])]
    big = {"a": 9.8, "R": 10, "v": "L", "links": True, "parts": False, "via": "anchor", "poly": _sq(0, 0, 200, 100)}
    cands = {"815": [big], "816": [big]}
    groups = [{"rooms": ["815", "816"], "a": 9.8, "R": 10, "v": "L", "links": True, "parts": False, "poly": _sq(0, 0, 200, 100)}]
    out = rooms.resolve(tags, cands, groups, lambda t: t["area"])
    assert out["815"]["grade"] == "match" and out["815"]["group_label"] == "Open Space 815–816"
    # one room's own face matches: it is not put in an open space
    cands["815"] = [dict(big, a=5.1, poly=_sq(0, 0, 100, 100))]
    out = rooms.resolve(tags, cands, groups, lambda t: t["area"])
    assert out["815"]["grade"] == "match" and "group" not in out["815"]


def test_area_from_another_sheet():
    tags = [{"room": "803", "area": None, "anchor": (50, 50), "number_pos": (50, 50)}]
    cands = {"803": [{"a": 12.1, "R": 30, "v": "L", "links": True, "parts": False, "via": "anchor", "poly": _sq(0, 0, 100, 100)}]}
    assert rooms.resolve(tags, cands, [], lambda t: 12.0)["803"]["grade"] == "match"
    # no area anywhere: proposed as estimated, never certain
    assert rooms.resolve(tags, cands, [], lambda t: None)["803"]["grade"] == "near"
