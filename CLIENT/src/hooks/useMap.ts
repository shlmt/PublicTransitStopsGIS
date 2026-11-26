import { useCallback, useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import type { RefObject } from 'react'
import { FIT_PADDING, ISRAEL_BOUNDS, MAP_STYLE } from '@/config/map'

maplibregl.setWorkerUrl(workerUrl)

export interface MapActions {
	zoomIn: () => void
	zoomOut: () => void
	resetView: () => void
}

export interface UseMapResult {
	containerRef: RefObject<HTMLDivElement | null>
	mapRef: RefObject<maplibregl.Map | null>
	ready: boolean
	actions: MapActions
}

export function useMap(): UseMapResult {
	const containerRef = useRef<HTMLDivElement | null>(null)
	const mapRef = useRef<maplibregl.Map | null>(null)
	const [ready, setReady] = useState(false)

	useEffect(() => {
		if (!containerRef.current) return

		const map = new maplibregl.Map({
			container: containerRef.current,
			style: MAP_STYLE,
			bounds: ISRAEL_BOUNDS,
			fitBoundsOptions: { padding: FIT_PADDING },
			attributionControl: { compact: true }
		})
		map.addControl(new maplibregl.ScaleControl(), 'bottom-left')
		map.on('load', () => {
			setReady(true)
		})
		mapRef.current = map

		return () => {
			map.remove()
			mapRef.current = null
			setReady(false)
		}
	}, [])

	const zoomIn = useCallback(() => mapRef.current?.zoomIn({ duration: 300 }), [])
	const zoomOut = useCallback(() => mapRef.current?.zoomOut({ duration: 300 }), [])
	const resetView = useCallback(() => {
		mapRef.current?.fitBounds(ISRAEL_BOUNDS, {
			padding: FIT_PADDING,
			bearing: 0,
			pitch: 0,
			duration: 800
		})
	}, [])

	return { containerRef, mapRef, ready, actions: { zoomIn, zoomOut, resetView } }
}
