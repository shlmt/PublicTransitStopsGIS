import { useEffect, useState } from "react";
import type { RefObject } from "react";
import * as maplibregl from "maplibre-gl";
import type { ExpressionSpecification } from "maplibre-gl";
import type { StopProps, StopsCollection } from "@/types";

const SRC = "stops";
const HALO = "stops-halo";
const DOTS = "stops-dots";

export interface Hovered {
  x: number;
  y: number;
  props: StopProps;
}

export function useStopsLayer(
  mapRef: RefObject<maplibregl.Map | null>,
  ready: boolean,
  data: StopsCollection
) {
  const [hovered, setHovered] = useState<Hovered | null>(null);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;

    map.addSource(SRC, { type: "geojson", data, promoteId: "id" });

    const isHover: ExpressionSpecification = ["boolean", ["feature-state", "hover"], false];
    const color: ExpressionSpecification = ["case", ["get", "accessible"], "#0b6b5d", "#d9822b"];

    map.addLayer({
      id: HALO,
      type: "circle",
      source: SRC,
      paint: {
        "circle-radius": ["case", isHover, 18, 0],
        "circle-color": color as never,
        "circle-opacity": 0.25,
        "circle-radius-transition": { duration: 150 },
      },
    });
    map.addLayer({
      id: DOTS,
      type: "circle",
      source: SRC,
      paint: {
        "circle-radius": ["case", isHover, 9, 6.5],
        "circle-color": color as never,
        "circle-stroke-color": "#ffffff",
        "circle-stroke-width": 2,
        "circle-radius-transition": { duration: 150 },
      },
    });

    const bounds = new maplibregl.LngLatBounds();
    data.features.forEach((feature) => {
      const [longitude, latitude] = feature.geometry.coordinates;
      bounds.extend([longitude, latitude]);
    });
    if (!bounds.isEmpty()) map.fitBounds(bounds, { padding: 80, maxZoom: 15, duration: 0 });

    let activeId: number | null = null;
    let pinned = false;
    const setActive = (id: number | null) => {
      if (activeId !== null) map.setFeatureState({ source: SRC, id: activeId }, { hover: false });
      if (id !== null) map.setFeatureState({ source: SRC, id }, { hover: true });
      activeId = id;
    };

    const onMove = (event: maplibregl.MapLayerMouseEvent) => {
      const feature = event.features?.[0];
      if (!feature) return;
      map.getCanvas().style.cursor = "pointer";
      if (pinned) return;
      const props = feature.properties as unknown as StopProps;
      setActive(props.id);
      setHovered({ x: event.point.x, y: event.point.y, props });
    };
    const onLeave = () => {
      map.getCanvas().style.cursor = "";
      if (pinned) return;
      setActive(null);
      setHovered(null);
    };

    const onClick = (event: maplibregl.MapMouseEvent) => {
      const feature = map.queryRenderedFeatures(event.point, { layers: [DOTS] })[0];
      pinned = Boolean(feature);
      if (!feature) {
        setActive(null);
        setHovered(null);
        return;
      }
      const props = feature.properties as unknown as StopProps;
      setActive(props.id);
      setHovered({ x: event.point.x, y: event.point.y, props });
    };

    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || target === map.getCanvas() || target.closest(".tip")) return;
      pinned = false;
      setActive(null);
      setHovered(null);
    };

    map.on("mousemove", DOTS, onMove);
    map.on("click", onClick);
    map.on("mouseleave", DOTS, onLeave);
    document.addEventListener("click", onDocumentClick);

    return () => {
      map.off("mousemove", DOTS, onMove);
      map.off("click", onClick);
      map.off("mouseleave", DOTS, onLeave);
      document.removeEventListener("click", onDocumentClick);
      setHovered(null);
    };
  }, [mapRef, ready, data]);

  return { hovered };
}