CREATE EXTENSION IF NOT EXISTS postgis;

-- code tables with identical structure (code, name): created in a single loop
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['metropolitan_areas', 'station_types', 'operator_types'] LOOP
        EXECUTE format(
            'CREATE TABLE IF NOT EXISTS %I (code INTEGER PRIMARY KEY, name TEXT NOT NULL)', t);
    END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS cities (
    code              INTEGER PRIMARY KEY,
    name              TEXT NOT NULL,
    metropolitan_code INTEGER REFERENCES metropolitan_areas (code)
);

CREATE TABLE IF NOT EXISTS stops (
    station_id          INTEGER PRIMARY KEY,          -- public station number (= stop_code)
    gtfs_stop_id        INTEGER UNIQUE,               -- GTFS stop_id (for future use in stop_times)
    station_name        TEXT,
    street              TEXT,
    zone_id             TEXT,
    platform_code       TEXT,
    wheelchair_boarding SMALLINT CHECK (wheelchair_boarding IN (0, 1, 2)),

    city_code           INTEGER REFERENCES cities (code),
    station_type_code   INTEGER REFERENCES station_types (code),
    operator_type_code  INTEGER REFERENCES operator_types (code),

    geom      geometry(Point, 4326) NOT NULL,
    geom_itm  geometry(Point, 2039)
              GENERATED ALWAYS AS (ST_Transform(geom, 2039)) STORED,

    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS agencies (
    agency_id   TEXT PRIMARY KEY,
    agency_name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS routes (
    route_id         TEXT PRIMARY KEY,
    agency_id        TEXT NOT NULL REFERENCES agencies (agency_id),
    route_short_name TEXT,
    route_long_name  TEXT,
    route_type       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS stop_routes (
    station_id INTEGER NOT NULL REFERENCES stops (station_id) ON DELETE CASCADE,
    route_id   TEXT NOT NULL REFERENCES routes (route_id) ON DELETE CASCADE,
    PRIMARY KEY (station_id, route_id)
);

CREATE TABLE IF NOT EXISTS stop_route_next_stops (
    station_id      INTEGER NOT NULL,
    route_id        TEXT NOT NULL,
    next_station_id INTEGER NOT NULL,
    PRIMARY KEY (station_id, route_id, next_station_id),
    FOREIGN KEY (station_id, route_id)
        REFERENCES stop_routes (station_id, route_id) ON DELETE CASCADE,
    FOREIGN KEY (next_station_id, route_id)
        REFERENCES stop_routes (station_id, route_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS gtfs_feed (
    singleton       BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    feed_start_date DATE NOT NULL,
    feed_end_date   DATE NOT NULL CHECK (feed_end_date >= feed_start_date)
);

CREATE INDEX IF NOT EXISTS stop_routes_route_idx ON stop_routes (route_id, station_id);
CREATE INDEX IF NOT EXISTS stop_route_next_reverse_idx
    ON stop_route_next_stops (next_station_id, route_id);

CREATE INDEX IF NOT EXISTS stops_geom_gix     ON stops USING GIST (geom);
CREATE INDEX IF NOT EXISTS stops_geom_itm_gix ON stops USING GIST (geom_itm);
CREATE INDEX IF NOT EXISTS stops_city_idx     ON stops (city_code);
CREATE INDEX IF NOT EXISTS stops_type_idx     ON stops (station_type_code);
CREATE INDEX IF NOT EXISTS stops_operator_idx ON stops (operator_type_code);
CREATE INDEX IF NOT EXISTS cities_metro_idx   ON cities (metropolitan_code);

--  View flat and easy to load in QGIS (key: station_id)
CREATE OR REPLACE VIEW v_stops AS
SELECT s.station_id, s.gtfs_stop_id, s.station_name, s.street,
       s.zone_id, s.platform_code, s.wheelchair_boarding,
       c.code AS city_code,          c.name AS city_name,
       m.code AS metropolitan_code,  m.name AS metropolitan_name,
       t.name AS station_type_name,
       o.name AS operator_type_name,
       s.geom, s.geom_itm
FROM stops s
LEFT JOIN cities c            ON c.code = s.city_code
LEFT JOIN metropolitan_areas m ON m.code = c.metropolitan_code
LEFT JOIN station_types t     ON t.code = s.station_type_code
LEFT JOIN operator_types o    ON o.code = s.operator_type_code;

--  Active stops view (only stops with a station name - from csv only)
CREATE OR REPLACE VIEW v_active_stops AS
SELECT * FROM v_stops WHERE station_name IS NOT NULL;