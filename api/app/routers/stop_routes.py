from fastapi import APIRouter, Depends, Response
from psycopg import Connection

from ..cache import cache_get, cache_set
from ..db import get_conn

router = APIRouter(prefix="/stops", tags=["stops"])

# One row per route number and agency (directions/variants collapse into one).
# Destination = text after the last " - " in route_long_name ("origin - destination").
# Numeric part of the line number is sorted as a number (2, 10, 100), not as text.
SQL_ROUTES = """
SELECT
       r.route_short_name,
       min(COALESCE((regexp_match(r.route_long_name, '.* - (.*)$'))[1], r.route_long_name)),
       a.agency_id,
       a.agency_name
FROM stop_routes sr
JOIN routes r   USING (route_id)
JOIN agencies a USING (agency_id)
WHERE sr.station_id = %s AND r.route_short_name IS NOT NULL
GROUP BY r.route_short_name, a.agency_id, a.agency_name
ORDER BY NULLIF(regexp_replace(r.route_short_name, '\\D', '', 'g'), '')::int NULLS LAST,
         r.route_short_name, a.agency_id
"""


@router.get("/{station_id}/routes")
def stop_routes(station_id: int, response: Response, conn: Connection = Depends(get_conn)):
    response.headers["Cache-Control"] = "public, max-age=3600"
    key = f"stop_routes:{station_id}"
    cached = cache_get(key)
    if cached is not None:
        return cached
    routes = [
        {"route_number": num, "destination": dest, "agency_id": agency_id, "agency_name": agency}
        for num, dest, agency_id, agency in conn.execute(SQL_ROUTES, (station_id,)).fetchall()
    ]
    cache_set(key, routes)
    return routes
