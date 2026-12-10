import Supercluster from 'supercluster';

/** Clustering stops above this zoom; every location renders as its own marker. */
export const CLUSTER_MAX_ZOOM = 15;
export const CLUSTER_RADIUS = 60;

export interface ClusterPointInput {
  key: string;
  lat: number;
  lng: number;
  /** Number of events at this location (co-located events share one point). */
  count: number;
}

export interface ClusterPointProps {
  key: string;
  count: number;
}

export type ClusterIndex = Supercluster<ClusterPointProps, { eventCount: number }>;

export type MapCluster =
  | { type: 'point'; key: string; lat: number; lng: number }
  | { type: 'cluster'; id: number; lat: number; lng: number; locationCount: number; eventCount: number };

/** [west, south, east, north] */
export type Bounds = [number, number, number, number];

export function buildClusterIndex(points: ClusterPointInput[]): ClusterIndex {
  const index: ClusterIndex = new Supercluster({
    radius: CLUSTER_RADIUS,
    maxZoom: CLUSTER_MAX_ZOOM,
    map: (props) => ({ eventCount: props.count }),
    reduce: (acc, props) => {
      acc.eventCount += props.eventCount;
    },
  });
  index.load(
    points.map((p) => ({
      type: 'Feature' as const,
      properties: { key: p.key, count: p.count },
      geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
    })),
  );
  return index;
}

/** Clusters and single points visible in `bounds` at `zoom` (zoom is floored: supercluster takes integers). */
export function getClustersInView(index: ClusterIndex, bounds: Bounds, zoom: number): MapCluster[] {
  const result: MapCluster[] = [];
  for (const f of index.getClusters(bounds, Math.floor(zoom))) {
    const [lng, lat] = f.geometry.coordinates;
    const props = f.properties as Partial<Supercluster.ClusterProperties & { eventCount: number } & ClusterPointProps>;
    if (props.cluster) {
      result.push({
        type: 'cluster',
        id: props.cluster_id as number,
        lat,
        lng,
        locationCount: props.point_count ?? 0,
        eventCount: props.eventCount ?? 0,
      });
    } else {
      result.push({ type: 'point', key: props.key as string, lat, lng });
    }
  }
  return result;
}

/** Zoom level that splits the cluster apart (capped at the map's max zoom). */
export function getClusterExpansionZoom(index: ClusterIndex, clusterId: number, maxZoom = 20): number {
  return Math.min(index.getClusterExpansionZoom(clusterId), maxZoom);
}

const WORLD: Bounds = [-180, -85, 180, 85];

/** Expand the viewport by `ratio` of its size on each side (so markers don't pop in at the edges); null means the whole world. */
export function padBounds(bounds: Bounds | null, ratio = 0.25): Bounds {
  if (!bounds) return WORLD;
  const [w, s, e, n] = bounds;
  const dx = (e - w) * ratio;
  const dy = (n - s) * ratio;
  return [Math.max(-180, w - dx), Math.max(-85, s - dy), Math.min(180, e + dx), Math.min(85, n + dy)];
}
