'use client';

import { memo, useMemo, useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { ETHDenverEvent, ReactionEmoji, NativeAd, FriendInfo } from '@/lib/types';
import { formatDateLabel } from '@/lib/utils';
import { sortByStartTime } from '@/lib/time-parse';
import {
  activeDateAtOffset,
  availableDayParts,
  buildStripDays,
  findDayHeaderIndex,
  findDayPartIndex,
  getTodayISO,
  splitPastDays,
  type DayPart,
} from '@/lib/day-strip';
import { useIsClient } from '@/hooks/useIsClient';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { EventCard } from './EventCard';
import NativeAdCard from './NativeAdCard';
import { imageCache, FlyerLightbox } from './OGImage';
import { EmptyEvents } from './EmptyEvents';
import { DayStrip } from './DayStrip';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

interface ListViewProps {
  events: ETHDenverEvent[];
  /** Resets all filters; shown as a button in the empty state. */
  onClearFilters?: () => void;
  totalCount: number;
  itinerary?: Set<string>;
  onItineraryToggle?: (eventId: string) => void;
  friendsCountByEvent?: Map<string, number>;
  friendsByEvent?: Map<string, FriendInfo[]>;
  checkedInFriendsByEvent?: Map<string, FriendInfo[]>;
  checkInCounts?: Map<string, number>;
  reactionsByEvent?: Map<string, { emoji: ReactionEmoji; count: number; reacted: boolean }[]>;
  onToggleReaction?: (eventId: string, emoji: ReactionEmoji) => void;
  commentCounts?: Map<string, number>;
  nativeAds?: NativeAd[];
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
  scrollToEventId?: string;
  /** Override ad insertion frequency (default 8). Controlled by A/B testing. */
  adFrequency?: number;
  /** Called when an ad becomes visible (for A/B impression tracking) */
  onAdImpression?: (adId: string) => void;
  /** Called when an ad is clicked (for A/B click tracking) */
  onAdClick?: (adId: string) => void;
  /** Which conference context (for per-ad tracking) */
  conference?: string;
  /** Featured events to show in a prominent section above the list */
  featuredEvents?: ETHDenverEvent[];
  onCheckIn?: (eventId: string) => void;
  checkInLoading?: boolean;
  liveEventIds?: Map<string, 'green' | 'yellow' | 'red'>;
  userLocation?: { lat: number; lng: number } | null;
  getRsvpStatus?: (eventId: string) => 'idle' | 'confirmed';
  onRsvp?: (eventId: string, lumaUrl: string, eventName: string) => void;
}

interface DateGroup {
  dateISO: string;
  label: string;
  events: ETHDenverEvent[];
}

type VirtualListItem =
  | { kind: 'date-header'; dateISO: string; label: string; eventCount: number }
  | { kind: 'event'; event: ETHDenverEvent; featured?: boolean }
  | { kind: 'ad'; ad: NativeAd };

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

/** Build the flat virtual list from date-grouped events, interleaving ads.
 *  Featured events are injected at the top of their date group (before time-sorted events). */
function buildFlatList(
  dateGroups: DateGroup[],
  activeAds: NativeAd[],
  adFrequency: number,
  featuredEvents?: ETHDenverEvent[],
): VirtualListItem[] {
  const items: VirtualListItem[] = [];
  let globalEventIndex = 0;

  // Index featured events by date for quick lookup
  const featuredByDate = new Map<string, ETHDenverEvent[]>();
  if (featuredEvents) {
    for (const fe of featuredEvents) {
      const key = fe.dateISO || 'unknown';
      if (!featuredByDate.has(key)) featuredByDate.set(key, []);
      featuredByDate.get(key)!.push(fe);
    }
  }

  for (const group of dateGroups) {
    items.push({
      kind: 'date-header',
      dateISO: group.dateISO,
      label: group.label,
      eventCount: group.events.length,
    });

    // Insert featured events at top of their date group
    const dateFeatured = featuredByDate.get(group.dateISO);
    if (dateFeatured) {
      for (const event of dateFeatured) {
        items.push({ kind: 'event', event, featured: true });
        globalEventIndex++;
      }
    }

    for (const event of group.events) {
      items.push({ kind: 'event', event });
      globalEventIndex++;

      // Insert ad based on frequency (configurable via A/B testing)
      if (activeAds.length > 0 && adFrequency > 0 && globalEventIndex % adFrequency === 0) {
        const adIndex = (Math.floor(globalEventIndex / adFrequency) - 1) % activeAds.length;
        items.push({ kind: 'ad', ad: activeAds[adIndex] });
      }
    }
  }

  return items;
}

/**
 * Stable virtualizer keys, so measured row heights stay attached to their
 * item when the list changes (index keys would hand a card's height to
 * whichever item lands on that index next). Repeats of one event, e.g. a
 * featured event listed twice in its day, get a suffix.
 */
function buildItemKeys(items: VirtualListItem[]): string[] {
  const seen = new Map<string, number>();
  return items.map((item, i) => {
    const base =
      item.kind === 'date-header' ? `h:${item.dateISO}`
      : item.kind === 'event' ? `e:${item.event.id}`
      : `a:${item.ad.id}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}#${n}`;
  });
}

/** Rough heights used until a row has been measured. */
const ESTIMATE_HEADER = 44;
const ESTIMATE_AD = 120;
const ESTIMATE_EVENT = 96;

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */


export const ListView = memo(function ListView({
  events,
  itinerary,
  onItineraryToggle,
  friendsCountByEvent,
  friendsByEvent,
  checkedInFriendsByEvent,
  checkInCounts,
  reactionsByEvent,
  onToggleReaction,
  commentCounts,
  nativeAds,
  scrollContainerRef,
  scrollToEventId,
  adFrequency = 8,
  onAdImpression,
  onAdClick,
  conference,
  featuredEvents,
  onCheckIn,
  checkInLoading,
  liveEventIds,
  userLocation,
  getRsvpStatus,
  onRsvp,
  onClearFilters,
}: ListViewProps) {
  const activeAds = useMemo(() => nativeAds?.filter(ad => ad.active !== false) || [], [nativeAds]);

  /* ---- date-group the events ---- */
  const dateGroups: DateGroup[] = useMemo(() => {
    const groupMap = new Map<string, ETHDenverEvent[]>();
    for (const event of events) {
      const key = event.dateISO || 'unknown';
      if (!groupMap.has(key)) groupMap.set(key, []);
      groupMap.get(key)!.push(event);
    }
    return Array.from(groupMap.entries())
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([dateISO, groupEvents]) => ({
        dateISO,
        label: dateISO === 'unknown' ? 'Date TBD' : formatDateLabel(dateISO),
        events: groupEvents.sort(sortByStartTime),
      }));
  }, [events]);

  /* ---- flatten into virtual items ---- */
  const flatItems = useMemo(
    () => buildFlatList(dateGroups, activeAds, adFrequency, featuredEvents),
    [dateGroups, activeAds, adFrequency, featuredEvents],
  );

  /* ---- fallback scroll container ref ---- */
  const internalRef = useRef<HTMLDivElement>(null);
  const containerRef = scrollContainerRef ?? internalRef;

  const itemKeys = useMemo(() => buildItemKeys(flatItems), [flatItems]);
  // Dense rows are for phones; wider screens keep the regular card.
  const isPhone = useMediaQuery('(max-width: 639.98px)');

  /* ---- day strip ---- */
  const isClient = useIsClient();
  const todayISO = isClient ? getTodayISO(conference) : null;
  const stripDays = useMemo(() => buildStripDays(events), [events]);
  const stripRef = useRef<HTMLDivElement>(null);
  // The strip sits at the top of the scroll container, so the rows start below it.
  const [stripHeight, setStripHeight] = useState(0);
  const hasStrip = stripDays.length > 0;
  useLayoutEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    // The strip changes height at the sm breakpoint (one row vs two), so keep watching it.
    const measure = () => setStripHeight((prev) => (prev === el.offsetHeight ? prev : el.offsetHeight));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasStrip]);

  /* ---- virtualizer ---- */
  // Row heights come from the default ResizeObserver measurement. Don't call
  // virtualizer.measure() on data changes: it discards every measured height
  // and mounted rows never resize again, which left cards overlapping.
  const virtualizer = useVirtualizer({
    count: flatItems.length,
    getScrollElement: () => containerRef.current,
    getItemKey: (index) => itemKeys[index] ?? index,
    estimateSize: (index) => {
      const item = flatItems[index];
      if (!item) return ESTIMATE_EVENT;
      if (item.kind === 'date-header') return ESTIMATE_HEADER;
      if (item.kind === 'ad') return ESTIMATE_AD;
      return ESTIMATE_EVENT;
    },
    overscan: 4,
    initialOffset: 0,
    scrollMargin: stripHeight,
    scrollPaddingStart: stripHeight,
  });

  /* ---- start at the top when the result set changes; once the event is
          underway, open on today instead of on days that are over ---- */
  const startedRef = useRef(false);
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    el.scrollTop = 0;
    if (startedRef.current || !todayISO || flatItems.length === 0) return;
    startedRef.current = true;
    const { past, current } = splitPastDays(stripDays, todayISO);
    const today = current.find((d) => d.dateISO >= todayISO);
    if (past.length > 0 && today) {
      const idx = findDayHeaderIndex(flatItems, today.dateISO);
      if (idx > 0) virtualizer.scrollToIndex(idx, { align: 'start' });
    }
    // flatItems is read once, on the first populated render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events, todayISO, containerRef]);

  /* ---- flyer lightbox navigation ---- */
  const [lightboxEventIndex, setLightboxEventIndex] = useState<number | null>(null);
  // Counter to force re-render when an OG image finishes loading into the cache
  const [, setImageLoadTick] = useState(0);

  // Build ordered list of event indices (skip ads and headers)
  const eventIndices = useMemo(
    () => flatItems.reduce<number[]>((acc, item, i) => { if (item.kind === 'event') acc.push(i); return acc; }, []),
    [flatItems]
  );

  const lightboxEvent = lightboxEventIndex !== null ? flatItems[lightboxEventIndex] : null;
  const lightboxImageUrl = lightboxEvent?.kind === 'event' && lightboxEvent.event.link
    ? imageCache.get(lightboxEvent.event.link) ?? null
    : null;
  const lightboxRsvpUrl = lightboxEvent?.kind === 'event' ? lightboxEvent.event.link : undefined;

  const lightboxPosInEvents = lightboxEventIndex !== null ? eventIndices.indexOf(lightboxEventIndex) : -1;

  const hasImageAtPos = useCallback((pos: number) => {
    const idx = eventIndices[pos];
    const item = flatItems[idx];
    return item?.kind === 'event' && !!(item.event.link && imageCache.get(item.event.link));
  }, [eventIndices, flatItems]);

  const canPrev = lightboxPosInEvents > 0 && eventIndices.slice(0, lightboxPosInEvents).some((idx) => {
    const item = flatItems[idx];
    return item?.kind === 'event' && !!(item.event.link && imageCache.get(item.event.link));
  });
  const canNext = lightboxPosInEvents >= 0 && lightboxPosInEvents < eventIndices.length - 1 && eventIndices.slice(lightboxPosInEvents + 1).some((idx) => {
    const item = flatItems[idx];
    return item?.kind === 'event' && !!(item.event.link && imageCache.get(item.event.link));
  });

  // Preload current + adjacent event OG images when lightbox is open
  useEffect(() => {
    if (lightboxPosInEvents < 0) return;
    const toPreload: number[] = [lightboxPosInEvents];
    for (let d = 1; d <= 2; d++) {
      if (lightboxPosInEvents + d < eventIndices.length) toPreload.push(lightboxPosInEvents + d);
      if (lightboxPosInEvents - d >= 0) toPreload.push(lightboxPosInEvents - d);
    }
    for (const pos of toPreload) {
      const idx = eventIndices[pos];
      const item = flatItems[idx];
      if (item.kind === 'event' && item.event.link && !imageCache.has(item.event.link)) {
        const params = new URLSearchParams({ url: item.event.link });
        if (item.event.id) params.set('eventId', item.event.id);
        fetch(`/api/og?${params.toString()}`)
          .then(res => res.json())
          .then(data => {
            imageCache.set(item.event.link!, data.imageUrl);
            setImageLoadTick(n => n + 1);
          })
          .catch(() => {
            imageCache.set(item.event.link!, null);
            setImageLoadTick(n => n + 1);
          });
      }
    }
  }, [lightboxPosInEvents, eventIndices, flatItems]);

  const handleLightboxPrev = useCallback(() => {
    if (!canPrev) return;
    for (let p = lightboxPosInEvents - 1; p >= 0; p--) {
      if (hasImageAtPos(p)) { setLightboxEventIndex(eventIndices[p]); return; }
    }
  }, [canPrev, eventIndices, lightboxPosInEvents, hasImageAtPos]);

  const handleLightboxNext = useCallback(() => {
    if (!canNext) return;
    for (let p = lightboxPosInEvents + 1; p < eventIndices.length; p++) {
      if (hasImageAtPos(p)) { setLightboxEventIndex(eventIndices[p]); return; }
    }
  }, [canNext, eventIndices, lightboxPosInEvents, hasImageAtPos]);

  /* ---- which day is in view (drives the strip's highlighted chip) ---- */
  // Indices of date-header items within flatItems (recomputed only when
  // flatItems identity changes, not on every scroll event).
  const dateHeaderIndices = useMemo(
    () => flatItems.reduce<number[]>((acc, item, i) => {
      if (item.kind === 'date-header') acc.push(i);
      return acc;
    }, []),
    [flatItems],
  );

  const [activeDateISO, setActiveDateISO] = useState<string | null>(null);

  const updateActiveDate = useCallback(() => {
    const scrollEl = containerRef.current;
    if (!scrollEl) return;

    // Header offsets are relative to the start of the rows (below the strip).
    const headers = dateHeaderIndices.map((index) => {
      const item = flatItems[index];
      const cached = virtualizer.measurementsCache[index];
      return {
        dateISO: item.kind === 'date-header' ? item.dateISO : '',
        start: cached ? cached.start - virtualizer.options.scrollMargin : 0,
      };
    });

    const next = activeDateAtOffset(headers, scrollEl.scrollTop + 1);
    setActiveDateISO((prev) => (prev === next ? prev : next));
  }, [containerRef, dateHeaderIndices, flatItems, virtualizer]);

  useEffect(() => {
    const scrollEl = containerRef.current;
    if (!scrollEl) return;

    updateActiveDate();

    scrollEl.addEventListener('scroll', updateActiveDate, { passive: true });
    return () => scrollEl.removeEventListener('scroll', updateActiveDate);
  }, [containerRef, updateActiveDate, stripHeight]);

  /* ---- scrollToEventId support ---- */
  useEffect(() => {
    if (!scrollToEventId) return;
    const idx = flatItems.findIndex(
      (item) => item.kind === 'event' && item.event.id === scrollToEventId,
    );
    if (idx >= 0) {
      virtualizer.scrollToIndex(idx, { align: 'start', behavior: 'smooth' });
    }
  }, [scrollToEventId, flatItems, virtualizer]);

  /* ---- day strip actions ---- */
  const availableParts = useMemo(() => availableDayParts(flatItems, activeDateISO), [flatItems, activeDateISO]);

  const handleSelectDay = useCallback((dateISO: string) => {
    const idx = findDayHeaderIndex(flatItems, dateISO);
    if (idx < 0) return;
    virtualizer.scrollToIndex(idx, { align: 'start' });
    setActiveDateISO(dateISO);
  }, [flatItems, virtualizer]);

  const handleSelectPart = useCallback((part: DayPart) => {
    if (!activeDateISO) return;
    const idx = findDayPartIndex(flatItems, activeDateISO, part);
    if (idx >= 0) virtualizer.scrollToIndex(idx, { align: 'start' });
  }, [flatItems, activeDateISO, virtualizer]);

  /* ---- empty state ---- */
  if (events.length === 0) {
    return (
      <EmptyEvents onClearFilters={onClearFilters} />
    );
  }

  const virtualItems = virtualizer.getVirtualItems();

  return (
    <div className="max-w-3xl mx-auto px-2 sm:px-4 pb-8 relative">
      {/* Sticky day strip: jump to a day or part of the day. It also tells you
          which day you're in, so there's no separate floating date header. */}
      <DayStrip
        containerRef={stripRef}
        className="sticky top-0 z-[var(--z-sticky)] -mx-2 sm:-mx-4"
        days={stripDays}
        todayISO={todayISO}
        activeDateISO={activeDateISO}
        availableParts={availableParts}
        onSelectDay={handleSelectDay}
        onSelectPart={handleSelectPart}
      />

      {/* Virtual list container */}
      <div
        style={{
          height: `${virtualizer.getTotalSize()}px`,
          width: '100%',
          position: 'relative',
        }}
      >
        {virtualItems.map((virtualRow) => {
          const item = flatItems[virtualRow.index];

          return (
            <div
              key={virtualRow.key}
              data-index={virtualRow.index}
              ref={virtualizer.measureElement}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                width: '100%',
                transform: `translateY(${virtualRow.start - virtualizer.options.scrollMargin}px)`,
              }}
            >
              {item.kind === 'date-header' ? (
                /* Date header, in the flow of the list */
                <div className={`py-2 border-b border-[var(--theme-date-sep-border)] bg-[var(--theme-date-sep-bg)] -mx-2 px-2 sm:-mx-4 sm:px-4 rounded-lg ${virtualRow.index === 0 ? '' : 'mt-4'}`}>
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-[var(--theme-date-sep-text)]">
                      {item.label}
                    </h2>
                    <span className="text-xs text-[var(--theme-date-sep-muted)] font-medium">
                      {item.eventCount} event{item.eventCount !== 1 ? 's' : ''}
                    </span>
                  </div>
                </div>
              ) : item.kind === 'ad' ? (
                <div className="pt-2">
                  <NativeAdCard
                    ad={item.ad}
                    conference={conference}
                    onImpression={onAdImpression}
                    onClick={onAdClick}
                  />
                </div>
              ) : (
                <div className="pt-2">
                  <EventCard
                    dense={isPhone}
                    event={item.event}
                    isInItinerary={itinerary?.has(item.event.id)}
                    onItineraryToggle={onItineraryToggle}
                    friendsCount={friendsCountByEvent?.get(item.event.id)}
                    friendsGoing={friendsByEvent?.get(item.event.id)}
                    checkedInFriends={checkedInFriendsByEvent?.get(item.event.id)}
                    checkInCount={checkInCounts?.get(item.event.id)}
                    reactions={reactionsByEvent?.get(item.event.id)}
                    onToggleReaction={onToggleReaction}
                    commentCount={commentCounts?.get(item.event.id)}
                    conference={conference}
                    onCheckIn={onCheckIn}
                    checkInLoading={checkInLoading}
                    liveUrgency={liveEventIds?.get(item.event.id)}
                    userLocation={userLocation}
                    onOpenLightbox={() => setLightboxEventIndex(virtualRow.index)}
                    rsvpStatus={getRsvpStatus?.(item.event.id)}
                    onRsvp={item.event.link ? () => onRsvp?.(item.event.id, item.event.link!, item.event.name) : undefined}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Flyer lightbox with prev/next navigation */}
      {lightboxEventIndex !== null && lightboxImageUrl && lightboxEvent?.kind === 'event' && (
        <FlyerLightbox
          imageUrl={lightboxImageUrl!}
          rsvpUrl={lightboxRsvpUrl}
          onClose={() => setLightboxEventIndex(null)}
          onPrev={canPrev ? handleLightboxPrev : undefined}
          onNext={canNext ? handleLightboxNext : undefined}
          eventId={lightboxEvent.event.id}
          isInItinerary={itinerary?.has(lightboxEvent.event.id)}
          onItineraryToggle={onItineraryToggle}
          friendsGoing={friendsByEvent?.get(lightboxEvent.event.id)}
        />
      )}
    </div>
  );
});
