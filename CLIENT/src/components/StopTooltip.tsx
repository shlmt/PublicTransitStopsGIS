import { useEffect, useState } from 'react'

import type { Hovered } from '@/hooks/useStopsLayer'

import './StopTooltip.css'

import type { StopRoute } from '@/api/stops'
import { fetchStopRoutes } from '@/api/stops'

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
const agencyColor = (name: string) =>
  AGENCY_COLORS[name] ??
  `hsl(${[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0)} 55% 38%)`

// station_types.code of a regular bus stop; any other type is labeled in the tooltip
const REGULAR_STOP_TYPE = 1

const StopTooltip = ({ hovered }: { hovered: Hovered | null }) => {
  const stopId = hovered?.pinned ? hovered.props.stop_id : null
  const [result, setResult] = useState<{
    stopId: number
    routes: StopRoute[] | null
  } | null>(null)

  useEffect(() => {
    if (stopId == null) return
    const controller = new AbortController()
    fetchStopRoutes(stopId, controller.signal)
      .then((routes) => setResult({ stopId, routes }))
      .catch(() => {
        if (!controller.signal.aborted) setResult({ stopId, routes: null })
      })
    return () => controller.abort()
  }, [stopId])

  if (!hovered) return null
  const { x, y, props } = hovered
  const current = result?.stopId === stopId ? result : null

  return (
    <div className="tip" role="tooltip" style={{ left: x, top: y }}>
      <strong className="tip__name">{props.name}</strong>
      {props.station_type_code != null &&
        props.station_type_code !== REGULAR_STOP_TYPE &&
        props.station_type_name && (
          <span className="tip__type">{props.station_type_name}</span>
        )}
      <span className="tip__code">קוד תחנה {props.stop_id}</span>
      {stopId != null && !current && (
        <span className="tip__status">טוען קווים…</span>
      )}
      {current && !current.routes && (
        <span className="tip__status">טעינת הקווים נכשלה</span>
      )}
      {current?.routes?.length === 0 && (
        <span className="tip__status">אין קווים בתחנה זו</span>
      )}
      {!!current?.routes?.length && (
        <ul className="tip__routes">
          {current.routes.map((r) => (
            <li key={`${r.route_number}|${r.agency_id}`} className="tip__route">
              <span
                className="tip__num"
                style={{ background: agencyColor(r.agency_name) }}
              >
                {r.route_number}
              </span>
              <span className="tip__dest">
                {r.destination}
                <span
                  className="tip__agency"
                  style={{ color: agencyColor(r.agency_name) }}
                >
                  {r.agency_name}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default StopTooltip
