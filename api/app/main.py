from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware

from .config import settings
from .db import pool
from .routers import municipalities, search, stop_routes, stops


@asynccontextmanager
async def lifespan(app: FastAPI):
    pool.open()
    yield
    pool.close()


app = FastAPI(title="Bus Stops GIS API", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_methods=["GET"],
    allow_headers=["*"],
)
# Boundaries are ~2 MB of GeoJSON; gzip brings them to ~0.5 MB
app.add_middleware(GZipMiddleware, minimum_size=1000)
app.include_router(stops.router)
app.include_router(stop_routes.router)
app.include_router(search.router)
app.include_router(municipalities.router)


@app.get("/health")
def health():
    return {"ok": True}
