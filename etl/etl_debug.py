
"""
ETL Debugger
run the Pipeline of etl.py step by step,
and shows the first 20 lines of each step.

no writing to the fixed tables in the database.
"""

import argparse
import os
from pathlib import Path

import psycopg

from etl import (
    CSV_COLS,
    GTFS_KNOWN,
    GTFS_REQUIRED,
    LOOKUPS,
    CLEAN_CSV,
    CLEAN_GTFS,
    MERGED,
    STOP_COLS,
    read_header,
    copy_flexible,
    copy_gtfs,
    create_text_table,
    load_route_snapshot,
)

# settings
parser = argparse.ArgumentParser(description="Visual step-by-step ETL debugger")
parser.add_argument("--csv", default="data/bus_stops_israel.csv")
parser.add_argument("--gtfs-dir", type=Path, default=Path("data/Gtfs_10_days"))
parser.add_argument("--dsn", default=os.environ.get("DATABASE_URL"))
parser.add_argument("--csv-encoding", default="utf-8-sig")
parser.add_argument("--gtfs-encoding", default="utf-8-sig")
args = parser.parse_args()
if not args.dsn:
    parser.error("Missing --dsn or DATABASE_URL")

CSV_PATH = args.csv
GTFS_DIR = args.gtfs_dir

LIMIT = 20


def show(cur, title, query):
    """מריץ SELECT ומציג עד 20 שורות."""
    print(f"\n{'=' * 70}")
    print(title)
    print("=" * 70)

    cur.execute(query)
    columns = [desc.name for desc in cur.description]
    rows = cur.fetchmany(LIMIT)

    print(f"col: {columns}")
    print(f"found {len(rows)} lines for show\n")

    for i, row in enumerate(rows, 1):
        print(f"{i:02}. {row}")


# %% 1. reading file headers

gtfs_path = GTFS_DIR / "stops.txt"
gtfs_header = read_header(gtfs_path, args.gtfs_encoding, ",")

missing = [c for c in GTFS_REQUIRED if c not in gtfs_header]
if missing:
    raise ValueError(f"Missing GTFS columns: {missing}")

gtfs_cols = gtfs_header + [
    c for c in GTFS_KNOWN if c not in gtfs_header
]

print("CSV columns:", CSV_COLS)
print("GTFS columns:", gtfs_header)


# %% 2. raw loading into TEMP tables

conn = psycopg.connect(args.dsn)
cur = conn.cursor()

try:
    create_text_table(cur, "csv_raw", CSV_COLS)

    copy_flexible(
        cur, "csv_raw", CSV_PATH, args.csv_encoding, CSV_COLS, "|", quoted_fields=True
    )

    create_text_table(cur, "gtfs_raw", gtfs_cols)

    copy_gtfs(cur, "gtfs_raw", gtfs_path, args.gtfs_encoding, gtfs_header)

    show(cur, "CSV RAW – row stations data",
         "SELECT * FROM csv_raw LIMIT 20")

    show(cur, "GTFS RAW – raw GTFS data",
         "SELECT * FROM gtfs_raw LIMIT 20")


    # %% 3. cleaning and type conversion – CSV

    cur.execute(CLEAN_CSV)

    show(cur, "CSV CLEAN – after cleaning and type conversion",
         "SELECT * FROM csv_clean LIMIT 20")


    # %% 4. cleaning and type conversion – GTFS

    cur.execute(CLEAN_GTFS)

    show(cur, "GTFS CLEAN – after cleaning and type conversion",
         "SELECT * FROM gtfs_clean LIMIT 20")


    # %% 5. consistency checks

    def inspect_functional(cur, key, deps):
        cur.execute(f"""
            SELECT
                {key},
                COUNT(DISTINCT ({deps})) AS variations
            FROM csv_clean
            WHERE {key} IS NOT NULL
            GROUP BY {key}
            HAVING COUNT(DISTINCT ({deps})) > 1
            ORDER BY variations DESC
            LIMIT 20
        """)

        print(f"\nInspecting {key} -> {deps}")

        for row in cur.fetchall():
            print(row)


    inspect_functional(cur, "city_code", "city_name, metro_code")

    for table, (code, name) in LOOKUPS.items():
        inspect_functional(cur, code, name)
    
# %% 6. code tables – visualization only

    for table, (code, name) in LOOKUPS.items():
        show(
            cur,
            f"{table} – unique data for the code table",
            f"""
                SELECT DISTINCT
                    {code} AS code,
                    {name} AS name
                FROM csv_clean
                WHERE {code} IS NOT NULL
                  AND {name} IS NOT NULL
                LIMIT 20
            """
        )

    show(
        cur,
        "CITIES – unique data for the cities table",
        """
            SELECT DISTINCT
                city_code AS code,
                city_name AS name,
                metro_code AS metropolitan_code
            FROM csv_clean
            WHERE city_code IS NOT NULL
              AND city_name IS NOT NULL
            LIMIT 20
        """
    )


    # %% 7. merging CSV and GTFS

    cur.execute(MERGED)

    show(cur, "MERGED – after FULL JOIN",
         "SELECT * FROM merged LIMIT 20")

    cur.execute("""
        SELECT
            count(*) FILTER (WHERE in_csv AND in_gtfs),
            count(*) FILTER (WHERE in_csv AND NOT in_gtfs),
            count(*) FILTER (WHERE in_gtfs AND NOT in_csv),
            count(*) FILTER (WHERE geom IS NULL)
        FROM merged
    """)

    both, csv_only, gtfs_only, no_geom = cur.fetchone()

    print("\nMatch report:")
    print(f"In both files: {both}")
    print(f"Only CSV: {csv_only}")
    print(f"Only GTFS: {gtfs_only}")
    print(f"No location: {no_geom}")


    # %% 8. preparing data for the STOPS table – without INSERT

    show(
        cur,
        "STOPS – data intended for the stops table",
        f"""
            SELECT station_id, {", ".join(STOP_COLS)}
            FROM merged
            WHERE geom IS NOT NULL
            LIMIT 20
        """
    )

    print("\nStep 9. Route snapshot (temporary only)")
    load_route_snapshot(cur, GTFS_DIR, args.gtfs_encoding, persist_snapshot=False)

    show(cur, "AGENCIES - temporary preview",
         "SELECT * FROM feed_agency LIMIT 20")
    show(cur, "BUS ROUTES - temporary preview",
         "SELECT * FROM feed_routes WHERE route_type::int = 3 LIMIT 20")
    show(cur, "STOP ROUTES - temporary preview",
         "SELECT * FROM feed_stop_routes LIMIT 20")
    show(cur, "NEXT STOPS - temporary preview",
         "SELECT * FROM feed_next_stops LIMIT 20")

    cur.execute("SELECT count(*) FROM feed_stop_routes")
    stop_route_count = cur.fetchone()[0]
    cur.execute("SELECT count(*) FROM feed_next_stops")
    next_stop_count = cur.fetchone()[0]
    print("\nRoute summary:")
    print(f"Stop-route links: {stop_route_count}")
    print(f"Next-stop links: {next_stop_count}")

    print("\nPipeline Debug finished successfully.")
    print("No writing to the permanent tables was performed.")

except Exception as e:
    print(f"An error occurred: {e}")

finally:
    # ROLLBACK also discards any temporary changes in the transaction.
    conn.rollback()
    cur.close()
    conn.close()
    print("\nConnection closed. All temporary tables were discarded.")
