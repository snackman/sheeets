'use client';

import { useCallback } from 'react';
import { Marker } from 'react-map-gl/mapbox';
import { TagBadge } from './TagBadge';
import { getLabelVisibility } from '@/lib/map-labels';

interface MapMarkerProps {
  latitude: number;
  longitude: number;
  startMinutes?: number | null;
  endMinutes?: number | null;
  isAllDay?: boolean;
  eventCount?: number;
  onClick: () => void;
  zoom?: number;
  label?: string;
  organizer?: string;
  tags?: string[];
  orderNumber?: number;
  labelOffsetX?: number;
  labelOffsetY?: number;
  showLeaderLine?: boolean;
  isFeatured?: boolean;
}

/** Get wedge color based on start hour: white (day), dark accent (evening) */
function getPinColor(startMinutes: number | null | undefined): string {
  if (startMinutes == null) return 'var(--theme-marker-day)';
  const hour = startMinutes / 60;
  if (hour >= 18) return 'var(--theme-map-pin-night)';
  return 'var(--theme-marker-day)';
}

/** SVG clock-face pin with a black wedge representing the event time */
function ClockPin({
  startMinutes,
  endMinutes,
  isAllDay,
  size,
}: {
  startMinutes?: number | null;
  endMinutes?: number | null;
  isAllDay?: boolean;
  size: number;
}) {
  const color = getPinColor(startMinutes);
  const r = size / 2;
  const cx = r;
  const cy = r;
  const ir = r - 1; // inner radius (inset for stroke)

  // All-day or no time: solid colored circle
  if (isAllDay || startMinutes == null) {
    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={cx} cy={cy} r={ir} fill="var(--theme-map-pin)" />
        <circle cx={cx} cy={cy} r={ir} fill="none" stroke="var(--theme-map-pin-night)" strokeWidth={1.5} strokeOpacity={0.8} />
        {/* Clock tick marks at 12, 3, 6, 9 */}
        <line x1={cx} y1={cy - ir} x2={cx} y2={cy - ir + 3} stroke="var(--theme-marker-tick)" strokeWidth={1} strokeOpacity={0.7} />
        <line x1={cx + ir} y1={cy} x2={cx + ir - 3} y2={cy} stroke="var(--theme-marker-tick)" strokeWidth={1} strokeOpacity={0.7} />
        <line x1={cx} y1={cy + ir} x2={cx} y2={cy + ir - 3} stroke="var(--theme-marker-tick)" strokeWidth={1} strokeOpacity={0.7} />
        <line x1={cx - ir} y1={cy} x2={cx - ir + 3} y2={cy} stroke="var(--theme-marker-tick)" strokeWidth={1} strokeOpacity={0.7} />
      </svg>
    );
  }

  const end = endMinutes ?? startMinutes + 60;

  // Convert minutes-since-midnight to 12-hour clock angle (0° = 12 o'clock, clockwise)
  const startAngle = ((startMinutes % 720) / 720) * 360;
  const endAngle = ((end % 720) / 720) * 360;

  let sweep = endAngle - startAngle;
  if (sweep <= 0) sweep += 360;
  if (sweep > 360) sweep = 360;

  const toXY = (deg: number) => ({
    x: cx + ir * Math.sin((deg * Math.PI) / 180),
    y: cy - ir * Math.cos((deg * Math.PI) / 180),
  });

  const s = toXY(startAngle);
  const e = toXY(endAngle);
  const largeArc = sweep > 180 ? 1 : 0;

  const wedgePath = `M ${cx} ${cy} L ${s.x} ${s.y} A ${ir} ${ir} 0 ${largeArc} 1 ${e.x} ${e.y} Z`;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={cx} cy={cy} r={ir} fill="var(--theme-map-pin)" />
      <path d={wedgePath} fill={color} />
      <circle cx={cx} cy={cy} r={ir} fill="none" stroke="var(--theme-map-pin-night)" strokeWidth={1.5} strokeOpacity={0.8} />
      {/* Clock tick marks at 12, 3, 6, 9 */}
      <line x1={cx} y1={cy - ir} x2={cx} y2={cy - ir + 3} stroke="var(--theme-marker-tick)" strokeWidth={1} strokeOpacity={0.7} />
      <line x1={cx + ir} y1={cy} x2={cx + ir - 3} y2={cy} stroke="var(--theme-marker-tick)" strokeWidth={1} strokeOpacity={0.7} />
      <line x1={cx} y1={cy + ir} x2={cx} y2={cy + ir - 3} stroke="var(--theme-marker-tick)" strokeWidth={1} strokeOpacity={0.7} />
      <line x1={cx - ir} y1={cy} x2={cx - ir + 3} y2={cy} stroke="var(--theme-marker-tick)" strokeWidth={1} strokeOpacity={0.7} />
    </svg>
  );
}

