import type { RefObject } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { watch } from '@arcgis/core/core/reactiveUtils.js'
import type Extent from '@arcgis/core/geometry/Extent.js'
import { webMercatorToGeographic } from '@arcgis/core/geometry/support/webMercatorUtils.js'
import Graphic from '@arcgis/core/Graphic.js'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer.js'
import type MapView from '@arcgis/core/views/MapView.js'

import type { StopProperties } from '@/api/stops'
import { fetchStops } from '@/api/stops'
import { STOPS_MIN_ZOOM } from '@/config/map'

export interface SelectedStop extends StopProperties {
  longitude: number
  latitude: number
}

export interface Hovered {
  x: number
  y: number
  props: StopProperties
  pinned: boolean
}

export function useStopsLayer(
  mapRef: RefObject<MapView | null>,
  ready: boolean,
  selectingStop: boolean,
  onStopSelected: (stop: SelectedStop) => void
) {
  const [hovered, setHovered] = useState<Hovered | null>(null)
  const selectionRef = useRef({ selectingStop, onStopSelected })
  // Stop chosen from the search box: its tooltip opens once the stops around it are loaded
  const pendingStopRef = useRef<number | null>(null)
  const refreshRef = useRef<(() => void) | null>(null)

  useEffect(() => {
    selectionRef.current = { selectingStop, onStopSelected }
  }, [onStopSelected, selectingStop])

  useEffect(() => {
    const view = mapRef.current
    if (!view || !ready || !view.map) return

    const layer = new GraphicsLayer()
    const symbol = (active: boolean) => ({
      type: 'simple-marker' as const,
      color: '#0b6b5d',
      size: active ? 18 : 13,
      outline: { color: '#ffffff', width: 2 },
    })
    view.map.add(layer)

    let active: Graphic | null = null
    let pinned = false
    let sequence = 0
    let disposed = false
    let request: AbortController | null = null
    const setActive = (graphic: Graphic | null, x = 0, y = 0) => {
      if (active) active.symbol = symbol(false)
      active = graphic
      if (graphic) graphic.symbol = symbol(true)
      setHovered(
        graphic
          ? {
              x,
              y,
              props: graphic.attributes as StopProperties,
              pinned: pinned && !selectionRef.current.selectingStop,
            }
          : null
      )
    }
    const updateStops = () => {
      request?.abort()
      request = null
      sequence++
      pinned = false
      setActive(null)

      if (view.zoom < STOPS_MIN_ZOOM) {
        layer.removeAll()
        return
      }
      if (!view.stationary || !view.extent) return

      const extent = view.extent.spatialReference.isWebMercator
        ? (webMercatorToGeographic(view.extent) as Extent)
        : view.extent
      const bounds = {
        min_lon: Math.max(34, extent.xmin),
        min_lat: Math.max(29, extent.ymin),
        max_lon: Math.min(36, extent.xmax),
        max_lat: Math.min(33.5, extent.ymax),
      }
      if (
        bounds.min_lon >= bounds.max_lon ||
        bounds.min_lat >= bounds.max_lat
      ) {
        layer.removeAll()
        return
      }

      const controller = new AbortController()
      request = controller
      void fetchStops(bounds, controller.signal)
        .then((data) => {
          if (disposed || controller.signal.aborted) return
          const graphics = data.features.map(
            ({ geometry, properties }) =>
              new Graphic({
                geometry: {
                  type: 'point',
                  longitude: geometry.coordinates[0],
                  latitude: geometry.coordinates[1],
                },
                attributes: properties,
                symbol: symbol(false),
              })
          )
          layer.removeAll()
          layer.addMany(graphics)
          const pendingId = pendingStopRef.current
          if (pendingId != null) {
            pendingStopRef.current = null
            const target = graphics.find(
              (g) => (g.attributes as StopProperties).stop_id === pendingId
            )
            const point = target && view.toScreen(target.geometry as never)
            if (target && point) {
              pinned = true
              setActive(target, point.x, point.y)
            }
          }
          if (data.truncated) console.warn('Stops response was truncated')
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted)
            console.error('Failed to load stops', error)
        })
    }
    refreshRef.current = updateStops
    const navigation = watch(
      () => [view.stationary, view.zoom >= STOPS_MIN_ZOOM],
      updateStops,
      { initial: true }
    )
    const findGraphic = async (x: number, y: number) => {
      const result = await view.hitTest({ x, y }, { include: layer })
      const hit = result.results.find((item) => item.type === 'graphic')
      return hit?.type === 'graphic' ? hit.graphic : null
    }
    const move = view.on('pointer-move', async (event) => {
      const current = ++sequence
      const graphic = await findGraphic(event.x, event.y)
      if (disposed || current !== sequence) return
      if (view.container) view.container.style.cursor = graphic ? 'pointer' : ''
      if (!pinned) setActive(graphic, event.x, event.y)
    })
    const leave = view.on('pointer-leave', () => {
      sequence++
      if (view.container) view.container.style.cursor = ''
      if (!pinned) setActive(null)
    })
    const click = view.on('click', async (event) => {
      const current = ++sequence
      const graphic = await findGraphic(event.x, event.y)
      if (disposed || current !== sequence) return
      const selection = selectionRef.current
      const point = graphic?.geometry
      if (
        graphic &&
        selection.selectingStop &&
        point?.type === 'point' &&
        point.longitude != null &&
        point.latitude != null
      ) {
        selection.onStopSelected({
          ...(graphic.attributes as StopProperties),
          longitude: point.longitude,
          latitude: point.latitude,
        })
        pinned = true
        setActive(graphic, event.x, event.y)
        return
      }
      pinned = Boolean(graphic)
      setActive(graphic, event.x, event.y)
    })
    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target
      if (
        !(target instanceof Element) ||
        (view.container && event.composedPath().includes(view.container)) ||
        target.closest('.tip')
      )
        return
      sequence++
      pinned = false
      setActive(null)
    }
    document.addEventListener('click', onDocumentClick)

    return () => {
      disposed = true
      refreshRef.current = null
      request?.abort()
      navigation.remove()
      move.remove()
      leave.remove()
      click.remove()
      document.removeEventListener('click', onDocumentClick)
      view.map?.remove(layer)
      layer.destroy()
    }
  }, [mapRef, ready])

  const focusStop = useCallback((stopId: number) => {
    pendingStopRef.current = stopId
    // If the view is already in place no navigation event follows, so reload now
    refreshRef.current?.()
  }, [])

  return { hovered, focusStop }
}
