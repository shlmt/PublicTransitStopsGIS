import type { FeatureCollection, MultiPolygon } from 'geojson'

export type MunicipalityKind =
  | 'עירייה'
  | 'מועצה מקומית'
  | 'מועצה מקומית תעשייתית'
  | 'מועצה אזורית'
  | 'יישוב'
  | 'ללא שיפוט'

export interface MunicipalityProperties {
  id: string
  name: string
  kind: MunicipalityKind
  parent_name: string | null
  city_code: number | null
  stop_count: number
  /** Where the stop-count circle sits [lon, lat]: inside the boundary, away from its edges */
  label: [number, number]
}

export type MunicipalitiesResponse = FeatureCollection<
  MultiPolygon,
  MunicipalityProperties
>

const apiUrl = (path: string) =>
  new URL(path, import.meta.env.VITE_API_URL || 'http://localhost:8000')

// "No jurisdiction" areas are named "ללא שיפוט - אזור X": the kind already says it
export const displayName = (name: string) =>
  name.replace(/^ללא שיפוט\s*-\s*/, '')

// Boundaries change only with a new ETL run: load them once per session
let request: Promise<MunicipalitiesResponse> | null = null

export function fetchMunicipalities(): Promise<MunicipalitiesResponse> {
  request ??= (async () => {
    const response = await fetch(apiUrl('/municipalities'))
    if (!response.ok)
      throw new Error(`Municipalities request failed: ${response.status}`)
    return (await response.json()) as MunicipalitiesResponse
  })().catch((error: unknown) => {
    request = null // allow a retry on the next call
    throw error
  })
  return request
}

/** A place to describe: a boundary by id, or a city without a boundary by its city code */
export interface PlaceRef {
  id?: string
  cityCode?: number
}

export const placeKey = (place: PlaceRef) =>
  place.id ?? `city:${place.cityCode}`

export interface MunicipalitySummary {
  name: string
  name_en: string | null
  kind: MunicipalityKind | null
  parent_name: string | null
  city_code: number | null
  metropolitan_area: string | null
  area_km2: number | null
  stop_count: number
  by_type: { name: string; count: number }[]
  operators: {
    agency_id: string
    name: string
    routes: number
    stops: number
  }[]
  route_count: number
  wheelchair: { yes: number; no: number; unknown: number }
  busiest_stop: { id: number; name: string | null; routes: number } | null
}

// Changes only with a new ETL run or GTFS feed, so keep it for the whole session
const summaries = new Map<string, MunicipalitySummary>()

export async function fetchMunicipalitySummary(
  place: PlaceRef,
  signal: AbortSignal
): Promise<MunicipalitySummary> {
  const key = placeKey(place)
  const cached = summaries.get(key)
  if (cached) return cached

  const url = apiUrl('/municipalities/summary')
  if (place.id !== undefined) url.searchParams.set('id', place.id)
  else url.searchParams.set('city_code', String(place.cityCode))
  const response = await fetch(url, { signal })
  if (!response.ok)
    throw new Error(`Summary request failed: ${response.status}`)
  const data = (await response.json()) as MunicipalitySummary
  summaries.set(key, data)
  return data
}
