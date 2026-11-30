import type { SelectionTarget } from '@/hooks/useElevationComparison'
import type { SelectedStop } from '@/hooks/useStopsLayer'

import './ElevationPanel.css'

import type { ElevationResult } from '@/services/elevation'

interface Props {
  ready: boolean
  from: SelectedStop | null
  to: SelectedStop | null
  result: ElevationResult | null
  loading: boolean
  error: string | null
  selectionTarget: SelectionTarget | null
  onSelect: (target: SelectionTarget) => void
  onCalculate: () => void
  onClear: () => void
  onClose: () => void
}

const ElevationPanel = ({
  ready,
  from,
  to,
  result,
  loading,
  error,
  selectionTarget,
  onSelect,
  onCalculate,
  onClear,
  onClose,
}: Props) => (
  <section
    id="elevation-panel"
    className="elevation"
    dir="rtl"
    aria-label="גובה בין תחנות"
  >
    <button
      type="button"
      className="elevation__close"
      onClick={onClose}
      aria-label="סגירת הפאנל"
      title="סגירה"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="m6 6 12 12M18 6 6 18" />
      </svg>
    </button>
    <h2>גובה בין תחנות</h2>
    <div className="elevation__stops">
      <button
        type="button"
        disabled={!ready}
        aria-pressed={selectionTarget === 'from'}
        onClick={() => onSelect('from')}
      >
        <span>מוצא</span>
        <strong>{from?.name ?? 'בחירת תחנה'}</strong>
      </button>
      <button
        type="button"
        disabled={!ready}
        aria-pressed={selectionTarget === 'to'}
        onClick={() => onSelect('to')}
      >
        <span>יעד</span>
        <strong>{to?.name ?? 'בחירת תחנה'}</strong>
      </button>
    </div>
    {selectionTarget && (
      <p className="elevation__hint">
        בחרו תחנת {selectionTarget === 'from' ? 'מוצא' : 'יעד'} במפה
      </p>
    )}
    <div className="elevation__actions">
      <button
        type="button"
        disabled={!ready || !from || !to || loading}
        onClick={onCalculate}
      >
        {loading ? 'מחשב...' : 'חישוב גובה'}
      </button>
      <button
        type="button"
        disabled={!from && !to && !selectionTarget}
        onClick={onClear}
      >
        ניקוי
      </button>
    </div>
    <div aria-live="polite">
      {error && <p className="elevation__error">{error}</p>}
      {result && (
        <div className="elevation__result">
          <strong>
            {result.net > 0
              ? 'עלייה'
              : result.net < 0
                ? 'ירידה'
                : 'ללא הפרש גובה'}{' '}
            נטו: {Math.abs(result.net).toFixed(0)} מ׳
          </strong>
          <span>
            עלייה מצטברת: {result.up.toFixed(0)} מ׳ | ירידה מצטברת:{' '}
            {result.down.toFixed(0)} מ׳
          </span>
          <span>
            מרחק בקו ישר: {result.distance.toFixed(0)} מ׳ | שיפוע ממוצע:{' '}
            {((result.net / result.distance) * 100).toFixed(1)}%
          </span>
        </div>
      )}
    </div>
  </section>
)

export default ElevationPanel
