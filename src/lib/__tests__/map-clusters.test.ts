import { describe, it, expect } from 'vitest';
import {
  buildClusterIndex,
  getClustersInView,
  getClusterExpansionZoom,
  padBounds,
  CLUSTER_MAX_ZOOM,
} from '@/lib/map-clusters';
import type { Bounds } from '@/lib/map-clusters';

const MIAMI: Bounds = [-80.4, 25.6, -80.0, 26.0];
const points = [
  { key: 'a', lat: 25.8001, lng: -80.2001, count: 2 },
  { key: 'b', lat: 25.8003, lng: -80.2003, count: 1 },
  { key: 'c', lat: 25.9, lng: -80.1, count: 3 },
];

describe('map clusters', () => {
  it('groups nearby locations at low zoom and sums event counts', () => {
    const index = buildClusterIndex(points);
    const items = getClustersInView(index, MIAMI, 10);
    const clusters = items.filter((i) => i.type === 'cluster');
    expect(clusters.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThan(points.length);
    const grouped = clusters.find((c) => c.type === 'cluster' && c.locationCount >= 2);
    expect(grouped?.type === 'cluster' && grouped.eventCount).toBeGreaterThanOrEqual(3);
  });

  it('returns every location as a point above the max cluster zoom', () => {
    const index = buildClusterIndex(points);
    const items = getClustersInView(index, MIAMI, CLUSTER_MAX_ZOOM + 1);
    expect(items.every((i) => i.type === 'point')).toBe(true);
    expect(items).toHaveLength(points.length);
  });

  it('floors fractional zoom', () => {
    const index = buildClusterIndex(points);
    expect(getClustersInView(index, MIAMI, 10.9)).toEqual(getClustersInView(index, MIAMI, 10));
  });

  it('expansion zoom is deeper than the current zoom and capped', () => {
    const index = buildClusterIndex(points);
    const cluster = getClustersInView(index, MIAMI, 8).find((i) => i.type === 'cluster');
    expect(cluster?.type).toBe('cluster');
    if (cluster?.type !== 'cluster') return;
    expect(getClusterExpansionZoom(index, cluster.id)).toBeGreaterThan(8);
    expect(getClusterExpansionZoom(index, cluster.id, 5)).toBe(5);
  });

  it('padBounds widens the box and defaults to the world', () => {
    expect(padBounds(null)).toEqual([-180, -85, 180, 85]);
    expect(padBounds([0, 0, 10, 10], 0.5)).toEqual([-5, -5, 15, 15]);
    expect(padBounds([-179, -84, 179, 84], 1)).toEqual([-180, -85, 180, 85]);
  });
});
