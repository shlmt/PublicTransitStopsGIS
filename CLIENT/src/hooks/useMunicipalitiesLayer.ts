import type { RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { watch } from '@arcgis/core/core/reactiveUtils.js'
import Point from '@arcgis/core/geometry/Point.js'
import Polygon from '@arcgis/core/geometry/Polygon.js'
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

// --- Stop counts: a circle at the visual center of each boundary, the number inside ---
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
    {
      type: 'size',
      field: 'stop_count',
      stops: [
        { value: 1, size: 20 },
        { value: 100, size: 25 },
        { value: 1000, size: 32 },
        { value: 2500, size: 36 },
      ],
    },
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
          if (p.stop_count > 0)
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
        })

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

        const findPlace = async (
          x: number,
          y: number,
          include: FeatureLayer[]
        ) => {
          const result = await view.hitTest({ x, y }, { include })
          const hit = result.results.find((item) => item.type === 'graphic')
          return hit?.type === 'graphic'
            ? (hit.graphic.attributes as PlaceAttributes)
            : null
        }

        // Zoomed out, a click on a boundary or its circle opens the info panel and fits the map
        // to it; a click on empty map closes it. Zoomed in, clicks belong to the stops.
        let clickSequence = 0
        handles.push(
          view.on('click', async (event) => {
            if (view.zoom >= STOPS_MIN_ZOOM) return
            const current = ++clickSequence
            const place = await findPlace(event.x, event.y, [
              countsLayer,
              boundaryLayer,
            ])
            if (disposed || current !== clickSequence) return
            const polygon = place && polygonsByIdRef.current.get(place.id)
            highlight(polygon ?? null)
            setSelected(place && polygon ? { id: place.id } : null)
            if (polygon) void view.goTo({ target: polygon }, { duration: 700 })
          })
        )

        // Hovering a circle tells which place it belongs to (the circle has no name of its own)
        let hoverSequence = 0
        const hideTip = () => {
          hoverSequence++
          if (view.container) view.container.style.cursor = ''
          setCircleTip(null)
        }
        handles.push(
          view.on('pointer-move', async (event) => {
            if (!countsLayer.visible) return
            const current = ++hoverSequence
            const place = await findPlace(event.x, event.y, [countsLayer])
            if (disposed || current !== hoverSequence) return
            if (view.container)
              view.container.style.cursor = place ? 'pointer' : ''
            setCircleTip(
              place
                ? {
                    x: event.x,
                    y: event.y,
                    name: place.name,
                    kind: place.kind,
                    stop_count: place.stop_count,
                  }
                : null
            )
          }),
          view.on('pointer-leave', hideTip),
          view.on('drag', hideTip),
          view.on('mouse-wheel', hideTip)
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
