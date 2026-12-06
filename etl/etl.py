r"""ETL: stations CSV (pipe-delimited) + GTFS stops.txt -> PostGIS. Idempotent upsert.
.\.venv\Scripts\python.exe -u etl\etl.py --csv data\bus_stops_israel_9_11.csv --gtfs-dir data/Gtfs_10_days --dsn postgresql://postgres:admin@localhost:5432/gis_stops_project > etl_run.log 2>&1

Follow progress in another terminal (Git Bash: tail -f etl_run.log; PowerShell: Get-Content etl_run.log -Wait).
Each step prints "Starting: <step>" and "Finished: <step> (Xs)". The step that has "Starting" without "Finished" is the one running.
"""

import argparse
import csv
import os
import sys
from contextlib import contextmanager
from pathlib import Path
from time import monotonic

import psycopg
from psycopg import sql

CSV_COLS = [
    "station_id",
    "city_code",
    "city_name",
    "metro_code",
    "metro_name",
    "station_type_code",
    "station_type_name",
    "operator_type_code",
    "operator_type_name",
    "lat",
    "lon",
]
GTFS_KNOWN = [
    "stop_id",
    "stop_code",
    "stop_name",
    "stop_desc",
    "stop_lat",
    "stop_lon",
    "zone_id",
    "location_type",
    "parent_station",
    "stop_timezone",
    "wheelchair_boarding",
    "level_id",
    "platform_code",
]
GTFS_REQUIRED = ["stop_id", "stop_code", "stop_lat", "stop_lon"]

# Lookup tables mapping to (code column, name column) in csv_clean
LOOKUPS = {
    "metropolitan_areas": ("metro_code", "metro_name"),
    "station_types": ("station_type_code", "station_type_name"),
    "operator_types": ("operator_type_code", "operator_type_name"),
}

CLEAN_CSV = """
CREATE TEMP TABLE csv_clean ON COMMIT DROP AS
SELECT DISTINCT ON (station_id) * FROM (
    SELECT NULLIF(btrim(station_id), '')::int               AS station_id,
           NULLIF(btrim(city_code), '')::int                AS city_code,
           NULLIF(btrim(city_name), '')                     AS city_name,
           NULLIF(NULLIF(btrim(metro_code), ''), '-1')::int AS metro_code,
           NULLIF(btrim(metro_name), '')                    AS metro_name,
           NULLIF(btrim(station_type_code), '')::int        AS station_type_code,
           NULLIF(btrim(station_type_name), '')             AS station_type_name,
           NULLIF(btrim(operator_type_code), '')::int       AS operator_type_code,
           NULLIF(btrim(operator_type_name), '')            AS operator_type_name,
           NULLIF(btrim(lat), '')::float8                   AS lat,
           NULLIF(btrim(lon), '')::float8                   AS lon
    FROM csv_raw
) s
WHERE station_id IS NOT NULL
ORDER BY station_id
"""

CLEAN_GTFS = r"""
CREATE TEMP TABLE gtfs_clean ON COMMIT DROP AS
SELECT DISTINCT ON (station_id) * FROM (
    SELECT CASE WHEN btrim(stop_code) ~ '^\d+$' THEN btrim(stop_code)::int END AS station_id,
           CASE WHEN btrim(stop_id)   ~ '^\d+$' THEN btrim(stop_id)::int   END AS gtfs_stop_id,
           NULLIF(btrim(stop_name), '')                                         AS station_name,
           NULLIF(btrim(substring(stop_desc from 'Street:(.*?)City:')), '')     AS street,
           NULLIF(btrim(zone_id), '')                                           AS zone_id,
           NULLIF(btrim(platform_code), '')                                     AS platform_code,
           CASE WHEN btrim(wheelchair_boarding) IN ('0','1','2')
                THEN btrim(wheelchair_boarding)::smallint END                   AS wheelchair_boarding,
           NULLIF(btrim(stop_lat), '')::float8                                  AS lat,
           NULLIF(btrim(stop_lon), '')::float8                                  AS lon
    FROM gtfs_raw
    WHERE COALESCE(NULLIF(btrim(location_type), ''), '0') = '0'   -- רק תחנות, לא parent stations
) s
WHERE station_id IS NOT NULL
ORDER BY station_id, gtfs_stop_id
"""

