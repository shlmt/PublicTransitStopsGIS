// Fixed brand colors by agency name (GTFS agency_name); others get a stable color from the name
const AGENCY_COLORS: Record<string, string> = {
  'רכבת ישראל': '#1d4f91',
  אגד: '#16834A',
  דן: '#004B87',
  קווים: '#0066A6',
  מטרופולין: '#F28C00',
  סופרבוס: '#0076A8',
  'אלקטרה אפיקים': '#9ACA3C',
  'נתיב אקספרס': '#F58220',
  תנופה: '#00A6A6',
  אקסטרה: '#F36F21',
  'דן בדרום': '#0076B9',
  'דן באר שבע': '#00A6D6',
  גלים: '#00A6C7',
  'בית שמש אקספרס': '#F58220',
  'אקסטרה ירושלים': '#F36F21',
  'דרך אגד עוטף ירושלים': '#16834A',
  'גי.בי.טורס': '#704080',
  'ש.א.מ': '#704080',
  'נסיעות ותיירות': '#E97832',
}
export const agencyColor = (name: string) =>
  AGENCY_COLORS[name] ??
  `hsl(${[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0)} 55% 38%)`
