import type { MunicipalityLayersVisibility } from '@/hooks/useMunicipalitiesLayer'

import './LayersPanel.css'

interface Props {
  visibility: MunicipalityLayersVisibility
  onChange: (visibility: MunicipalityLayersVisibility) => void
  onClose: () => void
}

const LAYERS: {
  key: keyof MunicipalityLayersVisibility
  title: string
  hint: string
  swatch: 'boundary' | 'count'
}[] = [
  {
    key: 'boundaries',
    title: 'גבולות שיפוט',
    hint: 'ערים, מועצות ויישובים',
    swatch: 'boundary',
  },
  {
    key: 'counts',
    title: 'מספר תחנות',
    hint: 'בזום של עיר, עד שהתחנות מופיעות',
    swatch: 'count',
  },
]

const LayersPanel = ({ visibility, onChange, onClose }: Props) => (
  <section className="layers" aria-label="ניהול שכבות" dir="rtl">
    <header className="layers__header">
      <h2>שכבות</h2>
      <button
        className="layers__close"
        onClick={onClose}
        aria-label="סגירה"
        title="סגירה"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </header>
    <ul className="layers__list">
      {LAYERS.map(({ key, title, hint, swatch }) => (
        <li key={key}>
          <label className="layers__item">
            <span
              className={`layers__swatch layers__swatch--${swatch}`}
              aria-hidden="true"
            >
              {swatch === 'count' ? '12' : null}
            </span>
            <span className="layers__text">
              <span className="layers__title">{title}</span>
              <span className="layers__hint">{hint}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              className="layers__switch"
              checked={visibility[key]}
              onChange={(event) =>
                onChange({ ...visibility, [key]: event.target.checked })
              }
            />
          </label>
        </li>
      ))}
    </ul>
  </section>
)

export default LayersPanel
