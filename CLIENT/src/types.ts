import type { FeatureCollection, Point } from "geojson";

export interface StopProps {
  id: number;
  code: number;
  name: string;
  accessible: boolean;
}

export type StopsCollection = FeatureCollection<Point, StopProps>;