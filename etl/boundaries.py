r"""Jurisdiction boundaries -> PostGIS table `municipalities`. Replaces the whole table in one transaction.

Sources:
  1. Ministry of Interior "רצף תחומי שיפוט" shapefile (ITM, EPSG:2039): municipalities,
     regional councils and "ללא שיפוט" (no jurisdiction) areas inside the Green Line. Linked to `cities` by CR_LAMAS (= CSV CityCode).
  2. Judea & Samaria Civil Administration layer "צוי בדבר תחום שיפוט ישוב" (ArcGIS FeatureServer):
     one jurisdiction per Israeli settlement. Linked to `cities` by name.

Run after etl.py (it needs `cities`):
.\.venv\Scripts\python.exe etl\boundaries.py --shp data\boundaries\muni_il.shp --dsn postgresql://USER:PASSWORD@localhost:5432/DBNAME
"""

import argparse
import json
import os
import re
import struct
import sys
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path

import psycopg

YOSH_LAYER_URL = (
    "https://services6.arcgis.com/x9j6YiyEGi1hZ8xd/ArcGIS/rest/services/"
    "GIS_YOSH_public_Statotorika/FeatureServer/18"
)
# Judea & Samaria settlements that were evacuated (their names end with "- פונה")
EVACUATED = re.compile(r"-\s*פונה\s*$")
CORE_SHARE = 0.5  # label stays at least this share of the widest inscribed radius from every edge
SIMPLIFY_METERS = 20  # display geometry: ~460 KB gzipped for the whole country

# ---------------------------------------------------------------- shapefile (no GDAL needed)


def read_dbf(path, encoding):
    with open(path, "rb") as f:
        n, header_len, record_len = struct.unpack("<IHH", f.read(32)[4:12])
        fields = []
        while (desc := f.read(32))[0] != 0x0D:
            fields.append((desc[:11].split(b"\0")[0].decode("ascii"), desc[16]))
        f.seek(header_len)
        for _ in range(n):
            raw = f.read(record_len)
            pos, row = 1, {}
            for name, length in fields:
                row[name] = raw[pos : pos + length].decode(encoding).strip()
                pos += length
            yield row


def read_shp_rings(path):
    """Yields, per record, the polygon rings as a WKB MultiLineString (or None for a null shape).
    Rings become an area in PostGIS with ST_BuildArea, which also resolves the holes."""
    with open(path, "rb") as f:
        f.seek(100)
        while header := f.read(8):
            _, words = struct.unpack(">II", header)
            content = f.read(words * 2)
            shape_type = struct.unpack("<i", content[:4])[0]
            if shape_type == 0:
                yield None
                continue
            if shape_type not in (5, 15, 25):  # Polygon, PolygonZ, PolygonM: x/y come first
                raise ValueError(f"Unsupported shape type {shape_type} in {path}")
            num_parts, num_points = struct.unpack("<ii", content[36:44])
            parts = list(struct.unpack(f"<{num_parts}i", content[44 : 44 + 4 * num_parts]))
            start = 44 + 4 * num_parts
            parts.append(num_points)
            wkb = [struct.pack("<BII", 1, 5, num_parts)]
            for a, b in zip(parts, parts[1:]):
                wkb.append(struct.pack("<BII", 1, 2, b - a))
                wkb.append(content[start + 16 * a : start + 16 * b])
            yield b"".join(wkb)


def load_moin(cur, shp_path):
    shp_path = Path(shp_path)
    cpg = shp_path.with_suffix(".cpg")
    encoding = cpg.read_text().strip() if cpg.exists() else "cp1255"
    rows = list(read_dbf(shp_path.with_suffix(".dbf"), encoding))
    rings = list(read_shp_rings(shp_path))
    if len(rows) != len(rings):
        sys.exit(f"{shp_path}: {len(rows)} attribute rows but {len(rings)} shapes")

    params, skipped = [], Counter()
    for row, wkb in zip(rows, rings):
        if wkb is None:
            skipped["no shape"] += 1
            continue
        city = int(row["CR_LAMAS"]) if row["CR_LAMAS"].isdigit() else None
        # "ללא שיפוט" (no jurisdiction) areas share one CR_PNIM: keep each named area apart
        key = int(row["CR_PNIM"]) if row["Sug_Muni"] != "ללא שיפוט" else row["Muni_Heb"]
        params.append(
            (f"moin:{key}", "moin", row["Muni_Heb"], row["Muni_Eng"] or None,
             row["Sug_Muni"], None, city, wkb)
        )
    cur.executemany(
        """INSERT INTO boundary_parts (id, source, name, name_en, kind, parent_name, city_code, geom_itm)
           VALUES (%s, %s, %s, %s, %s, %s, %s, ST_BuildArea(ST_GeomFromWKB(%s, 2039)))""",
        params,
    )
    print(f"Ministry of Interior: {len(params)} polygon parts, skipped {dict(skipped)}")


# ---------------------------------------------------------------- Judea & Samaria (ArcGIS REST)