MERGED = """
CREATE TEMP TABLE merged ON COMMIT DROP AS
SELECT station_id,
       g.gtfs_stop_id, g.station_name, g.street, g.zone_id, g.platform_code,
       g.wheelchair_boarding,
       c.city_code, c.station_type_code, c.operator_type_code,
       ST_SetSRID(
           CASE WHEN g.lat IS NOT NULL AND g.lon IS NOT NULL THEN ST_MakePoint(g.lon, g.lat)
                ELSE ST_MakePoint(c.lon, c.lat) END, 4326) AS geom,
       (c.station_id IS NOT NULL) AS in_csv,
       (g.station_id IS NOT NULL) AS in_gtfs
FROM csv_clean c
FULL JOIN gtfs_clean g USING (station_id)
"""

STOP_COLS = [
    "gtfs_stop_id",
    "station_name",
    "street",
    "zone_id",
    "platform_code",
    "wheelchair_boarding",
    "city_code",
    "station_type_code",
    "operator_type_code",
    "geom",
]


def read_header(path, encoding, delimiter):
    with open(path, encoding=encoding, newline="") as f:
        return [h.strip() for h in next(csv.reader(f, delimiter=delimiter))]


def copy_flexible(cur, table, path, encoding, columns, delimiter, quoted_fields=False):
    """loads CSV flexibly to COPY, even when there are unescaped quotes inside fields.

    quoted_fields=True : every field is enclosed in " and the delimiter is "|" (the format of the first CSV).
    quoted_fields=False: simple split by the delimiter (GTFS), without any quoting rules.
    """
    stmt = sql.SQL("COPY {} ({}) FROM STDIN").format(
        sql.Identifier(table),
        sql.SQL(", ").join(map(sql.Identifier, columns)),
    )
    sep = f'"{delimiter}"' if quoted_fields else delimiter
    with open(path, encoding=encoding, newline="") as f, cur.copy(stmt) as cp:
        next(f)  # title row
        for lineno, line in enumerate(f, start=2):
            line = line.rstrip("\r\n")
            if not line:
                continue
            if quoted_fields and line.startswith('"') and line.endswith('"'):
                line = line[1:-1]
            row = line.split(sep)
            if len(row) != len(columns):
                sys.exit(
                    f"{path} שורה {lineno}: נמצאו {len(row)} עמודות, "
                    f"צפוי {len(columns)}: {line[:80]}"
                )
            cp.write_row(row)


def copy_gtfs(cur, table, path, encoding, required):
    with open(path, encoding=encoding, newline="") as source:
        reader = csv.reader(source, strict=True)
        header = [column.strip() for column in next(reader)]
        if len(header) != len(set(header)):
            raise ValueError(f"{path}: duplicate columns")
        missing = [column for column in required if column not in header]
        if missing:
            raise ValueError(f"{path}: missing columns {missing}")
        indices = [header.index(column) for column in required]
        stmt = sql.SQL("COPY {} ({}) FROM STDIN").format(
            sql.Identifier(table), sql.SQL(", ").join(map(sql.Identifier, required))
        )
        with cur.copy(stmt) as copy:
            for row in reader:
                if not row:
                    continue
                if len(row) != len(header):
                    raise ValueError(f"{path} line {reader.line_num}: invalid column count")
                copy.write_row([row[index].strip() for index in indices])


def create_text_table(cur, name, columns):
    cols = sql.SQL(", ").join(
        sql.SQL("{} TEXT").format(sql.Identifier(c)) for c in columns
    )
    cur.execute(
        sql.SQL("CREATE TEMP TABLE {} ({}) ON COMMIT DROP").format(
            sql.Identifier(name), cols
        )
    )


