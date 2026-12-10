'use client';

import { thumbUrl, thumbSrcSet } from '@/lib/image-url';
import { useMemo, useState, useCallback, useEffect, useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { ETHDenverEvent, ReactionEmoji, FriendInfo } from '@/lib/types';
import { formatDateLabel } from '@/lib/utils';
import { sortByStartTime } from '@/lib/time-parse';
import { VIBE_COLORS } from '@/lib/constants';
import { TAG_ICONS } from './TagBadge';
import { StarButton } from './StarButton';
import { imageCache, FlyerLightbox } from './OGImage';
import { EmptyEvents } from './EmptyEvents';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import {
  selectStickyDateHeader,
  stickyDateHeaderEquals,
  type DateHeaderOffset,
  type StickyDateHeaderValue,
} from '@/lib/sticky-date-header';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

interface GalleryViewProps {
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
  scrollContainerRef?: React.RefObject<HTMLDivElement | null>;
  conference?: string;
  liveEventIds?: Map<string, 'green' | 'yellow' | 'red'>;
}

interface DateGroup {
  dateISO: string;
  label: string;
  events: ETHDenverEvent[];
}

/** A date header or one row of cards, so the grid can be virtualised row by row. */
type GalleryItem =
  | { kind: 'header'; dateISO: string; label: string; count: number; first: boolean }
  | { kind: 'row'; events: ETHDenverEvent[]; startIndex: number };

/** Rough row height until measured: a square card plus the grid gap. */
const FALLBACK_ROW_ESTIMATE = 220;
const HEADER_ESTIMATE = 44;

/* ------------------------------------------------------------------ */
/* GalleryCard                                                         */
/* ------------------------------------------------------------------ */

function GalleryCard({
  event,
  isInItinerary,
  onItineraryToggle,
  friendsGoing,
  liveUrgency,
  onClick,
}: {
  event: ETHDenverEvent;
  isInItinerary: boolean;
  onItineraryToggle?: (eventId: string) => void;
  friendsGoing?: FriendInfo[];
  liveUrgency?: 'green' | 'yellow' | 'red';
  onClick: () => void;
}) {
  const [imageUrl, setImageUrl] = useState<string | null>(
    event.link ? imageCache.get(event.link) ?? null : null
  );
  const [loaded, setLoaded] = useState(event.link ? imageCache.has(event.link) : true);
  const [imgError, setImgError] = useState(false);

  // Lazy-load OG image via IntersectionObserver (same pattern as OGImage component)
  const cardRef = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node || !event.link || imageCache.has(event.link)) return;

      const observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry.isIntersecting) return;
          observer.disconnect();

          const params = new URLSearchParams({ url: event.link! });
          if (event.id) params.set('eventId', event.id);

          fetch(`/api/og?${params.toString()}`)
            .then((res) => res.json())
            .then((data) => {
              imageCache.set(event.link!, data.imageUrl);
              setImageUrl(data.imageUrl);
              setLoaded(true);
            })
            .catch(() => {
              imageCache.set(event.link!, null);
              setLoaded(true);
            });
        },
        { rootMargin: '200px' }
      );

      observer.observe(node);
    },
    [event.link, event.id]
  );

  const timeDisplay = event.isAllDay
    ? 'All Day'
    : `${event.startTime}${event.endTime ? ` \u2013 ${event.endTime}` : ''}`;

  const hasImage = loaded && imageUrl && !imgError;
  const showPlaceholder = !event.link || (loaded && !imageUrl) || imgError;

  // Tag icon + color for placeholder
  const primaryTag = event.tags[0] || event.vibe;
  const TagIcon = primaryTag ? TAG_ICONS[primaryTag] : null;
  const tagColor = primaryTag ? VIBE_COLORS[primaryTag] || VIBE_COLORS['default'] : undefined;

  return (
    <div
      ref={cardRef}
      className="relative aspect-square rounded-lg overflow-hidden cursor-pointer group"
    >
      {/* Image or shimmer or placeholder */}
      {!loaded && !showPlaceholder && (
        <div className="absolute inset-0 animate-pulse bg-[var(--theme-bg-tertiary)]/50" />
      )}

      {hasImage && (
        <img
          src={thumbUrl(imageUrl, 600)}
          srcSet={thumbSrcSet(imageUrl, [320, 480, 640])}
          sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
          alt=""
          width={600}
          height={600}
          className="absolute inset-0 w-full h-full object-cover"
          loading="lazy"
          decoding="async"
          onError={() => setImgError(true)}
        />
      )}

      {showPlaceholder && (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-3"
          style={{
            backgroundColor: tagColor
              ? `color-mix(in srgb, ${tagColor} 15%, var(--theme-bg-secondary))`
              : 'var(--theme-bg-secondary)',
          }}
        >
          {TagIcon && (
            <TagIcon
              className="w-8 h-8 opacity-60"
              style={{ color: tagColor }}
            />
          )}
          <span className="text-xs text-center text-[var(--theme-text-secondary)] line-clamp-2 font-medium">
            {event.name}
          </span>
        </div>
      )}

      {/* Whole-tile flyer button (a sibling of the star button, not its ancestor) */}
      <button
        type="button"
        onClick={onClick}
        aria-label={`View flyer for ${event.name}`}
        className="absolute inset-0 z-[1] cursor-pointer"
      />

      {/* StarButton + friend avatars overlay — top-right */}
      {onItineraryToggle && (
        <div className="absolute top-1.5 right-1.5 z-10 flex items-center gap-1">
          {friendsGoing && friendsGoing.length > 0 && (
            <div className="flex items-center">
              {friendsGoing.slice(0, 3).map((friend, i) => (
                <div
                  key={friend.userId}
                  className={`w-5 h-5 rounded-full border border-white/50 shrink-0 overflow-hidden ${i > 0 ? '-ml-1.5' : ''}`}
                  style={{ zIndex: 3 - i }}
                  title={friend.displayName}
                >
                  {friend.avatarUrl ? (
                    <img
                      src={friend.avatarUrl}
                      alt=""
                      className="w-full h-full object-cover"
                      loading="lazy"
                      decoding="async"
                    />
                  ) : (
                    <div
                      className="w-full h-full flex items-center justify-center text-2xs font-bold text-white"
                      style={{
                        backgroundColor: `hsl(${Math.abs(friend.userId.split('').reduce((a, c) => ((a << 5) - a + c.charCodeAt(0)) | 0, 0)) % 360}, 60%, 45%)`,
                      }}
                    >
                      {(friend.displayName || '?')[0].toUpperCase()}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="rounded-full bg-[var(--theme-scrim)] backdrop-blur-sm" style={{ '--theme-text-secondary': 'var(--theme-on-image)', '--theme-border-primary': 'var(--theme-on-image-border)', '--theme-accent': 'var(--theme-on-image)', '--theme-accent-muted': 'var(--theme-on-image-muted)' } as React.CSSProperties}>
            <StarButton
              eventId={event.id}
              isStarred={isInItinerary}
              onToggle={onItineraryToggle}
              size="sm"
            />
          </div>
        </div>
      )}

      {/* Bottom overlay bar — gradient + name + time */}
      <div className="absolute inset-x-0 bottom-0 pointer-events-none bg-gradient-to-t from-black/70 to-transparent pt-8 pb-1.5 px-2">
        <div className="flex flex-col">
          <span className="text-white text-sm font-medium line-clamp-1">
            {event.name}
          </span>
          <span className="text-white/70 text-xs flex items-center gap-1">
            {liveUrgency && (
              <span className={`w-1.5 h-1.5 rounded-full animate-pulse shrink-0 ${
                liveUrgency === 'red' ? 'bg-danger-dot' :
                liveUrgency === 'yellow' ? 'bg-warn-dot' :
                'bg-success-dot'
              }`} />
            )}
            {timeDisplay}
          </span>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* GalleryView                                                         */
/* ------------------------------------------------------------------ */

export function GalleryView({
  events,
  scrollContainerRef,
  itinerary,
  onItineraryToggle,
  friendsByEvent,
  liveEventIds,
  onClearFilters,
}: GalleryViewProps) {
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

  /* ---- flyer lightbox navigation ---- */
  const [lightboxEventIndex, setLightboxEventIndex] = useState<number | null>(null);
  const [, setImageLoadTick] = useState(0);

  // Flat list of all events for lightbox prev/next
  const allEvents = useMemo(
    () => dateGroups.flatMap((g) => g.events),
    [dateGroups]
  );

  const lightboxEvent = lightboxEventIndex !== null ? allEvents[lightboxEventIndex] : null;
  const lightboxImageUrl = lightboxEvent?.link
    ? imageCache.get(lightboxEvent.link) ?? null
    : null;
  const lightboxRsvpUrl = lightboxEvent?.link;

  const hasImage = useCallback((idx: number) => {
    const ev = allEvents[idx];
    return !!(ev?.link && imageCache.get(ev.link));
  }, [allEvents]);

  const canPrev = lightboxEventIndex !== null && allEvents.slice(0, lightboxEventIndex).some((ev) => ev.link && imageCache.get(ev.link));
  const canNext = lightboxEventIndex !== null && allEvents.slice(lightboxEventIndex + 1).some((ev) => ev.link && imageCache.get(ev.link));

  // Preload adjacent event OG images when lightbox is open
  useEffect(() => {
    if (lightboxEventIndex === null) return;
    const toPreload: number[] = [lightboxEventIndex];
    for (let d = 1; d <= 2; d++) {
      if (lightboxEventIndex + d < allEvents.length) toPreload.push(lightboxEventIndex + d);
      if (lightboxEventIndex - d >= 0) toPreload.push(lightboxEventIndex - d);
    }
    for (const pos of toPreload) {
      const ev = allEvents[pos];
      if (ev.link && !imageCache.has(ev.link)) {
        const params = new URLSearchParams({ url: ev.link });
        if (ev.id) params.set('eventId', ev.id);
        fetch(`/api/og?${params.toString()}`)
          .then((res) => res.json())
          .then((data) => {
            imageCache.set(ev.link!, data.imageUrl);
            setImageLoadTick((n) => n + 1);
          })
          .catch(() => {
            imageCache.set(ev.link!, null);
            setImageLoadTick((n) => n + 1);
          });
      }
    }
  }, [lightboxEventIndex, allEvents]);

  const handleLightboxPrev = useCallback(() => {
    if (!canPrev) return;
    setLightboxEventIndex((i) => {
      for (let j = i! - 1; j >= 0; j--) {
        if (hasImage(j)) return j;
      }
      return i;
    });
  }, [canPrev, hasImage]);

  const handleLightboxNext = useCallback(() => {
    if (!canNext) return;
    setLightboxEventIndex((i) => {
      for (let j = i! + 1; j < allEvents.length; j++) {
        if (hasImage(j)) return j;
      }
      return i;
    });
  }, [canNext, hasImage, allEvents.length]);

  /* ---- virtualised rows of cards ---- */
  const isLarge = useMediaQuery('(min-width: 1024px)');
  const isMedium = useMediaQuery('(min-width: 768px)');
  const columns = isLarge ? 4 : isMedium ? 3 : 2;

  const items = useMemo<GalleryItem[]>(() => {
    const out: GalleryItem[] = [];
    let startIndex = 0;
    dateGroups.forEach((group, groupIdx) => {
      out.push({ kind: 'header', dateISO: group.dateISO, label: group.label, count: group.events.length, first: groupIdx === 0 });
      for (let i = 0; i < group.events.length; i += columns) {
        out.push({ kind: 'row', events: group.events.slice(i, i + columns), startIndex: startIndex + i });
      }
      startIndex += group.events.length;
    });
    return out;
  }, [dateGroups, columns]);

  const internalRef = useRef<HTMLDivElement>(null);
  const containerRef = scrollContainerRef ?? internalRef;

  // eslint-disable-next-line react-hooks/incompatible-library -- same as ListView
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => containerRef.current,
    getItemKey: (index) => {
      const item = items[index];
      if (!item) return index;
      return item.kind === 'header' ? `h:${item.dateISO}` : `r:${item.events[0]?.id}`;
    },
    estimateSize: (index) => {
      if (items[index]?.kind === 'header') return HEADER_ESTIMATE;
      const width = containerRef.current?.clientWidth;
      // card is square: (content width - gaps) / columns, plus the grid's top margin
      return width ? Math.round((Math.min(width, 1152) - 32 - (columns - 1) * 12) / columns) + 12 : FALLBACK_ROW_ESTIMATE;
    },
    overscan: 3,
  });

  // Day label stuck to the top while a day's grid scrolls past.
  const [stickyHeader, setStickyHeader] = useState<StickyDateHeaderValue | null>(null);
  const updateStickyHeader = useCallback(() => {
    const scrollEl = containerRef.current;
    if (!scrollEl) return;
    const headers: DateHeaderOffset[] = [];
    items.forEach((item, index) => {
      if (item.kind !== 'header') return;
      const cached = virtualizer.measurementsCache[index];
      headers.push({ label: item.label, eventCount: item.count, start: cached ? cached.start : 0 });
    });
    const next = selectStickyDateHeader(headers, scrollEl.scrollTop);
    setStickyHeader((prev) => (stickyDateHeaderEquals(prev, next) ? prev : next));
  }, [containerRef, items, virtualizer]);

  useEffect(() => {
    const scrollEl = containerRef.current;
    if (!scrollEl) return;
    updateStickyHeader();
    scrollEl.addEventListener('scroll', updateStickyHeader, { passive: true });
    return () => scrollEl.removeEventListener('scroll', updateStickyHeader);
  }, [containerRef, updateStickyHeader]);

  /* ---- empty state ---- */
  if (events.length === 0) {
    return (
      <EmptyEvents onClearFilters={onClearFilters} />
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-2 sm:px-4 pb-8">
      {/* Sticky date header overlay; zero-height wrapper so it never shifts the grid. */}
      <div className="sticky top-0 z-[var(--z-sticky)] h-0">
        {stickyHeader && (
          <div className="absolute top-0 left-0 w-full bg-[var(--theme-date-sep-bg)] px-3 sm:px-4 py-2 border-b border-[var(--theme-date-sep-border)] rounded-lg">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[var(--theme-date-sep-text)]">{stickyHeader.label}</h2>
              <span className="text-xs text-[var(--theme-date-sep-muted)] font-medium">
                {stickyHeader.eventCount} event{stickyHeader.eventCount !== 1 ? 's' : ''}
              </span>
            </div>
          </div>
        )}
      </div>

      <div style={{ height: `${virtualizer.getTotalSize()}px`, width: '100%', position: 'relative' }}>
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const item = items[virtualRow.index];
          if (!item) return null;
          return (
            <div
              key={virtualRow.key}
              data-index={virtualRow.index}
              ref={virtualizer.measureElement}
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${virtualRow.start}px)` }}
            >
              {item.kind === 'header' ? (
                <div className={`bg-[var(--theme-date-sep-bg)] px-3 sm:px-4 py-2 border-b border-[var(--theme-date-sep-border)] rounded-lg ${item.first ? '' : 'mt-6'}`}>
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-[var(--theme-date-sep-text)]">{item.label}</h2>
                    <span className="text-xs text-[var(--theme-date-sep-muted)] font-medium">
                      {item.count} event{item.count !== 1 ? 's' : ''}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="grid gap-3 mt-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
                  {item.events.map((event, i) => (
                    <GalleryCard
                      key={event.id}
                      event={event}
                      isInItinerary={itinerary?.has(event.id) ?? false}
                      onItineraryToggle={onItineraryToggle}
                      friendsGoing={friendsByEvent?.get(event.id)}
                      liveUrgency={liveEventIds?.get(event.id)}
                      onClick={() => setLightboxEventIndex(item.startIndex + i)}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Flyer lightbox with prev/next navigation */}
      {lightboxEventIndex !== null && lightboxImageUrl && lightboxEvent && (
        <FlyerLightbox
          imageUrl={lightboxImageUrl}
          rsvpUrl={lightboxRsvpUrl}
          onClose={() => setLightboxEventIndex(null)}
          onPrev={canPrev ? handleLightboxPrev : undefined}
          onNext={canNext ? handleLightboxNext : undefined}
          eventId={lightboxEvent.id}
          isInItinerary={itinerary?.has(lightboxEvent.id)}
          onItineraryToggle={onItineraryToggle}
          friendsGoing={friendsByEvent?.get(lightboxEvent.id)}
        />
      )}
    </div>
  );
}