def fetch_json(url, params):
    full = f"{url}?{urllib.parse.urlencode(params)}"
    with urllib.request.urlopen(full, timeout=120) as resp:
        data = json.load(resp)
    if "error" in data:
        sys.exit(f"ArcGIS error from {url}: {data['error']}")
    return data


def fetch_yosh_features(url):
    features, offset = [], 0
    while True:
        page = fetch_json(
            f"{url}/query",
            {"where": "1=1", "outFields": "NAME,NAME_NAME,MUNICIPAL_NAME,MUNI_NAME",
             "outSR": 4326, "f": "geojson", "resultOffset": offset, "resultRecordCount": 1000},
        )
        features += page["features"]
        offset += len(page["features"])
        if not page["features"] or not page.get("properties", {}).get("exceededTransferLimit"):
            return features


def norm_name(name, drop_matres=False):
    """Compare names without spaces, dashes and quotes; optionally also without י/ו,
    so that כתיב חסר and כתיב מלא match (קרית / קריית, עלית / עילית)."""
    name = re.sub(r"[\s\-'\"׳״`]", "", name or "")
    return re.sub("[יו]", "", name) if drop_matres else name


def match_city(name, cities):
    for drop in (False, True):
        hits = cities[drop].get(norm_name(name, drop), [])
        if len(hits) == 1:
            return hits[0]
    return None


def load_yosh(cur, url):
    domains = {
        f["name"]: {c["code"]: c["name"] for c in f["domain"]["codedValues"]}
        for f in fetch_json(url, {"f": "json"})["fields"]
        if f.get("domain", {}) and f["domain"].get("type") == "codedValue"
    }
    councils = domains.get("MUNICIPAL_NAME", {})
    features = fetch_yosh_features(url)

    # The same settlement code is sometimes spelled differently: use the most common spelling,
    # then merge by name (a few settlements have more than one code)
    spellings = defaultdict(Counter)
    for f in features:
        p = f["properties"]
        if p["NAME"] is not None and p["NAME_NAME"]:
            spellings[p["NAME"]][p["NAME_NAME"].strip()] += 1
    groups = defaultdict(list)
    for f in features:
        p = f["properties"]
        name = (spellings[p["NAME"]].most_common(1)[0][0] if p["NAME"] in spellings
                else (p["NAME_NAME"] or "").strip())
        if name and f["geometry"] and not EVACUATED.search(name):
            groups[name].append(f)

    cur.execute("SELECT code, name FROM cities")
    cities = {False: defaultdict(list), True: defaultdict(list)}
    for code, name in cur.fetchall():
        for drop in (False, True):
            cities[drop][norm_name(name, drop)].append(code)

    params, unmatched = [], []
    for name, feats in groups.items():
        codes = sorted(f["properties"]["NAME"] for f in feats if f["properties"]["NAME"] is not None)
        kinds, parents = Counter(), Counter()
        for f in feats:
            p = f["properties"]
            council = p["MUNICIPAL_NAME"]
            text = p["MUNI_NAME"] or ""
            if council == 1000:
                kinds["עירייה"] += 1
            elif council == 1 or text.startswith("מועצה מקומית"):
                kinds["מועצה מקומית"] += 1
            else:
                kinds["יישוב"] += 1
                if text.startswith("מועצה אזורית"):
                    parents[text] += 1
                elif council in councils and council >= 100:
                    parents[f"מועצה אזורית {councils[council]}"] += 1
        kind = kinds.most_common(1)[0][0]
        parent = parents.most_common(1)[0][0] if kind == "יישוב" and parents else None
        city = match_city(name, cities)
        if city is None:
            unmatched.append(name)
        for f in feats:
            params.append(
                (f"yosh:{codes[0] if codes else name}", "yosh", name, None, kind, parent, city,
                 json.dumps(f["geometry"]))
            )
    cur.executemany(
        """INSERT INTO boundary_parts (id, source, name, name_en, kind, parent_name, city_code, geom_itm)
           VALUES (%s, %s, %s, %s, %s, %s, %s,
                   ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326), 2039))""",
        params,
    )
    print(f"Judea & Samaria: {len(groups)} settlements from {len(features)} polygons; "
          f"no matching city for {len(unmatched)}: {', '.join(sorted(unmatched))}")


# ---------------------------------------------------------------- build the table

