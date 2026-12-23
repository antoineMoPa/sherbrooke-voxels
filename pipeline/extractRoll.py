"""Reduces the Quebec property assessment roll to data/roll.json.gz. Keeps no address and no owner.

1. Download "Rôle d'évaluation foncière 2026" (geopackage, 573 MB) from donneesquebec.ca.
2. python3 pipeline/extractRoll.py path/to/Role_2026.gpkg
"""
import gzip
import json
import sqlite3
import struct
import sys

SHERBROOKE = "43027"
WEST, SOUTH, EAST, NORTH = -71.963, 45.353, -71.833, 45.438
ENVELOPE_BYTES = [0, 32, 48, 48, 64]


def read_point(blob: bytes) -> tuple[float, float]:
    start = 8 + ENVELOPE_BYTES[(blob[3] >> 1) & 7] + 5
    return struct.unpack("<dd", blob[start:start + 16])


def list_units(path: str) -> list[dict]:
    db = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
    points = {unit: read_point(blob) for unit, blob in db.execute(
        "select u.id_provinc, u.geom from rol_unite_p_2026 u join rtree_rol_unite_p_2026_geom r on r.id = u.id "
        "where r.minx > ? and r.maxx < ? and r.miny > ? and r.maxy < ?", (WEST, EAST, SOUTH, NORTH))}
    rows = db.execute("select id_provinc, rl0105a, rl0306a, rl0307a, rl0308a, rl0311a from b05v_unite_evaln_2026 where code_mun = ?", (SHERBROOKE,))
    return [{"use": use, "floors": floors, "year": year, "floorArea": area, "dwellings": dwellings, "lon": round(points[unit][0], 6), "lat": round(points[unit][1], 6)}
            for unit, use, floors, year, area, dwellings in rows if unit in points and floors]


if __name__ == "__main__":
    units = list_units(sys.argv[1])
    with open("data/roll.json.gz", "wb") as out:
        out.write(gzip.compress(json.dumps(units, separators=(",", ":")).encode(), 9, mtime=0))
    print(len(units), "units")
