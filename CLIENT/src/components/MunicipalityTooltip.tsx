import type { CircleTip } from '@/hooks/useMunicipalitiesLayer'

import './MunicipalityTooltip.css'

import { displayName } from '@/api/municipalities'

const number = new Intl.NumberFormat('he-IL')

/** Names the place a stop-count circle belongs to, as the pointer rests on it */
const MunicipalityTooltip = ({ tip }: { tip: CircleTip | null }) => {
  if (!tip) return null
  return (
    <div
      className="tip tip--passive"
      role="tooltip"
      style={{ left: tip.x, top: tip.y }}
    >
      <strong className="tip__name">{displayName(tip.name)}</strong>
      <span className="tip__type">{tip.kind}</span>
      <span className="tip__code">{number.format(tip.stop_count)} תחנות</span>
      <span className="tip__status">לחיצה לפרטים</span>
    </div>
  )
}

export default MunicipalityTooltip
