import type { StopProps, StopsCollection } from '@/types'

const rows: [StopProps, [number, number]][] = [
  [
    { id: 60000, code: 40663, name: 'הרב שך ג', accessible: true },
    [35.10418, 31.700959],
  ],
  [
    { id: 60051, code: 40714, name: 'קדושת לוי/שלום רב', accessible: true },
    [35.120407, 31.706367],
  ],
  [
    { id: 60052, code: 40715, name: 'קדושת לוי/הר"ן', accessible: true },
    [35.118011, 31.706087],
  ],
  [
    { id: 60053, code: 40716, name: 'קדושת לוי א', accessible: true },
    [35.113962, 31.704793],
  ],
  [
    { id: 60054, code: 40717, name: 'קדושת לוי ב', accessible: true },
    [35.112554, 31.704021],
  ],
  [
    { id: 60055, code: 40718, name: 'קדושת לוי / הרב שך', accessible: true },
    [35.109109, 31.701954],
  ],
  [
    { id: 60057, code: 40720, name: 'מעזריטש/ מהרי"ץ', accessible: true },
    [35.108749, 31.699631],
  ],
  [
    { id: 60058, code: 40721, name: 'מעזריטש/חב"ד', accessible: true },
    [35.11302, 31.700601],
  ],
  [
    {
      id: 60059,
      code: 40722,
      name: 'בית כנסת חב"ד/המגיד ממעזריטש',
      accessible: true,
    },
    [35.114853, 31.701026],
  ],
  [
    {
      id: 60060,
      code: 40723,
      name: 'בית כנסת באיאן/המגיד ממעזריטש',
      accessible: true,
    },
    [35.116053, 31.702492],
  ],
]

export const MOCK_STOPS: StopsCollection = {
  type: 'FeatureCollection',
  features: rows.map(([properties, coordinates]) => ({
    type: 'Feature',
    properties,
    geometry: { type: 'Point', coordinates },
  })),
}