def assert_functional(cur, key, deps, strict=True):
    """Ensures that for each key there is a single value of deps (e.g., city code -> name+metropolitan)."""
    cur.execute(
        f"""
        SELECT {key}, count(DISTINCT ({deps})) FROM csv_clean
        WHERE {key} IS NOT NULL GROUP BY 1 HAVING count(DISTINCT ({deps})) > 1 LIMIT 5"""
    )
    bad = cur.fetchall()
    if bad:
        if strict:
            raise ValueError(f"Inconsistent data: {key} -> {deps}, examples: {bad}")
        else:
            print(f"Inconsistent data: {key} -> {deps}, examples: {bad}")


def upsert(cur, table, key, cols, select, source_where="TRUE"):
    """upsert generic: updates only rows that have actually changed."""
    others = [c for c in cols if c != key]
    cols_sql = ", ".join(cols)
    set_sql = ", ".join(f"{c} = EXCLUDED.{c}" for c in others)
    old = ", ".join(f"{table}.{c}" for c in others)
    new = ", ".join(f"EXCLUDED.{c}" for c in others)
    cur.execute(f"""
        INSERT INTO {table} ({cols_sql}) {select} WHERE {source_where}
        ON CONFLICT ({key}) DO UPDATE SET {set_sql}
        WHERE ({old}) IS DISTINCT FROM ({new})""")
    return cur.rowcount


def assert_no_rows(cur, query, message):
    cur.execute(query)
    row = cur.fetchone()
    if row:
        raise ValueError(f"{message}: {row}")


@contextmanager
def report_step(label):
    print(f"Starting: {label}", flush=True)
    started = monotonic()
    try:
        yield
    except BaseException:
        print(f"Failed: {label} ({monotonic() - started:.1f}s)", flush=True)
        raise
    print(f"Finished: {label} ({monotonic() - started:.1f}s)", flush=True)


def require_route_tables(cur):
    tables = ["agencies", "routes", "stop_routes", "stop_route_next_stops", "gtfs_feed"]
    cur.execute(
        "SELECT name FROM unnest(%s::text[]) AS name WHERE to_regclass(name) IS NULL",
        (tables,),
    )
    missing = [row[0] for row in cur.fetchall()]
    if missing:
        raise ValueError(f"Missing database tables: {', '.join(missing)}. Run db/schema.sql first.")


