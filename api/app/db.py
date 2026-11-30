from psycopg_pool import ConnectionPool

from .config import settings

# open=False: the pool is opened in the lifespan handler, not at import time
pool = ConnectionPool(settings.database_url, min_size=1, max_size=5, open=False)


def get_conn():
    """Dependency: borrows a connection from the pool and returns it after the request."""
    with pool.connection() as conn:
        yield conn
