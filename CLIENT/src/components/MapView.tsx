import { useState } from 'react'

import { useElevationComparison } from '@/hooks/useElevationComparison'
import { useMap } from '@/hooks/useMap'
import type { MunicipalityLayersVisibility } from '@/hooks/useMunicipalitiesLayer'
import { useMunicipalitiesLayer } from '@/hooks/useMunicipalitiesLayer'
import { useStopsLayer } from '@/hooks/useStopsLayer'

import AddressSearch from '@/components/AddressSearch'
import CityPanel from '@/components/CityPanel'
import ElevationPanel from '@/components/ElevationPanel'
import LayersPanel from '@/components/LayersPanel'
import MapControls from '@/components/MapControls'
import MunicipalityTooltip from '@/components/MunicipalityTooltip'
import StopTooltip from '@/components/StopTooltip'

import { placeKey } from '@/api/municipalities'

const MapView = () => {
  const { containerRef, mapRef, ready, actions } = useMap()
  const [layersOpen, setLayersOpen] = useState(false)
  const [layers, setLayers] = useState<MunicipalityLayersVisibility>({
    boundaries: true,
    counts: true,
  })
  const { focusCity, clearFocus, selected, circleTip } = useMunicipalitiesLayer(
    mapRef,
    ready,
    layers
  )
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
      <AddressSearch
        mapRef={mapRef}
        ready={ready}
        onStopFound={focusStop}
        onCityFound={focusCity}
        onCleared={clearFocus}
      />
      <StopTooltip hovered={hovered} />
      <MunicipalityTooltip tip={circleTip} />
      {selected && (
        <CityPanel
          key={placeKey(selected)}
          place={selected}
          onClose={clearFocus}
        />
      )}
      <MapControls
        actions={actions}
        disabled={!ready}
        elevationOpen={elevation.open}
        onToggleElevation={() => {
          // Both panels open beside the controls: one at a time
          setLayersOpen(false)
          elevation.toggle()
        }}
        layersOpen={layersOpen}
        onToggleLayers={() => {
          if (elevation.open) elevation.close()
          setLayersOpen((open) => !open)
        }}
      />
      {layersOpen && (
        <LayersPanel
          visibility={layers}
          onChange={setLayers}
          onClose={() => setLayersOpen(false)}
        />
      )}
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
