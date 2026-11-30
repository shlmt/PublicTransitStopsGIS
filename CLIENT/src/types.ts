import type { Feature, FeatureCollection, Point } from 'geojson'

// --- Branded IDs ---
type Brand<T, B extends string> = T & { readonly __brand: B }

export type StationId = Brand<number, 'StationId'>
export type GtfsStopId = Brand<string, 'GtfsStopId'>

// --- Shared types ---
export interface CodedName {
  code: number
  name: string
}

export type Wheelchair = 'yes' | 'no' | 'unknown'

export type Metro = 'באר שבע' | 'תל אביב' | 'לא ידוע' | 'חיפה' | 'ירושלים'

export type StopsTypes =
  | 'גבול תחנה מרכזית'
  | 'מוניות שירות'
  | 'רכבל - רציפים'
  | 'מרכזית רציפים'
  | 'תחנה תפעולית'
  | 'רכבת ישראל - רציפים'
  | 'גבול מחנה צבאי'
  | 'גבול תחנת רכבת'
  | 'תחנת התרעננות'
  | 'רכבל'
  | 'תחנה רגילה'
  | 'רכבת ישראל'
  | 'רכבת קלה - רציפים'
  | 'מטרונית / BRT'
  | 'גבול רק"ל'
  | 'מסוף'
  | 'רכבת קלה'

export type OperatorType =
  'רכבת' | 'רכבל' | 'מוניות' | 'מפעילי אוטובוסים' | 'רכבת קלה'

// --- Map data ---
export interface StopProps {
  id: number
  code: number
  name: string
  accessible: boolean
}

export interface StopBase {
  id: StationId
  gtfsId: GtfsStopId | null
  name: string
  wheelchair?: Wheelchair
}

// --- Stop details ---
export interface StopDetails extends StopBase {
  street: string | null
  platform: string | null

  city: CodedName
  metro: CodedName | null

  type: string | null
  operatorType: string | null
}

// --- GeoJSON ---
export type StopFeature = Feature<Point, StopProps>
export type StopsCollection = FeatureCollection<Point, StopProps>
