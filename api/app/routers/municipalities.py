from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from psycopg import Connection

from ..cache import cache_get, cache_set
from ..db import get_conn

router = APIRouter(prefix="/municipalities", tags=["municipalities"])

# All jurisdiction boundaries (~420) in one response: the client draws them once and keeps them.
# Stops are counted live by location, not by city code, so regional councils and Judea & Samaria
# settlements get a correct count too. Outer rings are clockwise (ArcGIS convention).
# 4 decimals (~10 m) are enough for the 20 m simplified display geometry.
SQL_ALL = """
WITH counts AS (
    SELECT m.id, count(s.station_id) AS stop_count
    FROM municipalities m
    LEFT JOIN stops s ON ST_Intersects(m.geom_itm, s.geom_itm)
    GROUP BY m.id
)
SELECT json_build_object(
         'type', 'FeatureCollection',
         'features', COALESCE(json_agg(json_build_object(
             'type', 'Feature',
             'id', m.id,
             'geometry', ST_AsGeoJSON(ST_ForcePolygonCW(m.geom_display), 4)::json,
             'properties', json_build_object(
                 'id', m.id,
                 'name', m.name,
                 'kind', m.kind,
                 'parent_name', m.parent_name,
                 'city_code', m.city_code,
                 'stop_count', c.stop_count,
                 'label', json_build_array(round(ST_X(m.label_point)::numeric, 5),
                                           round(ST_Y(m.label_point)::numeric, 5))))
             ORDER BY c.stop_count DESC, m.name), '[]'::json))::text
FROM municipalities m
JOIN counts c USING (id)
"""

# The stops of one place: by its boundary (spatial) or, for a city without a boundary, by city code
SEL_BY_BOUNDARY = """
SELECT s.station_id
FROM municipalities m
JOIN stops s ON ST_Intersects(m.geom_itm, s.geom_itm)
WHERE m.id = %(id)s
"""
SEL_BY_CITY = "SELECT station_id FROM stops WHERE city_code = %(city_code)s"

# Everything the info panel shows, computed over the selected stops (`sel`).
# Routes are counted by (agency, line number): directions and variants collapse into one line.
SQL_SUMMARY = """
WITH sel AS ({selection})
SELECT json_build_object(
    'stop_count', (SELECT count(*) FROM sel),
    'by_type', COALESCE((
        SELECT json_agg(json_build_object('name', name, 'count', n) ORDER BY n DESC, name)
        FROM (SELECT COALESCE(t.name, 'לא ידוע') AS name, count(*) AS n
              FROM sel JOIN stops s USING (station_id)
              LEFT JOIN station_types t ON t.code = s.station_type_code
              GROUP BY 1) x), '[]'::json),
    'operators', COALESCE((
        SELECT json_agg(json_build_object('agency_id', agency_id, 'name', agency_name,
                                          'routes', routes, 'stops', stops)
                        ORDER BY routes DESC, stops DESC, agency_name)
        FROM (SELECT a.agency_id, a.agency_name,
                     count(DISTINCT r.route_short_name) AS routes,
                     count(DISTINCT sr.station_id) AS stops
              FROM sel
              JOIN stop_routes sr USING (station_id)
              JOIN routes r USING (route_id)
              JOIN agencies a USING (agency_id)
              GROUP BY a.agency_id, a.agency_name) o), '[]'::json),
    'route_count', (SELECT count(DISTINCT (r.agency_id, r.route_short_name))
                    FROM sel JOIN stop_routes sr USING (station_id) JOIN routes r USING (route_id)),
    'wheelchair', (SELECT json_build_object(
                        'yes', count(*) FILTER (WHERE s.wheelchair_boarding = 1),
                        'no', count(*) FILTER (WHERE s.wheelchair_boarding = 2),
                        'unknown', count(*) FILTER (WHERE s.wheelchair_boarding IS NULL
                                                    OR s.wheelchair_boarding = 0))
                   FROM sel JOIN stops s USING (station_id)),
    'busiest_stop', (SELECT json_build_object('id', station_id, 'name', station_name, 'routes', n)
                     FROM (SELECT s.station_id, s.station_name,
                                  count(DISTINCT (r.agency_id, r.route_short_name)) AS n
                           FROM sel
                           JOIN stops s USING (station_id)
                           JOIN stop_routes sr USING (station_id)
                           JOIN routes r USING (route_id)
                           GROUP BY s.station_id, s.station_name
                           ORDER BY n DESC, s.station_id
                           LIMIT 1) b)
)
"""

SQL_META_BOUNDARY = """
SELECT m.name, m.name_en, m.kind, m.parent_name, m.city_code,
       ST_Area(m.geom_itm) / 1e6, ma.name
FROM municipalities m
LEFT JOIN cities c ON c.code = m.city_code
LEFT JOIN metropolitan_areas ma ON ma.code = c.metropolitan_code
WHERE m.id = %s
"""
SQL_META_CITY = """
SELECT c.name, NULL, NULL, NULL, c.code, NULL::float, ma.name
FROM cities c
LEFT JOIN metropolitan_areas ma ON ma.code = c.metropolitan_code
WHERE c.code = %s
"""

SQL_VERSION = "SELECT max(loaded_at)::text FROM municipalities"


def _cache_key(conn: Connection, *parts: object) -> str:
    # The boundaries ETL replaces the table in one transaction: its time versions every key
    version = conn.execute(SQL_VERSION).fetchone()[0]
    return ":".join(["municipalities", str(version), *map(str, parts)])


@router.get("")
def all_municipalities(conn: Connection = Depends(get_conn)):
    key = _cache_key(conn, "all")
    body = cache_get(key)
    if body is None:
        body = conn.execute(SQL_ALL).fetchone()[0]
        cache_set(key, body)
    return Response(
        body,
        media_type="application/json",
        headers={"Cache-Control": "public, max-age=3600"},
    )


@router.get("/summary")
def municipality_summary(
    response: Response,
    boundary_id: Annotated[str | None, Query(alias="id", max_length=100)] = None,
    city_code: Annotated[int | None, Query(ge=0, le=999999)] = None,
    conn: Connection = Depends(get_conn),
):
    """Info-panel data of one place: by boundary id, or by city code when it has no boundary."""
    if (boundary_id is None) == (city_code is None):
        raise HTTPException(400, "יש לציין בדיוק אחד מהפרמטרים: id או city_code")
    response.headers["Cache-Control"] = "public, max-age=3600"

    key = _cache_key(conn, "summary", boundary_id if boundary_id is not None else f"city{city_code}")
    cached = cache_get(key)
    if cached is not None:
        return cached

    params = {"id": boundary_id, "city_code": city_code}
    meta = conn.execute(
        SQL_META_BOUNDARY if boundary_id is not None else SQL_META_CITY,
        (boundary_id if boundary_id is not None else city_code,),
    ).fetchone()
    if meta is None:
        raise HTTPException(404, "המקום לא נמצא")
    name, name_en, kind, parent_name, code, area_km2, metro = meta

    selection = SEL_BY_BOUNDARY if boundary_id is not None else SEL_BY_CITY
    summary = conn.execute(SQL_SUMMARY.format(selection=selection), params).fetchone()[0]
    result = {
        "name": name,
        "name_en": name_en,
        "kind": kind,
        "parent_name": parent_name,
        "city_code": code,
        "metropolitan_area": metro,
        "area_km2": round(area_km2, 2) if area_km2 is not None else None,
        **summary,
    }
    cache_set(key, result)
    return result
