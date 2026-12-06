import { useEffect, useState } from 'react'

import './CityPanel.css'

import type { MunicipalitySummary, PlaceRef } from '@/api/municipalities'
import { displayName, fetchMunicipalitySummary } from '@/api/municipalities'
import { agencyColor } from '@/config/agencies'

interface Props {
  place: PlaceRef
  onClose: () => void
}

const number = new Intl.NumberFormat('he-IL')
const decimal = new Intl.NumberFormat('he-IL', { maximumFractionDigits: 1 })
const OPERATORS_SHOWN = 6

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
  const subtitle = [
    data.kind,
    data.parent_name,
    data.metropolitan_area && `אזור ${data.metropolitan_area}`,
  ].filter(Boolean)
  const density = data.area_km2 ? data.stop_count / data.area_km2 : null

  return (
    <>
      <h2 className="city__title">{displayName(data.name)}</h2>
      {subtitle.length > 0 && (
        <p className="city__subtitle">{subtitle.join(' · ')}</p>
      )}

      <div className="city__stats">
        <Stat value={number.format(data.stop_count)} label="תחנות" />
        <Stat value={number.format(data.route_count)} label="קווים" />
        {data.area_km2 != null && (
          <Stat value={decimal.format(data.area_km2)} label='קמ"ר' />
        )}
      </div>

      {data.by_type.length > 0 && (
        <section className="city__section">
          <h3>סוגי תחנות</h3>
          <ul className="city__bars">
            {data.by_type.map(({ name, count }) => (
              <li key={name}>
                <span className="city__bar-name">{name}</span>
                <span className="city__bar-count">{number.format(count)}</span>
                <span className="city__bar-track" aria-hidden="true">
                  <span
                    className="city__bar-fill"
                    style={{
                      width: `${Math.max(2, (count / data.stop_count) * 100)}%`,
                    }}
                  />
                </span>
              </li>
            ))}
          </ul>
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
              <dd>{decimal.format(density)} לקמ"ר</dd>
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
          {data.name_en && (
            <>
              <dt>שם באנגלית</dt>
              <dd dir="ltr" className="city__en">
                {data.name_en}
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
      {!result && <p className="city__status">טוען…</p>}
      {result && 'error' in result && (
        <p className="city__status">טעינת הנתונים נכשלה</p>
      )}
      {result && 'data' in result && <Details data={result.data} />}
    </aside>
  )
}

export default CityPanel
