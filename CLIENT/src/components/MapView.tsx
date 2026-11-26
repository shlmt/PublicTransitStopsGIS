import { useMap } from "@/hooks/useMap";

export default function MapView() {
  const { containerRef } = useMap();
  return <div ref={containerRef} className="map" />;
}