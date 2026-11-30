import { useMap } from '@/hooks/useMap'
import { useStopsLayer } from '@/hooks/useStopsLayer'

import AddressSearch from '@/components/AddressSearch'
import MapControls from '@/components/MapControls'
import StopTooltip from '@/components/StopTooltip'

import { MOCK_STOPS } from '@/data/mockStops'

const MapView = () => {
  const { containerRef, mapRef, ready, actions } = useMap()
  const { hovered } = useStopsLayer(mapRef, ready, MOCK_STOPS)

  return (
    <div className="map-shell">
      <div ref={containerRef} className="map" />
      <AddressSearch mapRef={mapRef} ready={ready} />
      <StopTooltip hovered={hovered} />
      <MapControls actions={actions} disabled={!ready} />
    </div>
  )
}

export default MapView