def load_route_snapshot(cur, directory, encoding, persist_snapshot=True):
    files = {
        "agency": ["agency_id", "agency_name"],
        "routes": ["route_id", "agency_id", "route_short_name", "route_long_name", "route_type"],
        "trips": ["trip_id", "route_id"],
        "stop_times": ["trip_id", "stop_id", "stop_sequence"],
        "feed_info": ["feed_start_date", "feed_end_date"],
    }
    for name, columns in files.items():
        table = f"feed_{name}"
        with report_step(f"loading {name}.txt"):
            create_text_table(cur, table, columns)
            copy_gtfs(cur, table, directory / f"{name}.txt", encoding, columns)
        print(f"Loaded {name}.txt")

    for table, columns in (
        ("gtfs_raw", "stop_id"),
        ("feed_agency", "agency_id"),
        ("feed_routes", "route_id"),
        ("feed_trips", "trip_id"),
    ):
        with report_step(f"indexing {table}"):
            cur.execute(f"CREATE UNIQUE INDEX ON {table} ({columns})")

    checks = [
        ("SELECT stop_id FROM gtfs_raw WHERE btrim(stop_id) = '' LIMIT 1", "Empty stop_id"),
        ("SELECT agency_id FROM feed_agency WHERE agency_id = '' OR agency_name = '' LIMIT 1", "Invalid agency"),
        ("SELECT route_id FROM feed_routes WHERE route_id = '' OR agency_id = '' OR route_type !~ '^[0-9]+$' LIMIT 1", "Invalid route"),
        ("SELECT trip_id FROM feed_trips WHERE trip_id = '' OR route_id = '' LIMIT 1", "Invalid trip"),
        ("SELECT trip_id FROM feed_stop_times WHERE trip_id = '' OR stop_id = '' OR stop_sequence !~ '^[0-9]+$' LIMIT 1", "Invalid stop time"),
        ("SELECT r.route_id FROM feed_routes r LEFT JOIN feed_agency a USING (agency_id) WHERE a.agency_id IS NULL LIMIT 1", "Route references missing agency"),
        ("SELECT t.trip_id FROM feed_trips t LEFT JOIN feed_routes r USING (route_id) WHERE r.route_id IS NULL LIMIT 1", "Trip references missing route"),
        ("SELECT st.trip_id FROM feed_stop_times st LEFT JOIN feed_trips t USING (trip_id) WHERE t.trip_id IS NULL LIMIT 1", "Stop time references missing trip"),
        ("SELECT st.stop_id FROM feed_stop_times st LEFT JOIN gtfs_raw g USING (stop_id) WHERE g.stop_id IS NULL LIMIT 1", "Stop time references missing stop"),
    ]
    for query, message in checks:
        with report_step(f"checking {message}"):
            assert_no_rows(cur, query, message)
    with report_step("indexing stop times by trip and sequence"):
        cur.execute("CREATE UNIQUE INDEX ON feed_stop_times (trip_id, (stop_sequence::bigint))")

    cur.execute("SELECT count(*) FROM feed_feed_info")
    if cur.fetchone()[0] != 1:
        raise ValueError("feed_info.txt must contain exactly one row")
    with report_step("mapping GTFS stops to stations"):
        cur.execute("""
        CREATE TEMP TABLE feed_stop_map ON COMMIT DROP AS
        SELECT g.stop_id, s.station_id
        FROM gtfs_raw g
        JOIN merged m ON m.station_id = CASE
            WHEN btrim(g.stop_code) ~ '^\\d+$' THEN btrim(g.stop_code)::int END
        JOIN stops s ON s.station_id = m.station_id
        WHERE COALESCE(NULLIF(btrim(g.location_type), ''), '0') = '0'
          AND m.geom IS NOT NULL
        """)
    cur.execute("CREATE UNIQUE INDEX ON feed_stop_map (stop_id)")
    with report_step("ordering bus stops within trips"):
        cur.execute("""
        CREATE TEMP TABLE feed_bus_stop_times ON COMMIT DROP AS
        SELECT st.trip_id, t.route_id, st.stop_id,
               lead(st.stop_id) OVER (
                   PARTITION BY st.trip_id ORDER BY st.stop_sequence::bigint
               ) AS next_stop_id
        FROM feed_stop_times st
        JOIN feed_trips t USING (trip_id)
        JOIN feed_routes r USING (route_id)
        WHERE r.route_type::int = 3
        """)
    with report_step("building stop-route links"):
        cur.execute("""
        CREATE TEMP TABLE feed_stop_routes ON COMMIT DROP AS
        SELECT DISTINCT m.station_id, st.route_id
        FROM feed_bus_stop_times st JOIN feed_stop_map m USING (stop_id)
        """)
    with report_step("building next-stop links"):
        cur.execute("""
        CREATE TEMP TABLE feed_next_stops ON COMMIT DROP AS
        SELECT DISTINCT current_stop.station_id, st.route_id,
                        next_stop.station_id AS next_station_id
        FROM feed_bus_stop_times st
        JOIN feed_stop_map current_stop ON current_stop.stop_id = st.stop_id
        JOIN feed_stop_map next_stop ON next_stop.stop_id = st.next_stop_id
        """)
    with report_step("counting unmapped stop visits"):
        cur.execute("""
        SELECT count(DISTINCT st.stop_id), count(*)
        FROM feed_bus_stop_times st
        LEFT JOIN feed_stop_map m USING (stop_id)
        WHERE m.stop_id IS NULL
        """)
    unmapped_stops, unmapped_visits = cur.fetchone()
    print(f"Unmapped bus stop IDs: {unmapped_stops}; stop visits: {unmapped_visits}")
    with report_step("counting unmapped consecutive stop visits"):
        cur.execute("""
        SELECT count(*) FROM feed_bus_stop_times st
        LEFT JOIN feed_stop_map current_stop ON current_stop.stop_id = st.stop_id
        LEFT JOIN feed_stop_map next_stop ON next_stop.stop_id = st.next_stop_id
        WHERE st.next_stop_id IS NOT NULL
          AND (current_stop.stop_id IS NULL OR next_stop.stop_id IS NULL)
        """)
    print(f"Unmapped consecutive stop visits: {cur.fetchone()[0]}")

    if not persist_snapshot:
        return

    cur.execute("DELETE FROM stop_routes")
    cur.execute("DELETE FROM routes")
    cur.execute("DELETE FROM agencies")
    cur.execute("DELETE FROM gtfs_feed")
    cur.execute("INSERT INTO agencies SELECT agency_id, agency_name FROM feed_agency")
    cur.execute("""
        INSERT INTO routes (route_id, agency_id, route_short_name, route_long_name, route_type)
        SELECT route_id, agency_id, NULLIF(route_short_name, ''),
               NULLIF(route_long_name, ''), route_type::int
        FROM feed_routes WHERE route_type::int = 3
    """)
    cur.execute("INSERT INTO stop_routes SELECT station_id, route_id FROM feed_stop_routes")
    print(f"stop_routes: {cur.rowcount} links")
    cur.execute("""
        INSERT INTO stop_route_next_stops (station_id, route_id, next_station_id)
        SELECT station_id, route_id, next_station_id FROM feed_next_stops
    """)
    print(f"stop_route_next_stops: {cur.rowcount} links")
    cur.execute("""
        INSERT INTO gtfs_feed (feed_start_date, feed_end_date)
        SELECT NULLIF(feed_start_date, '')::date, NULLIF(feed_end_date, '')::date
        FROM feed_feed_info
    """)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--csv", required=True)
    gtfs = ap.add_mutually_exclusive_group(required=True)
    gtfs.add_argument("--gtfs")
    gtfs.add_argument("--gtfs-dir", type=Path)
    ap.add_argument("--dsn", default=os.environ.get("DATABASE_URL"))
    ap.add_argument("--csv-encoding", default="utf-8-sig")
    ap.add_argument("--gtfs-encoding", default="utf-8-sig")
    ap.add_argument(
        "--prune",
        action="store_true",
        help="Delete stops that do not appear in any file",
    )
    args = ap.parse_args()
    if not args.dsn:
        sys.exit("Missing --dsn or environment variable DATABASE_URL")

    gtfs_path = args.gtfs_dir / "stops.txt" if args.gtfs_dir else args.gtfs
    gtfs_header = read_header(gtfs_path, args.gtfs_encoding, ",")
    missing = [c for c in GTFS_REQUIRED if c not in gtfs_header]
    if missing:
        sys.exit(f"Missing GTFS columns: {missing}")
    gtfs_cols = gtfs_header + [c for c in GTFS_KNOWN if c not in gtfs_header]

    with psycopg.connect(args.dsn) as conn, conn.cursor() as cur:  # one transaction
        if args.gtfs_dir:
            require_route_tables(cur)
        # 1. Raw loading
        create_text_table(cur, "csv_raw", CSV_COLS)
        copy_flexible(
            cur,
            "csv_raw",
            args.csv,
            args.csv_encoding,
            CSV_COLS,
            "|",
            quoted_fields=True,
        )
        create_text_table(cur, "gtfs_raw", gtfs_cols)
        if args.gtfs_dir:
            copy_gtfs(cur, "gtfs_raw", gtfs_path, args.gtfs_encoding, gtfs_header)
        else:
            copy_flexible(
                cur,
                "gtfs_raw",
                gtfs_path,
                args.gtfs_encoding,
                gtfs_header,
                ",",
                quoted_fields=False,
            )

        # 2. Cleaning, type conversion, de-duplication
        cur.execute(CLEAN_CSV)
        cur.execute(CLEAN_GTFS)

        # 2.b Print examples from raw and clean tables
        cur.execute("SELECT * FROM csv_raw LIMIT 3")
        print(cur.fetchall())
        cur.execute("SELECT * FROM csv_clean WHERE city_code IN (73, 75, 7574) LIMIT 5")
        print(cur.fetchall())

        # 3. Consistency checks
        assert_functional(cur, "city_code", "city_name, metro_code", strict=False)
        for _, (code, name) in LOOKUPS.items():
            assert_functional(cur, code, name, strict=False)

        # 4. Code tables (same function for all)
        for table, (code, name) in LOOKUPS.items():
            n = upsert(
                cur,
                table,
                "code",
                ["code", "name"],
                f"SELECT DISTINCT {code}, {name} FROM csv_clean",
                f"{code} IS NOT NULL AND {name} IS NOT NULL",
            )
            print(f"{table}: {n} lines inserted/updated")

        n = upsert(
            cur,
            "cities",
            "code",
            ["code", "name", "metropolitan_code"],
            """SELECT city_code, city_name, metro_code FROM (
                  SELECT city_code, city_name, metro_code,
                         row_number() OVER (PARTITION BY city_code
                                            ORDER BY count(*) DESC, length(city_name), city_name) AS rn
                  FROM csv_clean
                  WHERE city_code IS NOT NULL AND city_name IS NOT NULL
                  GROUP BY city_code, city_name, metro_code
              ) t""",
            "rn = 1",
        )
        print(f"cities: {n} lines inserted/updated")

        # 5. Merge and match report
        cur.execute(MERGED)
        cur.execute("""SELECT count(*) FILTER (WHERE in_csv AND in_gtfs),
                              count(*) FILTER (WHERE in_csv AND NOT in_gtfs),
                              count(*) FILTER (WHERE in_gtfs AND NOT in_csv),
                              count(*) FILTER (WHERE geom IS NULL)
                       FROM merged""")
        both, csv_only, gtfs_only, no_geom = cur.fetchone()
        print(
            f"Match: in both files={both}, only CSV={csv_only}, only GTFS={gtfs_only}, no location (binned)={no_geom}"
        )
        if both == 0:
            sys.exit(
                "No match between StationId and stop_code. Probably need a different join key."
            )

        # 6. Stops
        n = upsert(
            cur,
            "stops",
            "station_id",
            ["station_id"] + STOP_COLS,
            "SELECT station_id, " + ", ".join(STOP_COLS) + " FROM merged",
            "geom IS NOT NULL",
        )
        cur.execute(
            "UPDATE stops SET updated_at = now() WHERE false"
        )  # Placeholder for future use
        print(f"stops: {n} lines inserted/updated")

        if args.gtfs_dir:
            load_route_snapshot(cur, args.gtfs_dir, args.gtfs_encoding)

        if args.prune:
            if not args.gtfs_dir:
                assert_no_rows(cur, """
                    SELECT sr.station_id FROM stop_routes sr
                    WHERE sr.station_id NOT IN (
                        SELECT station_id FROM merged WHERE geom IS NOT NULL
                    ) LIMIT 1
                """, "Cannot prune linked stops without a complete GTFS feed")
            cur.execute(
                "DELETE FROM stops WHERE station_id NOT IN (SELECT station_id FROM merged WHERE geom IS NOT NULL)"
            )
            print(f"stops: {cur.rowcount} lines deleted")

            print("Committing transaction...", flush=True)

            print("ETL completed and committed.", flush=True)


if __name__ == "__main__":
    main()