export function MapMarker({
  latitude,
  longitude,
  startMinutes,
  endMinutes,
  isAllDay,
  eventCount = 1,
  onClick,
  zoom = 12,
  label,
  organizer,
  tags,
  orderNumber,
  labelOffsetX = 91,
  labelOffsetY = -14,
  showLeaderLine = false,
  isFeatured = false,
}: MapMarkerProps) {
  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onClick();
    },
    [onClick]
  );

  const { showLabel, showOrganizer, showTagIcons } = getLabelVisibility(zoom, { hasLabel: !!label, isFeatured });
  const isNumbered = orderNumber != null;

  return (
    <Marker latitude={latitude} longitude={longitude}>
      {/* Zero-size anchor at lat/lng; everything positioned absolutely from here */}
      <div className="relative group" style={{ width: 0, height: 0, zIndex: isFeatured ? 10 : 1 }}>
        {/* Clickable pin */}
        <button
          className="absolute cursor-pointer transition-transform group-hover:scale-110 active:scale-95 focus:outline-none p-2"
          style={{ transform: 'translate(-50%, -50%)' }}
          onClick={handleClick}
          aria-label={`Event${eventCount > 1 ? ` (${eventCount} events)` : ''}`}
        >
          <div className="relative flex items-center justify-center">
            {/* Clock-face pin */}
            <div className={`rounded-full ${isFeatured ? 'ring-2 ring-[var(--theme-accent)]/60' : ''}`}>
              <ClockPin
                startMinutes={startMinutes}
                endMinutes={endMinutes}
                isAllDay={isAllDay}
                size={19}
              />
            </div>
            {/* Badge: itinerary stop number or multi-event count */}
            {isNumbered ? (
              <span
                className="absolute -top-1.5 -right-3 bg-[var(--theme-marker-badge-bg)] text-[var(--theme-marker-badge-text)] text-2xs font-bold rounded-full flex items-center justify-center"
                style={{ minWidth: 20, height: 18, padding: '0 3px' }}
              >
                #{orderNumber}
              </span>
            ) : eventCount > 1 ? (
              <span
                className="absolute -top-1 -right-2 bg-[var(--theme-marker-badge-bg)] text-[var(--theme-marker-badge-text)] text-2xs font-bold rounded-full flex items-center justify-center"
                style={{ width: 16, height: 16 }}
              >
                {eventCount}
              </span>
            ) : null}
          </div>
        </button>

        {/* Leader line from pin center to label */}
        {showLabel && showLeaderLine && (
          <svg
            className="absolute overflow-visible pointer-events-none"
            style={{ left: 0, top: 0, width: 0, height: 0 }}
          >
            <line
              x1={0}
              y1={0}
              x2={labelOffsetX}
              y2={labelOffsetY}
              stroke="var(--theme-marker-tick)" strokeOpacity={0.35}
              strokeWidth={1}
            />
          </svg>
        )}

        {/* Label card */}
        {showLabel && (
          <div
            className="absolute cursor-pointer"
            style={{
              left: labelOffsetX,
              top: labelOffsetY,
              transform: 'translateX(-50%)',
            }}
            onClick={handleClick}
          >
            <div className={`px-2 py-0.5 rounded text-2xs max-w-[140px] leading-tight transition-colors shadow-md border ${
              isFeatured
                ? 'bg-[var(--theme-bg-secondary)] border-[var(--theme-accent)]/50 group-hover:bg-[var(--theme-bg-tertiary)] group-hover:border-[var(--theme-accent)]/70 text-[var(--theme-text-primary)] border-2'
                : 'bg-[var(--theme-bg-secondary)] border-[var(--theme-border-primary)] group-hover:bg-[var(--theme-bg-tertiary)] text-[var(--theme-text-primary)]'
            }`}>
              <div className="truncate whitespace-nowrap">{label}</div>
              {showOrganizer && organizer && (
                <div className="truncate whitespace-nowrap text-[var(--theme-text-secondary)]">{organizer}</div>
              )}
              {showTagIcons && tags && tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-0.5 mt-0.5">
                  {tags.map((tag) => (
                    <TagBadge key={tag} tag={tag} iconOnly iconClassName="w-[15px] h-[15px]" />
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </Marker>
  );
}

interface ClusterMarkerProps {
  latitude: number;
  longitude: number;
  /** Number of distinct locations grouped in this cluster. */
  locationCount: number;
  /** Total events across those locations. */
  eventCount: number;
  onClick: () => void;
}

/** Numbered bubble standing in for several nearby pins; click zooms in. */
export function ClusterMarker({ latitude, longitude, locationCount, eventCount, onClick }: ClusterMarkerProps) {
  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onClick();
    },
    [onClick]
  );
  // Grow gently with size so dense areas read as heavier
  const size = locationCount >= 50 ? 60 : locationCount >= 15 ? 52 : 44;

  return (
    <Marker latitude={latitude} longitude={longitude} anchor="center">
      <button
        type="button"
        onClick={handleClick}
        className="flex items-center justify-center rounded-full cursor-pointer font-bold text-sm shadow-lg border-2 transition-transform hover:scale-110 active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent)] focus-visible:ring-offset-2 bg-[var(--theme-marker-badge-bg)] text-[var(--theme-marker-badge-text)] border-[var(--theme-map-pin-night)]"
        style={{ width: size, height: size }}
        aria-label={`${eventCount} events at ${locationCount} locations, zoom in`}
        title={`${eventCount} events`}
      >
        {eventCount}
      </button>
    </Marker>
  );
}
