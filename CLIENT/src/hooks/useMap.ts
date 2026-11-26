import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { RefObject } from 'react'
import { MAP_STYLE, ISRAEL_BOUNDS } from '@/config/map'

export interface UseMapResult {
	containerRef: RefObject<HTMLDivElement | null>
	mapRef: RefObject<maplibregl.Map | null>
	ready: boolean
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
			fitBoundsOptions: { padding: 20 }
		})
		map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left')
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

	return { containerRef, mapRef, ready }
}
