import csv
import os
import tempfile
import unittest
from contextlib import nullcontext
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import psycopg
from psycopg import sql

from etl.etl import CSV_COLS, load_route_snapshot, main


ROOT = Path(__file__).resolve().parents[1]


@unittest.skipUnless(os.environ.get("TEST_DATABASE_URL"), "TEST_DATABASE_URL is not set")
class RouteSnapshotTests(unittest.TestCase):
    def setUp(self):
        self.connection = psycopg.connect(os.environ["TEST_DATABASE_URL"])
        self.cursor = self.connection.cursor()
        schema = f"test_gtfs_{uuid4().hex}"
        self.cursor.execute(sql.SQL("CREATE SCHEMA {} ").format(sql.Identifier(schema)))
        self.cursor.execute(sql.SQL("SET LOCAL search_path TO {}, public").format(sql.Identifier(schema)))
        self.cursor.execute((ROOT / "db" / "schema.sql").read_text(encoding="utf-8"))
        self.cursor.execute("""
            INSERT INTO stops (station_id, geom)
            SELECT station_id, ST_SetSRID(ST_MakePoint(35, 32), 4326)
            FROM generate_series(1, 5) AS station_id
        """)
        self.cursor.execute("""
            CREATE TEMP TABLE gtfs_raw (stop_id text, stop_code text, location_type text);
            INSERT INTO gtfs_raw VALUES
                ('A', '1', '0'), ('A2', '1', '0'), ('B', '2', '0'),
                ('C', '3', '0'), ('D', '4', '0'), ('missing', '', '0');
            CREATE TEMP TABLE merged AS SELECT station_id, geom FROM stops;
        """)
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.addCleanup(self.connection.close)
        self.feed = Path(self.directory.name)
        self.write_feed("agency", ["agency_id", "agency_name"], [
            ["op1", 'First, "Operator"'], ["op2", "Second"]
        ])
        self.write_feed("routes", ["route_id", "agency_id", "route_short_name", "route_long_name", "route_type"], [
            ["r1", "op1", "1", "One", "3"],
            ["r2", "op2", "1", "Other", "3"],
            ["rail", "op1", "1", "Train", "2"],
        ])
        self.write_feed("trips", ["trip_id", "route_id"], [
            ["t1", "r1"], ["t2", "r1"], ["t3", "r1"],
            ["t4", "r1"], ["t5", "r1"], ["t6", "r2"], ["t7", "rail"],
        ])
        self.write_feed("stop_times", ["trip_id", "stop_id", "stop_sequence"], [
            ["t1", "A", "1"], ["t1", "B", "2"], ["t1", "C", "3"],
            ["t2", "A2", "1"], ["t2", "D", "2"],
            ["t3", "A", "1"], ["t3", "B", "2"],
            ["t4", "A", "1"], ["t4", "missing", "2"], ["t4", "C", "3"],
            ["t5", "C", "1"], ["t5", "B", "2"], ["t5", "A", "3"],
            ["t6", "A", "1"], ["t7", "B", "1"],
        ])
        self.write_feed("feed_info", ["feed_start_date", "feed_end_date"], [["20261126", "20261205"]])

    def write_feed(self, name, columns, rows):
        with (self.feed / f"{name}.txt").open("w", encoding="utf-8", newline="") as destination:
            writer = csv.writer(destination)
            writer.writerow(columns)
            writer.writerows(rows)

    def load(self):
        load_route_snapshot(self.cursor, self.feed, "utf-8")

    def clear_staging(self):
        self.cursor.execute("""
            DROP TABLE feed_agency, feed_routes, feed_trips, feed_stop_times,
                       feed_feed_info, feed_stop_map, feed_bus_stop_times,
                       feed_stop_routes, feed_next_stops
        """)

    def test_routes_and_next_stops(self):
        self.load()
        self.cursor.execute("SELECT station_id, route_id FROM stop_routes ORDER BY 1, 2")
        self.assertEqual(self.cursor.fetchall(), [(1, "r1"), (1, "r2"), (2, "r1"), (3, "r1"), (4, "r1")])
        self.cursor.execute("SELECT station_id, route_id, next_station_id FROM stop_route_next_stops ORDER BY 1, 2, 3")
        self.assertEqual(self.cursor.fetchall(), [
            (1, "r1", 2), (1, "r1", 4), (2, "r1", 1),
            (2, "r1", 3), (3, "r1", 2),
        ])
        self.cursor.execute("SELECT agency_name FROM agencies WHERE agency_id = 'op1'")
        self.assertEqual(self.cursor.fetchone()[0], 'First, "Operator"')
        self.cursor.execute("SELECT count(*) FROM stop_routes WHERE station_id = 5")
        self.assertEqual(self.cursor.fetchone()[0], 0)

    def test_failed_replacement_rolls_back(self):
        self.load()
        self.cursor.execute("SELECT count(*) FROM stop_route_next_stops")
        before = self.cursor.fetchone()[0]
        self.clear_staging()
        self.write_feed("feed_info", ["feed_start_date", "feed_end_date"], [["20261205", "20261126"]])
        with self.assertRaises(psycopg.Error):
            with self.connection.transaction():
                self.load()
        self.cursor.execute("SELECT count(*) FROM stop_route_next_stops")
        self.assertEqual(self.cursor.fetchone()[0], before)

    def test_replacement_removes_old_links(self):
        self.load()
        self.clear_staging()
        self.load()
        self.cursor.execute("SELECT count(*) FROM stop_route_next_stops")
        self.assertEqual(self.cursor.fetchone()[0], 5)
        self.clear_staging()
        self.write_feed("stop_times", ["trip_id", "stop_id", "stop_sequence"], [
            ["t1", "A", "1"], ["t1", "B", "2"],
        ])
        self.load()
        self.cursor.execute("SELECT station_id, route_id FROM stop_routes ORDER BY 1, 2")
        self.assertEqual(self.cursor.fetchall(), [(1, "r1"), (2, "r1")])
        self.cursor.execute("SELECT station_id, route_id, next_station_id FROM stop_route_next_stops")
        self.assertEqual(self.cursor.fetchall(), [(1, "r1", 2)])

    def test_main_import_and_legacy_mode(self):
        self.cursor.execute("DROP TABLE gtfs_raw, merged")
        self.write_feed("stops", ["stop_id", "stop_code", "stop_lat", "stop_lon", "location_type"], [
            ["A", "1", "32", "35", "0"], ["A2", "1", "32", "35", "0"],
            ["B", "2", "32", "35", "0"], ["C", "3", "32", "35", "0"],
            ["D", "4", "32", "35", "0"], ["missing", "", "32", "35", "0"],
        ])
        csv_path = self.feed / "stations.csv"
        with csv_path.open("w", encoding="utf-8", newline="") as destination:
            writer = csv.writer(destination, delimiter="|", quoting=csv.QUOTE_ALL)
            writer.writerow(CSV_COLS)
            writer.writerows([[station_id, "1", "City", "1", "Metro", "1", "Type", "1", "Operator", "32", "35"] for station_id in range(1, 5)])

        def run_main(option, path, *extra):
            arguments = ["etl.py", "--csv", str(csv_path), option, str(path), "--dsn", "unused", *extra]
            with patch("sys.argv", arguments), patch("etl.etl.psycopg.connect", return_value=nullcontext(self.connection)):
                main()

        run_main("--gtfs-dir", self.feed)
        self.cursor.execute("SELECT count(*) FROM stop_route_next_stops")
        self.assertEqual(self.cursor.fetchone()[0], 5)
        self.clear_staging()
        self.cursor.execute("DROP TABLE csv_raw, csv_clean, gtfs_raw, gtfs_clean, merged")
        run_main("--gtfs", self.feed / "stops.txt")
        self.cursor.execute("SELECT count(*) FROM stop_route_next_stops")
        self.assertEqual(self.cursor.fetchone()[0], 5)
        self.cursor.execute("DROP TABLE csv_raw, csv_clean, gtfs_raw, gtfs_clean, merged")
        self.write_feed("stops", ["stop_id", "stop_code", "stop_lat", "stop_lon", "location_type"], [
            ["A", "1", "32", "35", "0"], ["B", "2", "32", "35", "0"],
            ["C", "3", "32", "35", "0"],
        ])
        with csv_path.open("w", encoding="utf-8", newline="") as destination:
            writer = csv.writer(destination, delimiter="|", quoting=csv.QUOTE_ALL)
            writer.writerow(CSV_COLS)
            writer.writerows([[station_id, "1", "City", "1", "Metro", "1", "Type", "1", "Operator", "32", "35"] for station_id in range(1, 4)])
        with self.assertRaisesRegex(ValueError, "Cannot prune linked stops"):
            with self.connection.transaction():
                run_main("--gtfs", self.feed / "stops.txt", "--prune")
        self.cursor.execute("SELECT count(*) FROM stop_routes WHERE station_id = 4")
        self.assertEqual(self.cursor.fetchone()[0], 1)
        self.write_feed("stop_times", ["trip_id", "stop_id", "stop_sequence"], [
            ["t1", "A", "1"], ["t1", "B", "2"],
        ])
        run_main("--gtfs-dir", self.feed, "--prune")
        self.cursor.execute("SELECT count(*) FROM stops WHERE station_id = 4")
        self.assertEqual(self.cursor.fetchone()[0], 0)

    def test_missing_reference_is_rejected(self):
        self.write_feed("stop_times", ["trip_id", "stop_id", "stop_sequence"], [["unknown", "A", "1"]])
        with self.assertRaisesRegex(ValueError, "Stop time references missing trip"):
            self.load()

    def test_real_feed_sample(self):
        source = ROOT / "data" / "Gtfs_10_days"
        if not (source / "stop_times.txt").exists():
            self.skipTest("GTFS feed is not available")

        def read_rows(name):
            with (source / f"{name}.txt").open(encoding="utf-8-sig", newline="") as input_file:
                yield from csv.DictReader(input_file, strict=True)

        stop_times = []
        for row in read_rows("stop_times"):
            stop_times.append(row)
            if len(stop_times) == 1000:
                break
        trip_ids = {row["trip_id"] for row in stop_times}
        stop_ids = {row["stop_id"] for row in stop_times}
        trips = [row for row in read_rows("trips") if row["trip_id"] in trip_ids]
        routes = [row for row in read_rows("routes") if row["route_id"] in {trip["route_id"] for trip in trips}]
        agencies = [row for row in read_rows("agency") if row["agency_id"] in {route["agency_id"] for route in routes}]
        stops = [row for row in read_rows("stops") if row["stop_id"] in stop_ids]
        self.assertEqual({row["trip_id"] for row in trips}, trip_ids)
        self.assertEqual({row["stop_id"] for row in stops}, stop_ids)

        for name, columns, rows in [
            ("agency", ["agency_id", "agency_name"], agencies),
            ("routes", ["route_id", "agency_id", "route_short_name", "route_long_name", "route_type"], routes),
            ("trips", ["trip_id", "route_id"], trips),
            ("stop_times", ["trip_id", "stop_id", "stop_sequence"], stop_times),
        ]:
            self.write_feed(name, columns, [[row[column] for column in columns] for row in rows])
        self.cursor.execute("DROP TABLE gtfs_raw, merged")
        self.cursor.execute("DELETE FROM stops")
        self.cursor.execute("CREATE TEMP TABLE gtfs_raw (stop_id text, stop_code text, location_type text)")
        self.cursor.executemany("INSERT INTO gtfs_raw VALUES (%s, %s, %s)", [
            (row["stop_id"], row["stop_code"], row["location_type"]) for row in stops
        ])
        self.cursor.execute("""
            INSERT INTO stops (station_id, geom)
            SELECT DISTINCT stop_code::int, ST_SetSRID(ST_MakePoint(35, 32), 4326)
            FROM gtfs_raw WHERE stop_code ~ '^\\d+$' AND COALESCE(NULLIF(location_type, ''), '0') = '0'
        """)
        self.cursor.execute("CREATE TEMP TABLE merged AS SELECT station_id, geom FROM stops")
        self.load()
        self.cursor.execute("SELECT count(*) FROM stop_route_next_stops")
        self.assertGreater(self.cursor.fetchone()[0], 0)
        first_trip = stop_times[0]["trip_id"]
        first_route = next(row["route_id"] for row in trips if row["trip_id"] == first_trip)
        current_code = next(row["stop_code"] for row in stops if row["stop_id"] == stop_times[0]["stop_id"])
        next_code = next(row["stop_code"] for row in stops if row["stop_id"] == stop_times[1]["stop_id"])
        self.cursor.execute("""
            SELECT EXISTS (SELECT 1 FROM stop_route_next_stops
                           WHERE station_id = %s AND route_id = %s AND next_station_id = %s)
        """, (int(current_code), first_route, int(next_code)))
        self.assertTrue(self.cursor.fetchone()[0])


if __name__ == "__main__":
    unittest.main()