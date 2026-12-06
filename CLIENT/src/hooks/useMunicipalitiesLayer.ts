import type { RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { watch } from '@arcgis/core/core/reactiveUtils.js'
import Point from '@arcgis/core/geometry/Point.js'
import Polygon from '@arcgis/core/geometry/Polygon.js'
import {
  geographicToWebMercator,
  webMercatorToGeographic,
} from '@arcgis/core/geometry/support/webMercatorUtils.js'
import Graphic from '@arcgis/core/Graphic.js'
import FeatureLayer from '@arcgis/core/layers/FeatureLayer.js'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer.js'
import LabelClass from '@arcgis/core/layers/support/LabelClass.js'
import UniqueValueRenderer from '@arcgis/core/renderers/UniqueValueRenderer.js'
import SimpleFillSymbol from '@arcgis/core/symbols/SimpleFillSymbol.js'
import SimpleMarkerSymbol from '@arcgis/core/symbols/SimpleMarkerSymbol.js'
import TextSymbol from '@arcgis/core/symbols/TextSymbol.js'
import type MapView from '@arcgis/core/views/MapView.js'

import type { PlaceRef } from '@/api/municipalities'
import { fetchMunicipalities } from '@/api/municipalities'
import { STOPS_MIN_ZOOM } from '@/config/map'

const WGS84 = { wkid: 4326 }
const NO_JURISDICTION = 'ללא שיפוט'

// Stop-count circles appear from this zoom (city level) until the stops themselves take over
const COUNTS_MIN_ZOOM = 11

/** What the pointer is over: a stop-count circle, in screen coordinates of the map */
export interface CircleTip {
  x: number
  y: number
  name: string
  kind: string
  stop_count: number
}

interface PlaceAttributes {
  id: string
  name: string
  kind: string
  stop_count: number
}

/** A stop-count circle as the pointer tests see it: where it is and how big it is drawn */
interface Circle extends PlaceAttributes {
  point: Point // Web Mercator, so the view can place it on screen
  radius: number // screen pixels
}

/** A boundary as the pointer tests see it */
interface Shape {
  id: string
  polygon: Polygon
  area: number // extent area, only to prefer the smaller of nested boundaries
}

export interface MunicipalityLayersVisibility {
  boundaries: boolean
  counts: boolean
}

type Rgb = [number, number, number]
const TEAL: Rgb = [11, 107, 93]
const SAGE: Rgb = [96, 128, 121]
const GREY: Rgb = [140, 150, 148]

// --- Boundary styles: cities and settlements stand out, larger units recede ---
const fill = (
  rgb: Rgb,
  fillAlpha: number,
  width: number,
  style: 'solid' | 'short-dash' | 'dot' = 'solid'
) =>
  new SimpleFillSymbol({
    color: [...rgb, fillAlpha],
    outline: { color: [...rgb, 0.85], width, style },
  })

const boundaryRenderer = new UniqueValueRenderer({
  field: 'kind',
  defaultSymbol: fill(TEAL, 0.05, 1.2),
  uniqueValueInfos: [
    { value: 'עירייה', symbol: fill(TEAL, 0.07, 1.4) },
    { value: 'מועצה מקומית', symbol: fill(TEAL, 0.05, 1.2) },
    { value: 'מועצה מקומית תעשייתית', symbol: fill(TEAL, 0.04, 1) },
    { value: 'יישוב', symbol: fill(TEAL, 0.05, 1) },
    { value: 'מועצה אזורית', symbol: fill(SAGE, 0.02, 0.9, 'short-dash') },
    { value: NO_JURISDICTION, symbol: fill(GREY, 0, 0.8, 'dot') },
  ],
})

// --- Stop counts: a circle at the label point of each boundary, the number inside ---
// Marker sizes are in points. The pointer tests below need the drawn size too, so both use this.
const CIRCLE_SIZE_STOPS = [
  { value: 1, size: 20 },
  { value: 100, size: 25 },
  { value: 1000, size: 32 },
  { value: 2500, size: 36 },
]
const PT_TO_PX = 4 / 3
const HIT_SLACK_PX = 2 // forgiving: a circle is a small target

const circleRadiusPx = (count: number) => {
  const stops = CIRCLE_SIZE_STOPS
  let size = stops[stops.length - 1].size
  if (count <= stops[0].value) size = stops[0].size
  else
    for (let i = 1; i < stops.length; i++) {
      if (count <= stops[i].value) {
        const [a, b] = [stops[i - 1], stops[i]]
        size =
          a.size + ((b.size - a.size) * (count - a.value)) / (b.value - a.value)
        break
      }
    }
  return (size * PT_TO_PX) / 2 + HIT_SLACK_PX
}

const circle = (rgb: Rgb) =>
  new SimpleMarkerSymbol({
    style: 'circle',
    color: [...rgb, 0.92],
    outline: { color: [255, 255, 255, 1], width: 1.5 },
  })

const countsRenderer = new UniqueValueRenderer({
  field: 'muted',
  defaultSymbol: circle(TEAL),
  uniqueValueInfos: [
    { value: 0, symbol: circle(TEAL) },
    // Regional councils and "no jurisdiction" areas recede, like their boundaries
    { value: 1, symbol: circle(SAGE) },
  ],
  // Bigger places get a bigger circle; 4 digits still fit in the largest one
  visualVariables: [
    { type: 'size', field: 'stop_count', stops: CIRCLE_SIZE_STOPS },
  ],
})

const countLabels = [
  new LabelClass({
    labelExpressionInfo: { expression: 'Text($feature.stop_count)' },
    labelPlacement: 'center-center',
    // Every circle is drawn, so every number must be too
    deconflictionStrategy: 'none',
    symbol: new TextSymbol({
      color: [255, 255, 255, 1],
      font: { family: 'Arial Unicode MS', size: 9.5, weight: 'bold' },
    }),
  }),
]

const highlightSymbols = [
  // a soft white glow under the outline keeps it readable on any basemap
  new SimpleFillSymbol({
    color: [0, 0, 0, 0],
    outline: { color: [255, 255, 255, 0.9], width: 6 },
  }),
  new SimpleFillSymbol({
    color: [...TEAL, 0.12],
    outline: { color: [...TEAL, 1], width: 2.75 },
  }),
]

const toPolygon = (coordinates: number[][][][]) =>
  // The API returns ArcGIS ring order (outer clockwise, holes counter-clockwise),
  // so all rings of all parts can go into one polygon
  new Polygon({ rings: coordinates.flat(), spatialReference: WGS84 })

/**
 * Draws jurisdiction boundaries, and at city-level zoom a circle with the number of stops in
 * each one (until the stops themselves are shown). Both layers can be switched off.
 * Clicking a boundary, or choosing a city in the search, highlights it and fits the map to it.
 */
export function useMunicipalitiesLayer(
  mapRef: RefObject<MapView | null>,
  ready: boolean,
  visibility: MunicipalityLayersVisibility
) {
  const polygonsRef = useRef(new Map<number, Polygon>()) // by city code
  const polygonsByIdRef = useRef(new Map<string, Polygon>())
  const idByCityRef = useRef(new Map<number, string>())
  // The place shown in the info panel, and the circle under the pointer (for its tooltip)
  const [selected, setSelected] = useState<PlaceRef | null>(null)
  const [circleTip, setCircleTip] = useState<CircleTip | null>(null)
  const highlightRef = useRef<GraphicsLayer | null>(null)
  const visibilityRef = useRef(visibility)
  // Re-applies visibility once the layers exist; set by the effect that creates them
  const applyRef = useRef<(() => void) | null>(null)

  const highlight = useCallback((polygon: Polygon | null) => {
    const layer = highlightRef.current
    if (!layer) return
    layer.removeAll()
    if (polygon)
      layer.addMany(
        highlightSymbols.map(
          (symbol) => new Graphic({ geometry: polygon, symbol })
        )
      )
  }, [])

  useEffect(() => {
    visibilityRef.current = visibility
    applyRef.current?.()
  }, [visibility])

  useEffect(() => {
    const view = mapRef.current
    if (!view || !ready || !view.map) return
    const map = view.map

    const highlightLayer = new GraphicsLayer({ listMode: 'hide' })
    highlightRef.current = highlightLayer
    let boundaries: FeatureLayer | null = null
    let counts: FeatureLayer | null = null
    let disposed = false
    const handles: { remove: () => void }[] = []

    void fetchMunicipalities()
      .then((data) => {
        if (disposed) return
        const polygonGraphics: Graphic[] = []
        const countGraphics: Graphic[] = []
        const circles: Circle[] = []
        const shapes: Shape[] = []
        data.features.forEach(({ geometry, properties: p }, index) => {
          if (!geometry) return
          const polygon = toPolygon(geometry.coordinates)
          polygonsByIdRef.current.set(p.id, polygon)
          if (p.city_code != null) {
            polygonsRef.current.set(p.city_code, polygon)
            idByCityRef.current.set(p.city_code, p.id)
          }
          const attributes = {
            oid: index + 1,
            id: p.id,
            name: p.name,
            kind: p.kind,
            city_code: p.city_code,
            stop_count: p.stop_count,
          }
          polygonGraphics.push(new Graphic({ geometry: polygon, attributes }))
          const extent = polygon.extent
          shapes.push({
            id: p.id,
            polygon,
            area: extent
              ? (extent.xmax - extent.xmin) * (extent.ymax - extent.ymin)
              : 0,
          })
          if (p.stop_count > 0) {
            circles.push({
              id: p.id,
              name: p.name,
              kind: p.kind,
              stop_count: p.stop_count,
              point: geographicToWebMercator(
                new Point({
                  longitude: p.label[0],
                  latitude: p.label[1],
                  spatialReference: WGS84,
                })
              ) as Point,
              radius: circleRadiusPx(p.stop_count),
            })
            countGraphics.push(
              new Graphic({
                geometry: new Point({
                  longitude: p.label[0],
                  latitude: p.label[1],
                  spatialReference: WGS84,
                }),
                attributes: {
                  ...attributes,
                  muted:
                    p.kind === 'מועצה אזורית' || p.kind === NO_JURISDICTION
                      ? 1
                      : 0,
                },
              })
            )
          }
        })
        // Smallest first: a city inside a regional council must win over the council
        shapes.sort((a, b) => a.area - b.area)

        const fields = [
          { name: 'oid', type: 'oid' as const },
          { name: 'id', type: 'string' as const },
          { name: 'name', type: 'string' as const },
          { name: 'kind', type: 'string' as const },
          { name: 'city_code', type: 'integer' as const },
          { name: 'stop_count', type: 'integer' as const },
        ]
        const boundaryLayer = new FeatureLayer({
          title: 'גבולות שיפוט',
          source: polygonGraphics,
          objectIdField: 'oid',
          fields,
          outFields: ['*'],
          geometryType: 'polygon',
          spatialReference: WGS84,
          renderer: boundaryRenderer,
          popupEnabled: false,
        })
        const countsLayer = new FeatureLayer({
          title: 'מספר תחנות',
          source: countGraphics,
          objectIdField: 'oid',
          fields: [
            ...fields,
            { name: 'muted', type: 'small-integer' as const },
          ],
          outFields: ['*'],
          geometryType: 'point',
          spatialReference: WGS84,
          renderer: countsRenderer,
          labelingInfo: countLabels,
          popupEnabled: false,
        })
        boundaries = boundaryLayer
        counts = countsLayer
        // Index 0..2: under any layer already on the map (the stops)
        map.addMany([boundaryLayer, highlightLayer, countsLayer], 0)

        // The user's choice, and for the counts also the zoom range between
        // city level and the zoom where the stops appear
        const apply = () => {
          const { boundaries: showBoundaries, counts: showCounts } =
            visibilityRef.current
          boundaryLayer.visible = showBoundaries
          highlightLayer.visible = showBoundaries
          countsLayer.visible =
            showCounts &&
            view.zoom >= COUNTS_MIN_ZOOM &&
            view.zoom < STOPS_MIN_ZOOM
        }
        applyRef.current = apply
        handles.push(watch(() => view.zoom, apply, { initial: true }))

        // The pointer tests are plain geometry on data we already hold. ArcGIS's own hitTest
        // took 0.3 to 1 s per call (even on empty map), which made the tooltip lag.
        const circleAt = (x: number, y: number): Circle | null => {
          let best: Circle | null = null
          let bestScore = Infinity
          for (const circle of circles) {
            const screen = view.toScreen(circle.point)
            if (!screen) continue
            const score = Math.hypot(screen.x - x, screen.y - y) / circle.radius
            if (score <= 1 && score < bestScore) {
              best = circle
              bestScore = score
            }
          }
          return best
        }
        const boundaryAt = (x: number, y: number): string | null => {
          const mapPoint = view.toMap({ x, y })
          if (!mapPoint) return null
          const point = webMercatorToGeographic(mapPoint) as Point
          const shape = shapes.find(
            ({ polygon }) =>
              polygon.extent?.contains(point) && polygon.contains(point)
          )
          return shape?.id ?? null
        }

        // Zoomed out, a click on a boundary or its circle opens the info panel and fits the map
        // to it; a click on empty map closes it. Zoomed in, clicks belong to the stops.
        handles.push(
          view.on('click', (event) => {
            if (view.zoom >= STOPS_MIN_ZOOM) return
            const id =
              (countsLayer.visible && circleAt(event.x, event.y)?.id) ||
              (boundaryLayer.visible && boundaryAt(event.x, event.y)) ||
              null
            const polygon = id ? polygonsByIdRef.current.get(id) : null
            highlight(polygon ?? null)
            setSelected(id && polygon ? { id } : null)
            if (polygon) void view.goTo({ target: polygon }, { duration: 700 })
          })
        )

        // Hovering a circle tells which place it belongs to (the circle has no name of its own).
        // At most one test per frame, however fast the pointer moves.
        let frame = 0
        let pointer: { x: number; y: number } | null = null
        const hover = () => {
          frame = 0
          if (!pointer || !countsLayer.visible) return
          const circle = circleAt(pointer.x, pointer.y)
          if (view.container)
            view.container.style.cursor = circle ? 'pointer' : ''
          setCircleTip(
            circle
              ? {
                  x: pointer.x,
                  y: pointer.y,
                  name: circle.name,
                  kind: circle.kind,
                  stop_count: circle.stop_count,
                }
              : null
          )
        }
        const hideTip = () => {
          pointer = null
          if (view.container) view.container.style.cursor = ''
          setCircleTip(null)
        }
        handles.push(
          view.on('pointer-move', (event) => {
            pointer = { x: event.x, y: event.y }
            frame ||= requestAnimationFrame(hover)
          }),
          view.on('pointer-leave', hideTip),
          view.on('drag', hideTip),
          view.on('mouse-wheel', hideTip),
          { remove: () => cancelAnimationFrame(frame) }
        )
      })
      .catch((error: unknown) => {
        if (!disposed) console.error('Failed to load city boundaries', error)
      })

    const polygons = polygonsRef.current
    const polygonsById = polygonsByIdRef.current
    const idByCity = idByCityRef.current
    return () => {
      disposed = true
      handles.forEach((handle) => handle.remove())
      applyRef.current = null
      highlightRef.current = null
      polygons.clear()
      polygonsById.clear()
      idByCity.clear()
      for (const layer of [boundaries, highlightLayer, counts]) {
        if (!layer) continue
        map.remove(layer)
        layer.destroy()
      }
    }
  }, [mapRef, ready, highlight])

  /**
   * Highlights the boundary of a city and opens its info panel. Returns the boundary for the
   * map to fit, or null if the city has none (the panel then describes it by city code).
   */
  const focusCity = useCallback(
    (cityCode: number) => {
      const polygon = polygonsRef.current.get(cityCode) ?? null
      const id = idByCityRef.current.get(cityCode)
      highlight(polygon)
      setSelected(id !== undefined ? { id } : { cityCode })
      return polygon
    },
    [highlight]
  )
  const clearFocus = useCallback(() => {
    highlight(null)
    setSelected(null)
  }, [highlight])

  return { focusCity, clearFocus, selected, circleTip }
}
