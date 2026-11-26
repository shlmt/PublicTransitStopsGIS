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
			tiles: ['https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=cb1_5gma_1_d1add113270ead1c4f957b37'],
			maxzoom: 16,
			attribution: '© CARTO'
		}
	},
	layers: [{ id: 'osm', type: 'raster', source: 'osm' }]
}

export const FIT_PADDING = 20

// another map (gray):
// osm: {
// 	type: 'raster',
// 	tileSize: 256,
// 	tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'],
// 	maxzoom: 16,
// 	attribution: '© Esri, HERE, Garmin, OpenStreetMap contributors'
// }

