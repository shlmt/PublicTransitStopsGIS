import {
  geodeticDensifyExecute,
  geodeticDensifyIsLoaded,
  geodeticDensifyLoad,
} from '@arcgis/core/geometry/operators/geodeticDensifyOperator.js'
import {
  geodeticLengthExecute,
  geodeticLengthIsLoaded,
  geodeticLengthLoad,
} from '@arcgis/core/geometry/operators/geodeticLengthOperator.js'
import Polyline from '@arcgis/core/geometry/Polyline.js'
import type ArcGISMap from '@arcgis/core/Map.js'

export type Coordinates = [number, number]

export interface ElevationResult {
  up: number
  down: number
  net: number
  distance: number
}

export async function calculateElevation(
  map: ArcGISMap,
  start: Coordinates,
  end: Coordinates
): Promise<ElevationResult> {
  const line = new Polyline({
    paths: [[start, end]],
    spatialReference: { wkid: 4326 },
  })

  if (!geodeticLengthIsLoaded()) await geodeticLengthLoad()
  const distance = geodeticLengthExecute(line, { unit: 'meters' })
  if (!distance) throw new Error('בחרו שתי תחנות שונות')

  if (!geodeticDensifyIsLoaded()) await geodeticDensifyLoad()
  const dense = geodeticDensifyExecute(line, 20, { unit: 'meters' })
  if (!(dense instanceof Polyline)) throw new Error('לא ניתן לדגום את המסלול')

  const { geometry, noDataValue } = await map.ground.queryElevation(dense)
  const points = geometry.paths[0]
  if (
    !points ||
    points.length < 2 ||
    points.some(
      (point) => !Number.isFinite(point[2]) || point[2] === noDataValue
    )
  ) {
    throw new Error('נתוני הגובה אינם זמינים עבור התחנות שנבחרו')
  }

  let up = 0
  let down = 0
  for (let index = 1; index < points.length; index++) {
    const difference = points[index][2] - points[index - 1][2]
    if (difference > 0) up += difference
    else down -= difference
  }

  return {
    up,
    down,
    net: points[points.length - 1][2] - points[0][2],
    distance,
  }
}
