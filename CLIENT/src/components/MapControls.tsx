import type { MapActions } from '@/hooks/useMap'

import './MapControls.css'

interface Props {
  actions: MapActions
  disabled?: boolean
  elevationOpen: boolean
  onToggleElevation: () => void
  layersOpen: boolean
  onToggleLayers: () => void
}

const MapControls = ({
  actions,
  disabled,
  elevationOpen,
  onToggleElevation,
  layersOpen,
  onToggleLayers,
}: Props) => {
  return (
    <div className="controls" role="group" aria-label="פקדי מפה">
      <div className="controls__group">
        <button
          className={`controls__btn${layersOpen ? ' is-active' : ''}`}
          onClick={onToggleLayers}
          disabled={disabled}
          aria-label="שכבות"
          aria-expanded={layersOpen}
          title="שכבות"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m12 3 9 5-9 5-9-5 9-5ZM3 13l9 5 9-5" />
          </svg>
        </button>
        <button
          className={`controls__btn${elevationOpen ? ' is-active' : ''}`}
          onClick={onToggleElevation}
          disabled={disabled}
          aria-label="עלייה או ירידה בין תחנות"
          aria-expanded={elevationOpen}
          title="עלייה או ירידה בין תחנות"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="m3 17 6-6 4 4 8-9M15 6h6v6" />
          </svg>
        </button>
      </div>

      <div className="controls__group">
        <button
          className="controls__btn"
          onClick={actions.zoomIn}
          disabled={disabled}
          aria-label="הגדל"
          title="הגדל"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
        <button
          className="controls__btn"
          onClick={actions.zoomOut}
          disabled={disabled}
          aria-label="הקטן"
          title="הקטן"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 12h14" />
          </svg>
        </button>
      </div>

      <div className="controls__group">
        <button
          className="controls__btn"
          onClick={actions.resetView}
          disabled={disabled}
          aria-label="חזרה לתצוגת כל הארץ"
          title="כל הארץ"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
          </svg>
        </button>
      </div>
    </div>
  )
}

export default MapControls
