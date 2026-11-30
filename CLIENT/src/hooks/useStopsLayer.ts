import type { RefObject } from 'react'
import { useEffect, useState } from 'react'

import Graphic from '@arcgis/core/Graphic.js'
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer.js'
import type MapView from '@arcgis/core/views/MapView.js'

import type { StopProps, StopsCollection } from '@/types'

export interface Hovered {
  x: number
  y: number
  props: StopProps
}

export function useStopsLayer(
  mapRef: RefObject<MapView | null>,
  ready: boolean,
  data: StopsCollection
) {
  const [hovered, setHovered] = useState<Hovered | null>(null)

  useEffect(() => {
    const view = mapRef.current
    if (!view || !ready || !view.map) return

    const layer = new GraphicsLayer()
    const symbol = (props: StopProps, active: boolean) => ({
      type: 'simple-marker' as const,
      color: props.accessible ? '#0b6b5d' : '#d9822b',
      size: active ? 18 : 13,
      outline: { color: '#ffffff', width: 2 },
    })
    const graphics = data.features.map(
      ({ geometry, properties }) =>
        new Graphic({
          geometry: {
            type: 'point',
            longitude: geometry.coordinates[0],
            latitude: geometry.coordinates[1],
          },
          attributes: properties,
          symbol: symbol(properties, false),
        })
    )
    layer.addMany(graphics)
    view.map.add(layer)
    if (graphics.length) {
      void view
        .goTo(graphics, { animate: false })
        .then(() => {
          if (view.zoom > 15) view.zoom = 15
        })
        .catch(() => {})
    }

    let active: Graphic | null = null
    let pinned = false
    let sequence = 0
    let disposed = false
    const setActive = (graphic: Graphic | null, x = 0, y = 0) => {
      if (active) active.symbol = symbol(active.attributes as StopProps, false)
      active = graphic
      if (graphic)
        graphic.symbol = symbol(graphic.attributes as StopProps, true)
      setHovered(
        graphic ? { x, y, props: graphic.attributes as StopProps } : null
      )
    }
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
      move.remove()
      leave.remove()
      click.remove()
      document.removeEventListener('click', onDocumentClick)
      view.map?.remove(layer)
      layer.destroy()
    }
  }, [mapRef, ready, data])

  return { hovered }
}
