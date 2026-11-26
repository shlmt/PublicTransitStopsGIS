import type { LngLatBoundsLike, StyleSpecification } from 'maplibre-gl'

// [lon, lat] — always longitude first!
export const ISRAEL_BOUNDS: LngLatBoundsLike = [
	[34.2, 29.45],
	[35.9, 33.4]
]

export const MAP_STYLE: StyleSpecification = {
	version: 8,
	sources: {
		osm: {
			type: 'raster',
			tileSize: 256,
			tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
			attribution: '© OpenStreetMap contributors'
		}
	},
	layers: [{ id: 'osm', type: 'raster', source: 'osm' }]
}

export const FIT_PADDING = 20
