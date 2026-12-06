from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from psycopg import Connection

from ..db import get_conn

router = APIRouter(prefix="/search", tags=["search"])

# Quotes/geresh/gershayim are dropped on both sides so ציר"ל matches צירל, ת"א matches תא
QUOTES = "\"'״׳"

SQL_STOPS = """
SELECT s.station_id,
       s.station_name,
       c.name,
       ST_X(s.geom),
       ST_Y(s.geom),
       CASE WHEN s.station_id = %(num)s THEN 0
            WHEN translate(s.station_name, %(quotes)s, '') ILIKE %(prefix)s THEN 1
            ELSE 2 END AS rank
FROM stops s
LEFT JOIN cities c ON c.code = s.city_code
WHERE s.station_id = %(num)s
   OR translate(concat_ws(' ', s.station_name, c.name), %(quotes)s, '') ILIKE ALL (%(contains)s::text[])
ORDER BY rank, s.station_name, s.station_id
LIMIT %(limit)s
"""

# Cities have no geometry of their own: the extent of their stops stands in for it
SQL_CITIES = """
SELECT c.code,
       c.name,
       ST_XMin(e), ST_YMin(e), ST_XMax(e), ST_YMax(e),
       CASE WHEN translate(c.name, %(quotes)s, '') ILIKE %(prefix)s THEN 1 ELSE 2 END AS rank
FROM cities c
CROSS JOIN LATERAL (
    SELECT ST_Extent(s.geom) AS e FROM stops s WHERE s.city_code = c.code
) ext
WHERE translate(c.name, %(quotes)s, '') ILIKE ALL (%(contains)s::text[]) AND e IS NOT NULL
ORDER BY rank, c.name
LIMIT %(limit)s
"""


def _like_escape(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("")
def search(
    response: Response,
    q: Annotated[str, Query(min_length=1, max_length=100)],
    limit: Annotated[int, Query(ge=1, le=20)] = 6,
    conn: Connection = Depends(get_conn),
):
    response.headers["Cache-Control"] = "public, max-age=300"
    term = "".join(ch for ch in q.strip() if ch not in QUOTES)
    if not term:
        return {"results": []}
    # Every word must appear somewhere in the name, in any order
    words = [_like_escape(w) for w in term.split()]
    params = {
        "num": int(term) if term.isdigit() and len(term) <= 9 else None,
        "prefix": f"{words[0]}%",
        "contains": [f"%{w}%" for w in words],
        "limit": limit,
        "quotes": QUOTES,
    }

    cities = [
        {
            "type": "city",
            "id": code,
            "name": name,
            "subtitle": "עיר",
            "bbox": [xmin, ymin, xmax, ymax],
        }
        for code, name, xmin, ymin, xmax, ymax, _ in conn.execute(SQL_CITIES, params).fetchall()
    ]
    stops = [
        {
            "type": "stop",
            "id": station_id,
            "name": name or str(station_id),
            "subtitle": f"תחנה {station_id}" + (f" · {city}" if city else ""),
            "lon": lon,
            "lat": lat,
        }
        for station_id, name, city, lon, lat, _ in conn.execute(SQL_STOPS, params).fetchall()
    ]
    return {"results": cities + stops}
