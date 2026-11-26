import { useMap } from "@/hooks/useMap";
import MapControls from "@/components/MapControls";

export default function MapView() {
  const { containerRef, ready, actions } = useMap();

  return (
    <div className="map-shell">
      <div ref={containerRef} className="map" />
      <MapControls actions={actions} disabled={!ready} />
    </div>
  );
}