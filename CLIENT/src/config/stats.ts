// National stop density: stops per km² inside all jurisdiction boundaries (33,846 stops over
// 22,686 km²), measured once on the loaded data (Dec 2026). Update it after a major reload.
export const NATIONAL_STOP_DENSITY = 1.49

// Within this share of the national figure a place counts as "similar"
const AVERAGE_BAND = 0.1

export type DensityLevel = 'low' | 'average' | 'high'

export function densityLevel(density: number): DensityLevel {
  const ratio = density / NATIONAL_STOP_DENSITY
  if (ratio < 1 - AVERAGE_BAND) return 'low'
  if (ratio > 1 + AVERAGE_BAND) return 'high'
  return 'average'
}

export const DENSITY_LABELS: Record<DensityLevel, string> = {
  low: 'נמוכה מהממוצע הארצי',
  average: 'דומה לממוצע הארצי',
  high: 'גבוהה מהממוצע הארצי',
}
