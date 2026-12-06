export const ISRAEL_BOUNDS = {
  xmin: 34.2,
  ymin: 29.45,
  xmax: 35.9,
  ymax: 33.4,
  spatialReference: { wkid: 4326 },
}

export const MAP_TILE_URL =
  'https://basemaps.cartocdn.com/rastertiles/voyager/{level}/{col}/{row}.png?key=cb1_5gma_1_d1add113270ead1c4f957b37'

// Stops are drawn from this zoom in; below it the map shows city boundaries and stop counts
export const STOPS_MIN_ZOOM = 16