BUILD = f"""
CREATE TEMP TABLE boundary_merged ON COMMIT DROP AS
SELECT id, source,
       mode() WITHIN GROUP (ORDER BY name)        AS name,
       mode() WITHIN GROUP (ORDER BY name_en)     AS name_en,
       mode() WITHIN GROUP (ORDER BY kind)        AS kind,
       mode() WITHIN GROUP (ORDER BY parent_name) AS parent_name,
       mode() WITHIN GROUP (ORDER BY city_code)   AS city_code,
       ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_Union(ST_MakeValid(geom_itm))), 3)) AS geom_itm
FROM boundary_parts
GROUP BY id, source;

-- A city links to at most one boundary; links to cities that do not exist are dropped
UPDATE boundary_merged b SET city_code = NULL
WHERE city_code IS NOT NULL
  AND (NOT EXISTS (SELECT 1 FROM cities c WHERE c.code = b.city_code)
       OR id <> (SELECT min(id) FROM boundary_merged d WHERE d.city_code = b.city_code));

-- Coverage simplification keeps the shared borders of neighbours aligned (no gaps or slivers)
CREATE TEMP TABLE boundary_simple ON COMMIT DROP AS
SELECT id, ST_SetSRID(ST_Multi(ST_CollectionExtract(ST_MakeValid(
           ST_CoverageSimplify(geom_itm, {SIMPLIFY_METERS}) OVER (PARTITION BY source)), 3)), 2039) AS geom_itm
FROM boundary_merged;

-- Label point: close to the center of the city, but never near an edge. The "core" is the part
-- of the shape farther from every edge than CORE_SHARE of its widest inscribed circle's radius
-- (so a thin tail or the border next to a neighbour is excluded). The label goes to the point of
-- the core nearest to the centroid of the main parts; small detached pieces are ignored.
CREATE TEMP TABLE boundary_label ON COMMIT DROP AS
SELECT t.id,
       CASE WHEN k.core IS NULL OR ST_IsEmpty(k.core) THEN ST_SetSRID(mic.center, 2039)
            WHEN ST_Intersects(t.c, k.core) THEN t.c
            ELSE ST_ClosestPoint(k.core, t.c) END AS pt
FROM (
    SELECT b.id, b.geom_itm,
           ST_SetSRID(ST_Centroid(ST_Collect(d.geom) FILTER (WHERE d.area >= 0.1 * d.largest)), 2039) AS c
    FROM boundary_merged b
    CROSS JOIN LATERAL (
        SELECT dump.geom, ST_Area(dump.geom) AS area,
               max(ST_Area(dump.geom)) OVER () AS largest
        FROM ST_Dump(b.geom_itm) dump
    ) d
    GROUP BY b.id, b.geom_itm
) t
CROSS JOIN LATERAL ST_MaximumInscribedCircle(t.geom_itm) mic
CROSS JOIN LATERAL (SELECT ST_Buffer(t.geom_itm, -{CORE_SHARE} * mic.radius) AS core) k;

DELETE FROM municipalities;
INSERT INTO municipalities (id, source, name, name_en, kind, parent_name, city_code,
                            geom, geom_display, label_point)
SELECT b.id, b.source, b.name, b.name_en, b.kind, b.parent_name, b.city_code,
       ST_Transform(b.geom_itm, 4326),
       ST_Transform(CASE WHEN ST_IsEmpty(s.geom_itm) THEN b.geom_itm ELSE s.geom_itm END, 4326),
       ST_Transform(l.pt, 4326)
FROM boundary_merged b
JOIN boundary_simple s USING (id)
JOIN boundary_label l USING (id)
WHERE NOT ST_IsEmpty(b.geom_itm);
"""

REPORT = """
SELECT m.source, m.kind, count(*), count(m.city_code),
       (SELECT count(*) FROM stops s JOIN municipalities x ON ST_Intersects(x.geom, s.geom)
        WHERE x.source = m.source AND x.kind = m.kind)
FROM municipalities m GROUP BY m.source, m.kind ORDER BY 1, 2
"""


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--shp", required=True, type=Path, help="Ministry of Interior muni_il.shp")
    ap.add_argument("--yosh-url", default=YOSH_LAYER_URL, help="Judea & Samaria jurisdictions layer")
    ap.add_argument("--dsn", default=os.environ.get("DATABASE_URL"))
    args = ap.parse_args()
    if not args.dsn:
        sys.exit("Missing --dsn or environment variable DATABASE_URL")

    with psycopg.connect(args.dsn) as conn, conn.cursor() as cur:  # one transaction
        cur.execute("""
            CREATE TEMP TABLE boundary_parts (
                id TEXT, source TEXT, name TEXT, name_en TEXT, kind TEXT, parent_name TEXT,
                city_code INTEGER, geom_itm geometry) ON COMMIT DROP""")
        load_moin(cur, args.shp)
        load_yosh(cur, args.yosh_url)
        cur.execute(BUILD)
        cur.execute("SELECT count(*) FROM municipalities")
        print(f"municipalities: {cur.fetchone()[0]} rows")

        cur.execute(REPORT)
        print(f"{'source':6} {'kind':24} {'rows':>5} {'linked to city':>15} {'stops inside':>13}")
        for source, kind, rows, linked, stops in cur.fetchall():
            print(f"{source:6} {kind:24} {rows:5} {linked:15} {stops:13}")
        cur.execute("""SELECT count(*) FROM stops s WHERE NOT EXISTS (
                           SELECT 1 FROM municipalities m WHERE ST_Intersects(m.geom, s.geom))""")
        print(f"stops outside every boundary: {cur.fetchone()[0]}")
    print("Boundaries committed.")


if __name__ == "__main__":
    main()
