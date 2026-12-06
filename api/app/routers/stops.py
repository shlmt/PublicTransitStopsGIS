from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from psycopg import Connection

from ..db import get_conn

router = APIRouter(prefix="/stops", tags=["stops"])

# Rough bounds of Israel: rejects bad input and oversized bbox requests
Lon = Annotated[float, Query(ge=34.0, le=36.0)]
Lat = Annotated[float, Query(ge=29.0, le=33.5)]

SQL_BBOX = """
SELECT json_build_object(
         'type', 'Feature',
         'id', s.station_id,
         'geometry', ST_AsGeoJSON(s.geom)::json,
         'properties', json_build_object(
             'stop_id', s.station_id,
             'name', s.station_name,
             'station_type_code', s.station_type_code,
             'station_type_name', t.name))
FROM stops s
LEFT JOIN station_types t ON t.code = s.station_type_code
WHERE s.geom && ST_MakeEnvelope(%s, %s, %s, %s, 4326)
LIMIT %s
"""


@router.get("")
def stops_in_bbox(
    min_lon: Lon,
    min_lat: Lat,
    max_lon: Lon,
    max_lat: Lat,
    limit: Annotated[int, Query(ge=1, le=5000)] = 2000,
    conn: Connection = Depends(get_conn),
):
    if min_lon >= max_lon or min_lat >= max_lat:
        raise HTTPException(400, "bbox לא תקין: min חייב להיות קטן מ-max")
    # Fetch one extra row to know whether the result was truncated
    rows = conn.execute(SQL_BBOX, (min_lon, min_lat, max_lon, max_lat, limit + 1)).fetchall()
    features = [r[0] for r in rows[:limit]]
    return {
        "type": "FeatureCollection",
        "features": features,
        "truncated": len(rows) > limit,
    }
