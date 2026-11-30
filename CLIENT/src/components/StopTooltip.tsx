import type { Hovered } from '@/hooks/useStopsLayer'

import './StopTooltip.css'

const StopTooltip = ({ hovered }: { hovered: Hovered | null }) => {
  if (!hovered) return null
  const { x, y, props } = hovered

  return (
    <div className="tip" role="tooltip" style={{ left: x, top: y }}>
      <strong className="tip__name">{props.name}</strong>
      <span className="tip__code">קוד תחנה {props.stop_id}</span>
    </div>
  )
}

export default StopTooltip
