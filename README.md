# Israel Public Transit GIS Platform

An end-to-end spatial data platform and interactive web map for analyzing public transit stops, network connectivity, and terrain elevation across Israel.

Designed for high-performance spatial querying, large-scale data ingestion, and interactive GIS visualization.

---

## 🌟 Key Features

- **Automated Spatial ETL Pipeline:** Ingests, normalizes, deduplicates, and fuses national GTFS feeds with administrative transit datasets into PostGIS with transactional integrity.
- **Dual-Coordinate Spatial Architecture:** Maintains dual geometries (`WGS 84 / EPSG:4326` for visualization & web mapping, `Israel TM / EPSG:2039` for meter-accurate distance and buffer calculations) with GiST indexing.
- **Network Graph Foundations:** Maps transit route topology, transit agencies, and consecutive stop sequences across the entire national network.
- **High-Performance Spatial API:** Asynchronous REST API delivering indexed spatial queries, filtering, and stop metadata with sub-second response times.
- **Unified Israel-Only Search:** One search box for stop names, station numbers, and cities from DB, with optional address and street geocoding through the ArcGIS World Geocoder restricted to Israel.
- **Interactive Geospatial Web App:** Modern, responsive mapping client built with ArcGIS SDK, featuring custom tooltips, elevation profiling, and the unified search.

---

## 🛠 Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 19, TypeScript, ArcGIS SDK for JavaScript (`@arcgis/core`), Vite |
| **Backend & API** | Python, FastAPI, Psycopg 3 (Async Connection Pooling), Pydantic |
| **Spatial Database** | PostgreSQL, PostGIS (GiST Indexing, EPSG:4326 / EPSG:2039) |
| **Data & ETL** | Python, GTFS Feed Parsing, Spatial SQL |
| **Analysis & Tooling** | QGIS, Esri Calcite Components |

---

## 🏗 System Architecture

```text
[ National GTFS & CSV Feeds ]
              │
              ▼
    [ Python ETL Pipeline ]
              │ (Clean, Validate, Upsert)
              ▼
   [ PostgreSQL + PostGIS ]  ◄── (Spatial Views & Analysis) ──►  [ QGIS ]
              │
              ▼
       [ FastAPI REST API ]  (Async Pool / Geospatial Queries)
              │
              ▼
  [ React + ArcGIS SDK Web App ] (Interactive Map, Elevation & Spatial Exploration)
```
---

## 📊 Scale & Engineering Highlights

- **34,000+ Transit Stops:** Cleaned, geocoded, and spatially indexed with zero data loss.
- **Data Quality & Resilience:** Resilient handling of malformed coordinates, inconsistent municipality naming, and missing feed references.
- **Spatial Optimization:** Offloads heavy geometric computations and spatial relationship queries directly to PostGIS via parameterized SQL.
- **Modern Codebase:** Fully typed (TypeScript / Python type hints), modular structure, and strict linting/formatting standards.

## 🚀 Quickstart

### Prerequisites

- Python 3.11+
- Node.js 20+
- PostgreSQL with PostGIS extension

### 1. Database & ETL
```
# Initialize schema
psql -d <db_name> -f db/schema.sql

# Run ETL pipeline
python etl/etl.py --csv data/bus_stops_israel.csv --gtfs-dir data/Gtfs_10_days --dsn postgresql://user:pass@localhost:5432/db_name
```

### 2. Backend API
```
cd api
pip install -r requirements.txt
uvicorn app.main:app --reload
```
### 3. Frontend Client
```
cd client
npm install
npm run dev
```

**Optional: address search.** Create `client/.env.local` (see `client/.env.example`):
```
VITE_ARCGIS_API_KEY=your_arcgis_api_key
```

<img width="1750" height="842" alt="image" src="https://github.com/user-attachments/assets/e5306160-7409-4ee8-80ae-619df9247e1e" />
<img width="1312" height="893" alt="image" src="https://github.com/user-attachments/assets/5f837c7d-c7ea-47a2-b08f-b3a83565f582" />

