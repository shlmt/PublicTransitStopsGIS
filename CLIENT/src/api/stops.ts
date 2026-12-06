import type { FeatureCollection, Point } from 'geojson'

export interface StopProperties {
  stop_id: number
  name: string
  station_type_code: number | null
  station_type_name: string | null
}

export interface StopsResponse extends FeatureCollection<
  Point,
  StopProperties
> {
  truncated: boolean
}

const CACHE_TTL_MS = 5 * 60 * 1000
const CACHE_MAX_ENTRIES = 50
const cache = new Map<string, { data: StopsResponse; expires: number }>()

export async function fetchStops(
  bounds: {
    min_lon: number
    min_lat: number
    max_lon: number
    max_lat: number
  },
  signal: AbortSignal
): Promise<StopsResponse> {
  const url = new URL(
    '/stops',
    import.meta.env.VITE_API_URL || 'http://localhost:8000'
  )
  for (const [key, value] of Object.entries(bounds)) {
    url.searchParams.set(key, String(value))
  }

  const key = url.search
  const cached = cache.get(key)
  if (cached && cached.expires > Date.now()) return cached.data

  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Stops request failed: ${response.status}`)
  const data = (await response.json()) as StopsResponse

  // Maps iterate in insertion order, so the first key is the oldest
  if (cache.size >= CACHE_MAX_ENTRIES)
    cache.delete(cache.keys().next().value as string)
  cache.set(key, { data, expires: Date.now() + CACHE_TTL_MS })
  return data
}

export interface StopRoute {
  route_number: string
  destination: string
  agency_id: string
  agency_name: string
}

// Routes change only with a new GTFS feed, so keep them for the whole session
const routesCache = new Map<number, StopRoute[]>()

export async function fetchStopRoutes(
  stopId: number,
  signal: AbortSignal
): Promise<StopRoute[]> {
  const cached = routesCache.get(stopId)
  if (cached) return cached

  const url = new URL(
    `/stops/${stopId}/routes`,
    import.meta.env.VITE_API_URL || 'http://localhost:8000'
  )
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`Routes request failed: ${response.status}`)
  const data = (await response.json()) as StopRoute[]
  routesCache.set(stopId, data)
  return data
}
