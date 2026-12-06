import { useEffect, useState } from 'react'

import './CityPanel.css'

import type { MunicipalitySummary, PlaceRef } from '@/api/municipalities'
import { displayName, fetchMunicipalitySummary } from '@/api/municipalities'
import { agencyColor } from '@/config/agencies'
import {
  DENSITY_LABELS,
  densityLevel,
  NATIONAL_STOP_DENSITY,
} from '@/config/stats'

interface Props {
  place: PlaceRef
  onClose: () => void
}

const number = new Intl.NumberFormat('he-IL')
const decimal = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 1 })
const OPERATORS_SHOWN = 6
const REGULAR_STOP_TYPE_NAME = 'תחנה רגילה'

// Station-type ring: the biggest types get their own color, the rest are grouped
const TYPE_COLORS = [
  '#0b6b5d',
  '#e08a1e',
  '#3b6fb6',
  '#c4476b',
  '#7a5ab0',
  '#8a9a3a',
]
const OTHER_COLOR = '#9aa5a3'

const TypeRing = ({
  types,
  total,
}: {
  types: MunicipalitySummary['by_type']
  total: number
}) => {
  const shown = types.slice(0, TYPE_COLORS.length)
  const rest = types.slice(TYPE_COLORS.length)
  const slices = [
    ...shown.map((t, i) => ({ ...t, color: TYPE_COLORS[i] })),
    ...(rest.length
      ? [
          {
            name: 'אחר',
            count: rest.reduce((sum, t) => sum + t.count, 0),
            color: OTHER_COLOR,
          },
        ]
      : []),
  ]
  const R = 15.9155 // circumference 100: a slice's length is its percentage
  let offset = 0
  return (
    <div className="city__types">
      <svg
        className="city__ring"
        viewBox="0 0 42 42"
        role="img"
        aria-label="פילוג סוגי תחנות"
      >
        <circle className="city__ring-bg" cx="21" cy="21" r={R} />
        {slices.map(({ name, count, color }) => {
          const share = (count / total) * 100
          const arc = (
            <circle
              key={name}
              className="city__ring-slice"
              cx="21"
              cy="21"
              r={R}
              stroke={color}
              // a hairline gap between slices, except when there is only one
              strokeDasharray={`${Math.max(share - (slices.length > 1 ? 0.8 : 0), 0.1)} ${100 - share}`}
              strokeDashoffset={25 - offset}
            />
          )
          offset += share
          return arc
        })}
        <text x="21" y="21" className="city__ring-total">
          {number.format(total)}
        </text>
      </svg>
      <ul className="city__legend">
        {slices.map(({ name, count, color }) => (
          <li key={name}>
            <span className="city__dot" style={{ background: color }} />
            <span className="city__legend-name">{name}</span>
            <span className="city__legend-count">
              {number.format(count)}
              <small> · {Math.round((count / total) * 100)}%</small>
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

const Stat = ({ value, label }: { value: string; label: string }) => (
  <div className="city__stat">
    <strong>{value}</strong>
    <span>{label}</span>
  </div>
)

const Details = ({ data }: { data: MunicipalitySummary }) => {
  const [allOperators, setAllOperators] = useState(false)
  const operators = allOperators
    ? data.operators
    : data.operators.slice(0, OPERATORS_SHOWN)
  const hiddenOperators = data.operators.length - OPERATORS_SHOWN
  const { yes, no, unknown } = data.wheelchair
  const density = data.area_km2 ? data.stop_count / data.area_km2 : null

  return (
    <>
      <div className="city__stats">
        <Stat value={number.format(data.stop_count)} label="תחנות" />
        <Stat value={number.format(data.route_count)} label="קווים" />
        {data.area_km2 != null && (
          <Stat value={decimal.format(data.area_km2)} label='קמ"ר' />
        )}
      </div>

      {/* Only regular stops ("תחנה רגילה") and nothing else: a ring would say nothing */}
      {!(
        data.by_type.length === 1 &&
        data.by_type[0].name === REGULAR_STOP_TYPE_NAME
      ) && (
        <section className="city__section">
          <h3>סוגי תחנות</h3>
          <TypeRing types={data.by_type} total={data.stop_count} />
        </section>
      )}

      {data.operators.length > 0 && (
        <section className="city__section">
          <h3>מפעילים</h3>
          <ul className="city__operators">
            {operators.map((operator) => (
              <li key={operator.agency_id}>
                <span
                  className="city__dot"
                  style={{ background: agencyColor(operator.name) }}
                />
                <span className="city__operator-name">{operator.name}</span>
                <span className="city__operator-meta">
                  {number.format(operator.routes)} קווים ·{' '}
                  {number.format(operator.stops)} תחנות
                </span>
              </li>
            ))}
          </ul>
          {hiddenOperators > 0 && (
            <button
              className="city__more"
              onClick={() => setAllOperators((open) => !open)}
            >
              {allOperators ? 'הצג פחות' : `הצג עוד ${hiddenOperators}`}
            </button>
          )}
        </section>
      )}

      <section className="city__section">
        <h3>עוד על המקום</h3>
        <dl className="city__facts">
          {density != null && (
            <>
              <dt>צפיפות תחנות</dt>
              <dd>
                {decimal.format(density)} לקמ"ר
                <span
                  className={`city__level city__level--${densityLevel(density)}`}
                >
                  {DENSITY_LABELS[densityLevel(density)]}
                  {/* Info icon: the national average, on hover or focus */}
                  <button
                    type="button"
                    className="city__info"
                    aria-label="הצג ממוצע ארצי"
                    aria-describedby="density-national-average"
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true">
                      <circle cx="8" cy="8" r="6.6" />
                      <circle
                        className="city__info-dot"
                        cx="8"
                        cy="4.9"
                        r="0.9"
                      />
                      <path d="M8 7.3v4.1" />
                    </svg>
                    <span
                      id="density-national-average"
                      className="city__tooltip"
                      role="tooltip"
                    >
                      ממוצע ארצי: {decimal.format(NATIONAL_STOP_DENSITY)} לקמ"ר
                    </span>
                  </button>
                </span>
              </dd>
            </>
          )}
          {data.busiest_stop && (
            <>
              <dt>התחנה העמוסה ביותר</dt>
              <dd>
                {data.busiest_stop.name ?? `תחנה ${data.busiest_stop.id}`} ·{' '}
                {number.format(data.busiest_stop.routes)} קווים
              </dd>
            </>
          )}
          {yes + no > 0 && (
            <>
              <dt>נגישות לכיסא גלגלים</dt>
              <dd>
                {number.format(yes)} נגישות, {number.format(no)} לא נגישות
                {unknown > 0 && ` (ל-${number.format(unknown)} אין נתון)`}
              </dd>
            </>
          )}
        </dl>
      </section>
    </>
  )
}

const CityPanel = ({ place, onClose }: Props) => {
  // The parent remounts this panel for every place, so a result always belongs to `place`
  const [result, setResult] = useState<
    { data: MunicipalitySummary } | { error: true } | null
  >(null)
  const { id, cityCode } = place

  useEffect(() => {
    const controller = new AbortController()
    fetchMunicipalitySummary({ id, cityCode }, controller.signal)
      .then((data) => setResult({ data }))
      .catch(() => {
        if (!controller.signal.aborted) setResult({ error: true })
      })
    return () => controller.abort()
  }, [id, cityCode])

  return (
    <aside className="city" aria-label="מידע על המקום" dir="rtl">
      <button
        className="city__close"
        onClick={onClose}
        aria-label="סגירה"
        title="סגירה"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
      {/* The header stays in place; only the body below it scrolls */}
      <header className="city__header">
        {result && 'data' in result && (
          <>
            <h2 className="city__title">{displayName(result.data.name)}</h2>
            <p className="city__subtitle">
              {[
                result.data.kind,
                result.data.parent_name,
                result.data.metropolitan_area &&
                  `אזור ${result.data.metropolitan_area}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </>
        )}
      </header>
      <div className="city__body">
        {!result && <p className="city__status">טוען…</p>}
        {result && 'error' in result && (
          <p className="city__status">טעינת הנתונים נכשלה</p>
        )}
        {result && 'data' in result && <Details data={result.data} />}
      </div>
    </aside>
  )
}

export default CityPanel
