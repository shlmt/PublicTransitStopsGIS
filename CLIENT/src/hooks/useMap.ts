import type { RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import '@arcgis/map-components/components/arcgis-map'

import Basemap from '@arcgis/core/Basemap.js'
import Extent from '@arcgis/core/geometry/Extent.js'
import WebTileLayer from '@arcgis/core/layers/WebTileLayer.js'
import ArcGISMap from '@arcgis/core/Map.js'
import type MapView from '@arcgis/core/views/MapView.js'

import { ISRAEL_BOUNDS, MAP_TILE_URL } from '@/config/map'

export interface MapActions {
  zoomIn: () => void
  zoomOut: () => void
  resetView: () => void
}

export interface UseMapResult {
  containerRef: RefObject<HTMLDivElement | null>
  mapRef: RefObject<MapView | null>
  ready: boolean
  actions: MapActions
}

export function useMap(): UseMapResult {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<MapView | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    const map = new ArcGISMap({
      ground: 'world-elevation',
      basemap: new Basemap({
        baseLayers: [
          new WebTileLayer({
            urlTemplate: MAP_TILE_URL,
            copyright: 'CARTO, OpenStreetMap contributors',
          }),
        ],
      }),
    })
    const mapElement = document.createElement('arcgis-map')
    mapElement.map = map
    mapElement.extent = new Extent(ISRAEL_BOUNDS)
    mapElement.style.display = 'block'
    mapElement.style.width = '100%'
    mapElement.style.height = '100%'
    container.append(mapElement)
    let disposed = false
    mapElement
      .viewOnReady()
      .then(() => {
        if (disposed) return
        mapRef.current = mapElement.view
        setReady(true)
      })
      .catch((error: unknown) => {
        if (!disposed) console.error('Map failed to load', error)
      })

    return () => {
      disposed = true
      mapRef.current = null
      mapElement.remove()
    }
  }, [])

  const zoomIn = useCallback(() => {
    const view = mapRef.current
    if (view) void view.goTo({ zoom: view.zoom + 1 })
  }, [])
  const zoomOut = useCallback(() => {
    const view = mapRef.current
    if (view) void view.goTo({ zoom: view.zoom - 1 })
  }, [])
  const resetView = useCallback(() => {
    void mapRef.current?.goTo({
      target: new Extent(ISRAEL_BOUNDS),
      rotation: 0,
    })
  }, [])

  return {
    containerRef,
    mapRef,
    ready,
    actions: { zoomIn, zoomOut, resetView },
  }
}
