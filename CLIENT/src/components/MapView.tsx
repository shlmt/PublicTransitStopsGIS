import { useElevationComparison } from '@/hooks/useElevationComparison'
import { useMap } from '@/hooks/useMap'
import { useStopsLayer } from '@/hooks/useStopsLayer'

import AddressSearch from '@/components/AddressSearch'
import ElevationPanel from '@/components/ElevationPanel'
import MapControls from '@/components/MapControls'
import StopTooltip from '@/components/StopTooltip'

const MapView = () => {
  const { containerRef, mapRef, ready, actions } = useMap()
  const elevation = useElevationComparison(mapRef, ready)
  const { hovered, focusStop } = useStopsLayer(
    mapRef,
    ready,
    elevation.selectionTarget !== null,
    elevation.selectStop
  )

  return (
    <div className="map-shell">
      <div ref={containerRef} className="map" />
      <AddressSearch mapRef={mapRef} ready={ready} onStopFound={focusStop} />
      <StopTooltip hovered={hovered} />
      <MapControls
        actions={actions}
        disabled={!ready}
        elevationOpen={elevation.open}
        onToggleElevation={elevation.toggle}
      />
      {elevation.open && (
        <ElevationPanel
          ready={ready}
          from={elevation.from}
          to={elevation.to}
          result={elevation.result}
          loading={elevation.loading}
          error={elevation.error}
          selectionTarget={elevation.selectionTarget}
          onSelect={elevation.startSelecting}
          onCalculate={() => void elevation.calculate()}
          onClear={elevation.clear}
          onClose={elevation.close}
        />
      )}
    </div>
  )
}

export default MapView
