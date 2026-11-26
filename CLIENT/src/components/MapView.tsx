import { MOCK_STOPS } from "@/data/mockStops";
import MapControls from "@/components/MapControls";
import StopTooltip from "@/components/StopTooltip";
import { useStopsLayer } from "@/hooks/useStopsLayer";
import { useMap } from "@/hooks/useMap";

export default function MapView() {
  const { containerRef, mapRef, ready, actions } = useMap();
  const { hovered } = useStopsLayer(mapRef, ready, MOCK_STOPS);

  return (
    <div className="map-shell">
      <div ref={containerRef} className="map" />
      <StopTooltip hovered={hovered} />
      <MapControls actions={actions} disabled={!ready} />
    </div>
  );
}