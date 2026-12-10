'use client';

import { memo, useRef, useState, useEffect, useLayoutEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Modal } from './Modal';
import { AlertTriangle, Download, ExternalLink, Plus, Check, X, Users } from 'lucide-react';
import type { ETHDenverEvent, ReactionEmoji, FriendInfo } from '@/lib/types';
import { trackEventClick, trackTableExport, trackOutboundClick } from '@/lib/analytics';
import { trackEvent } from '@/lib/event-tracking';
import { formatTimeRange, venueLabel, isSafeHttpUrl } from '@/lib/utils';
import { AddressLink } from './AddressLink';
import { TagBadge } from './TagBadge';
import { EventCard } from './EventCard';
import { ClaimEventLink } from './ClaimEventLink';
import { CalendarIcon } from './icons/CalendarIcon';
import { FriendAvatarStack } from './FriendAvatarStack';
import UserAvatar from './UserAvatar';
import { distanceMeters } from '@/lib/geo';
import { imageCache, FlyerLightbox } from './OGImage';
import { EmptyEvents } from './EmptyEvents';
import { DayStrip } from './DayStrip';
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

interface TableViewProps {
  events: ETHDenverEvent[];
  /** Resets all filters; shown as a button in the empty state. */
  onClearFilters?: () => void;
  totalCount: number;
  itinerary?: Set<string>;
  onItineraryToggle?: (eventId: string) => void;
  onScrolledChange?: (scrolled: boolean) => void;
  friendsCountByEvent?: Map<string, number>;
  friendsByEvent?: Map<string, FriendInfo[]>;
  checkedInFriendsByEvent?: Map<string, FriendInfo[]>;
  checkInCounts?: Map<string, number>;
  reactionsByEvent?: Map<string, { emoji: ReactionEmoji; count: number; reacted: boolean }[]>;
  onToggleReaction?: (eventId: string, emoji: ReactionEmoji) => void;
  commentCounts?: Map<string, number>;
  conference?: string;
  /** Featured events to show in a prominent section at the top of the table */
  featuredEvents?: ETHDenverEvent[];
  /** Whether user is signed in (the friends column is only shown when true) */
  isSignedIn?: boolean;
  /** Callback to open sign-in modal */
  onSignIn?: () => void;
  /** Set of event IDs that are currently live */
  liveEventIds?: Map<string, 'green' | 'yellow' | 'red'>;
  /** User's current location for distance display */
  userLocation?: { lat: number; lng: number } | null;
  getRsvpStatus?: (eventId: string) => 'idle' | 'confirmed';
  onRsvp?: (eventId: string, lumaUrl: string, eventName: string) => void;
}

/** Day-of-week abbreviations for mobile badges */
const DAY_ABBR: Record<number, string> = {
  0: 'Sun', 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat',
};

/** Format a dateISO string like "2026-02-10" into "Mon Feb 10" */
function formatDateHeader(dateISO: string): string {
  // Parse as local date (avoid timezone offset issues with new Date(string))
  const [year, month, day] = dateISO.split('-').map(Number);
  const d = new Date(year, month - 1, day);
  const dayName = d.toLocaleDateString('en-US', { weekday: 'short' });
  const monthName = d.toLocaleDateString('en-US', { month: 'short' });
  const dayNum = d.getDate();
  return `${dayName} ${monthName} ${dayNum}`;
}

/** Render a styled day badge on mobile, plain text on desktop */
function DayBadge({ dateISO, label }: { dateISO: string; label: string }) {
  const [year, month, day] = dateISO.split('-').map(Number);
  const d = new Date(year, month - 1, day);
  const dow = d.getDay();
  const abbr = DAY_ABBR[dow];

  return (
    <>
      <span className="sm:hidden inline-flex items-center gap-0.5 text-xs">
        <span className="font-bold">{abbr}</span>
        <span>{label.replace(/^\w+\s/, '')}</span>
      </span>
      <span className="hidden sm:inline">{label}</span>
    </>
  );
}

/** Group events by dateISO, preserving order */
function groupByDate(events: ETHDenverEvent[]): { dateISO: string; label: string; events: ETHDenverEvent[] }[] {
  const groups: { dateISO: string; label: string; events: ETHDenverEvent[] }[] = [];
  let current: typeof groups[number] | null = null;

  for (const event of events) {
    if (!current || current.dateISO !== event.dateISO) {
      current = { dateISO: event.dateISO, label: formatDateHeader(event.dateISO), events: [] };
      groups.push(current);
    }
    current.events.push(event);
  }

  return groups;
}

/** Format distance for display */
function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)}m`;
  const km = meters / 1000;
  return km < 10 ? `${km.toFixed(1)}km` : `${Math.round(km)}km`;
}

/** Friends going modal for table view */
function FriendsGoingModal({ eventName, friends, onClose }: { eventName: string; friends: FriendInfo[]; onClose: () => void }) {
  return (
    <Modal onClose={onClose} labelledBy="table-friends-going-title" backdropClassName="bg-black/60" className="bg-[var(--theme-bg-secondary)] border border-[var(--theme-border-primary)] rounded-xl shadow-2xl w-full max-w-sm">
      <div>
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--theme-border-primary)]">
          <div className="min-w-0 flex-1">
            <h3 id="table-friends-going-title" className="text-sm font-bold text-[var(--theme-text-primary)]">Friends Going</h3>
            <p className="text-xs text-[var(--theme-text-secondary)] truncate">{eventName}</p>
          </div>
          <button onClick={onClose} className="inline-flex items-center justify-center min-h-11 min-w-11 -m-2.5 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)] transition-colors cursor-pointer shrink-0 ml-2" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="overflow-y-auto max-h-[60vh] p-3 space-y-2">
          {friends.map((friend) => (
            <div key={friend.userId} className="flex items-center gap-3 px-3 py-2 rounded-lg bg-[var(--theme-bg-tertiary)]">
              <div className="w-8 h-8 rounded-full shrink-0 overflow-hidden" style={{ backgroundColor: 'color-mix(in srgb, var(--friend-blue) 20%, transparent)' }}>
                <UserAvatar avatarUrl={friend.avatarUrl} xHandle={friend.xHandle} displayName={friend.displayName} userId={friend.userId} size="sm" className="!w-full !h-full" />
              </div>
              <span className="text-sm text-[var(--theme-text-primary)] truncate">{friend.displayName}</span>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}

/** Columns: star, [friends when signed in], time, organizer, event, location, tags */
const STAR_COL_W = 36;
const FRIENDS_COL_W = 44;
const WHEN_COL_W = 136;

/** Rough row heights used until a row has been measured. */
const ESTIMATE_HEADER_ROW = 31;
const ESTIMATE_EVENT_ROW = 41;

type TableItem =
  | { kind: 'date-header'; dateISO: string; label: string }
  | { kind: 'featured'; event: ETHDenverEvent }
  | { kind: 'event'; event: ETHDenverEvent };

/** Events already reported as seen: rows mount and unmount as you scroll. */
const trackedImpressions = new Set<string>();

/** Flatten the day groups (header, featured rows, event rows) into one virtualised list. */
function buildTableItems(
  groups: { dateISO: string; label: string; events: ETHDenverEvent[] }[],
  featuredEvents?: ETHDenverEvent[],
): TableItem[] {
  const items: TableItem[] = [];
  for (const group of groups) {
    items.push({ kind: 'date-header', dateISO: group.dateISO, label: group.label });
    if (featuredEvents) {
      for (const event of featuredEvents) {
        if (event.dateISO === group.dateISO) items.push({ kind: 'featured', event });
      }
    }
    for (const event of group.events) items.push({ kind: 'event', event });
  }
  return items;
}

/** Stable virtualizer keys, so measured heights follow their rows. */
function buildTableKeys(items: TableItem[]): string[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const base =
      item.kind === 'date-header' ? `h:${item.dateISO}`
      : item.kind === 'featured' ? `f:${item.event.id}`
      : `e:${item.event.id}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}#${n}`;
  });
}

export const TableView = memo(function TableView({
  events,
  itinerary,
  onItineraryToggle,
  onScrolledChange,
  friendsCountByEvent,
  friendsByEvent,
  checkedInFriendsByEvent,
  checkInCounts,
  reactionsByEvent,
  onToggleReaction,
  commentCounts,
  conference,
  featuredEvents,
  isSignedIn,
  liveEventIds,
  userLocation,
  getRsvpStatus,
  onRsvp,
  onClearFilters,
}: TableViewProps) {
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [currentDateLabel, setCurrentDateLabel] = useState<string>('Time');
  const lastScrolledRef = useRef(false);
  const lastScrollTopRef = useRef(0);
  const [selectedEvent, setSelectedEvent] = useState<ETHDenverEvent | null>(null);
  const [friendsModalEvent, setFriendsModalEvent] = useState<{ name: string; friends: FriendInfo[] } | null>(null);

  const groups = useMemo(() => groupByDate(events), [events]);

  /* ---- flyer lightbox navigation ---- */
  const [lightboxEventIndex, setLightboxEventIndex] = useState<number | null>(null);
  const [, setImageLoadTick] = useState(0);

  const allEvents = useMemo(() => groups.flatMap((g) => g.events), [groups]);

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

  // Compute dynamic tags column width based on max tag count across visible events
  const tagsColWidth = useMemo(() => {
    const maxTags = Math.min(10, events.reduce((max, e) => Math.max(max, e.tags.length), 0));
    return maxTags * 24 + 24; // 24px per icon (20px + 4px gap) + 24px cell padding
  }, [events]);

  /* ---- virtualised rows ---- */
  const items = useMemo(() => buildTableItems(groups, featuredEvents), [groups, featuredEvents]);
  const itemKeys = useMemo(() => buildTableKeys(items), [items]);
  const showFriends = !!isSignedIn;
  const columnCount = showFriends ? 7 : 6;

  // The sticky header row sits in the scroll content ahead of the rows.
  const theadRef = useRef<HTMLTableSectionElement>(null);
  const [theadHeight, setTheadHeight] = useState(0);
  useLayoutEffect(() => {
    const el = theadRef.current;
    if (!el) return;
    const measure = () => setTheadHeight((prev) => (prev === el.offsetHeight ? prev : el.offsetHeight));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollContainerRef.current,
    getItemKey: (index) => itemKeys[index] ?? index,
    estimateSize: (index) => (items[index]?.kind === 'date-header' ? ESTIMATE_HEADER_ROW : ESTIMATE_EVENT_ROW),
    overscan: 12,
    scrollMargin: theadHeight,
    scrollPaddingStart: theadHeight,
  });

  /* ---- day strip ---- */
  const isClient = useIsClient();
  const todayISO = isClient ? getTodayISO(conference) : null;
  const stripDays = useMemo(() => buildStripDays(events), [events]);
  const [activeDateISO, setActiveDateISO] = useState<string | null>(null);
  const availableParts = useMemo(() => availableDayParts(items, activeDateISO), [items, activeDateISO]);

  const handleSelectDay = useCallback((dateISO: string) => {
    const idx = findDayHeaderIndex(items, dateISO);
    if (idx < 0) return;
    virtualizer.scrollToIndex(idx, { align: 'start' });
    setActiveDateISO(dateISO);
  }, [items, virtualizer]);

  const handleSelectPart = useCallback((part: DayPart) => {
    if (!activeDateISO) return;
    const idx = findDayPartIndex(items, activeDateISO, part);
    if (idx >= 0) virtualizer.scrollToIndex(idx, { align: 'start' });
  }, [items, activeDateISO, virtualizer]);

  // Reset to "Time" when groups change (e.g. filter change). Adjusted during
  // render rather than in an effect to avoid an extra commit.
  const [prevGroups, setPrevGroups] = useState(groups);
  if (groups !== prevGroups) {
    setPrevGroups(groups);
    setCurrentDateLabel('Time');
  }

  // Which day is at the top: drives the header's date label and the strip.
  const headerIndices = useMemo(
    () => items.reduce<number[]>((acc, item, i) => { if (item.kind === 'date-header') acc.push(i); return acc; }, []),
    [items],
  );
  const updateCurrentDate = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const headers = headerIndices.map((index) => {
      const item = items[index];
      const cached = virtualizer.measurementsCache[index];
      return {
        dateISO: item.kind === 'date-header' ? item.dateISO : '',
        // relative to the first row, i.e. just below the sticky header
        start: cached ? cached.start - virtualizer.options.scrollMargin : 0,
      };
    });
    const scrollTop = container.scrollTop;
    const active = activeDateAtOffset(headers, scrollTop + 1);
    setActiveDateISO((prev) => (prev === active ? prev : active));
    // Past the first screen the "WHEN" header shows the day being read.
    const label = scrollTop <= 5 || !active ? 'Time' : formatDateHeader(active);
    setCurrentDateLabel((prev) => (prev === label ? prev : label));
  }, [headerIndices, items, virtualizer]);

  // Start on today once the event is underway; otherwise at the top.
  const startedRef = useRef(false);
  const hasItems = items.length > 0;
  useEffect(() => {
    if (startedRef.current || !todayISO || !hasItems) return;
    startedRef.current = true;
    const { past, current } = splitPastDays(stripDays, todayISO);
    const today = current.find((d) => d.dateISO >= todayISO);
    if (past.length > 0 && today) {
      const idx = findDayHeaderIndex(items, today.dateISO);
      if (idx > 0) virtualizer.scrollToIndex(idx, { align: 'start' });
    }
    // read once, on the first populated render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayISO, hasItems]);

  useEffect(() => {
    updateCurrentDate();
  }, [updateCurrentDate, theadHeight]);

  // Notify the parent on scroll (hide the filter bar on scroll down, show on
  // scroll up or at the top), and refresh the current day.
  const handleScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container || groups.length === 0) return;

    const scrollTop = container.scrollTop;
    const atTop = scrollTop <= 5;
    const scrollingDown = scrollTop > lastScrollTopRef.current + 2;
    const scrollingUp = scrollTop < lastScrollTopRef.current - 2;
    lastScrollTopRef.current = scrollTop;

    // Only hide the filter bar if there's enough overflow that hiding it won't
    // eliminate the scroll, which would cause a show->hide->show jitter loop.
    const overflowAmount = container.scrollHeight - container.clientHeight;
    const nearBottom = scrollTop + container.clientHeight >= container.scrollHeight - 50;
    const shouldHide = !atTop && !nearBottom && scrollingDown && overflowAmount > 80;
    const shouldShow = atTop || scrollingUp;

    if (shouldHide && !lastScrolledRef.current) {
      lastScrolledRef.current = true;
      onScrolledChange?.(true);
    } else if (shouldShow && lastScrolledRef.current) {
      lastScrolledRef.current = false;
      onScrolledChange?.(false);
    }

    updateCurrentDate();
  }, [groups, onScrolledChange, updateCurrentDate]);

  // Generate and download CSV from currently displayed events
  const downloadCSV = useCallback(() => {
    trackTableExport();
    const escapeCSV = (value: string) => {
      if (value.includes(',') || value.includes('"') || value.includes('\n')) {
        return `"${value.replace(/"/g, '""')}"`;
      }
      return value;
    };

    const header = ['Date', 'Start Time', 'End Time', 'Organizer', 'Event Name', 'Address', 'Cost', 'Tags', 'Link'];
    const rows = events.map((e) => [
      e.date,
      e.startTime,
      e.endTime,
      e.organizer,
      e.name,
      e.address,
      e.cost,
      e.tags.join(', '),
      e.link,
    ].map(escapeCSV));

    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plan-wtf-events.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, [events]);

  const virtualRows = virtualizer.getVirtualItems();
  const margin = virtualizer.options.scrollMargin;
  const paddingTop = virtualRows.length > 0 ? virtualRows[0].start - margin : 0;
  const paddingBottom = virtualRows.length > 0
    ? virtualizer.getTotalSize() - (virtualRows[virtualRows.length - 1].end - margin)
    : 0;
  const fixedColsWidth = STAR_COL_W + (showFriends ? FRIENDS_COL_W : 0) + WHEN_COL_W;
  const onShowFriendsModal = (name: string, friends: FriendInfo[]) => setFriendsModalEvent({ name, friends });

  return (
    <div className="max-w-full mx-auto px-2 sm:px-4 pb-3 flex-1 min-h-0 min-w-0 flex flex-col w-full">
      <DayStrip
        className="shrink-0 -mx-2 sm:-mx-4 mb-2"
        days={stripDays}
        todayISO={todayISO}
        activeDateISO={activeDateISO}
        availableParts={availableParts}
        onSelectDay={handleSelectDay}
        onSelectPart={handleSelectPart}
      />
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="overflow-auto rounded-lg border border-[var(--theme-border-primary)] flex-1 min-h-0 min-w-0 overscroll-none"
      >
        <table className="w-full text-sm text-left table-fixed" style={{ minWidth: Math.max(640, fixedColsWidth + tagsColWidth + 420) }}>
          {/* star, friends (signed in), when, organizer, event, where, tags. No stray
              whitespace in here: text nodes are invalid inside <colgroup>. */}
          <colgroup>
            <col style={{ width: STAR_COL_W }} />
            {showFriends && <col style={{ width: FRIENDS_COL_W }} />}
            <col style={{ width: WHEN_COL_W }} />
            <col className="hidden sm:table-column" style={{ width: `calc((100% - ${fixedColsWidth}px - ${tagsColWidth}px) * 0.22)` }} />
            <col style={{ width: `calc((100% - ${fixedColsWidth}px - ${tagsColWidth}px) * 0.50)` }} />
            <col style={{ width: `calc((100% - ${fixedColsWidth}px - ${tagsColWidth}px) * 0.28)` }} />
            <col style={{ width: tagsColWidth }} />
          </colgroup>
          <thead ref={theadRef} className="text-xs uppercase tracking-wider text-[var(--theme-table-header-text)] bg-[var(--theme-table-header-bg)] border-b border-[var(--theme-border-primary)] sticky top-0 z-[var(--z-sticky)]">
            <tr>
              <th className="py-2.5"><span className="sr-only">Add to plan</span><div className="flex justify-center"><CalendarIcon className="w-5 h-5" /></div></th>
              {showFriends && (
                <th className="px-1 py-2.5 text-center" title="Friends going"><span className="sr-only">Friends going</span><Users className="w-3.5 h-3.5 mx-auto" aria-hidden="true" /></th>
              )}
              <th className="px-3 py-2.5 whitespace-nowrap align-middle">
                {currentDateLabel === 'Time' ? (
                  'WHEN'
                ) : (
                  <span className="text-[var(--theme-table-header-text)] font-semibold">
                    <span className="hidden sm:inline">{currentDateLabel.toUpperCase()}</span>
                    <span className="sm:hidden flex flex-col leading-tight">
                      {(() => {
                        const g = groups.find(gr => formatDateHeader(gr.dateISO) === currentDateLabel);
                        if (!g) return <span className="text-xs">{currentDateLabel.toUpperCase()}</span>;
                        const [y, m, d] = g.dateISO.split('-').map(Number);
                        const date = new Date(y, m - 1, d);
                        const dow = date.getDay();
                        return (
                          <>
                            <span className="text-xs font-bold">{DAY_ABBR[dow]}</span>
                            <span className="text-2xs">{currentDateLabel.replace(/^\w+\s/, '').toUpperCase()}</span>
                          </>
                        );
                      })()}
                    </span>
                  </span>
                )}
              </th>
              <th className="px-3 py-2.5 hidden sm:table-cell">Organizer</th>
              <th className="px-3 py-2.5">Event</th>
              <th className="px-3 py-2.5">Where</th>
              <th className="px-3 py-2.5">
                <div className="flex items-center justify-between">
                  <span>Tags</span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={downloadCSV}
                      className="p-1 rounded text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)] transition-colors cursor-pointer"
                      title="Download CSV"
                      aria-label="Download CSV"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    <a
                      href="https://plan.wtf/data"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1 rounded text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)] transition-colors"
                      title="Open spreadsheet"
                      aria-label="Open spreadsheet"
                      onClick={() => trackOutboundClick('spreadsheet', 'https://plan.wtf/data')}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--theme-border-primary)]/50">
            {paddingTop > 0 && (
              <tr aria-hidden="true" style={{ border: 0 }}><td colSpan={columnCount} style={{ height: paddingTop, padding: 0, border: 0 }} /></tr>
            )}
            {virtualRows.map((vr) => {
              const item = items[vr.index];
              if (!item) return null;
              if (item.kind === 'date-header') {
                return (
                  <tr
                    key={vr.key}
                    data-index={vr.index}
                    data-date={item.dateISO}
                    ref={virtualizer.measureElement}
                    className="bg-[var(--theme-date-sep-bg)]"
                  >
                    <td className="border-b border-[var(--theme-date-sep-border)]"></td>
                    <td
                      colSpan={columnCount - 1}
                      className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wider border-b border-[var(--theme-date-sep-border)] text-[var(--theme-date-sep-text)]"
                    >
                      <DayBadge dateISO={item.dateISO} label={item.label} />
                    </td>
                  </tr>
                );
              }
              const Row = item.kind === 'featured' ? FeaturedTableRow : TableRow;
              return (
                <Row
                  key={vr.key}
                  event={item.event}
                  dataIndex={vr.index}
                  measureRef={virtualizer.measureElement}
                  itinerary={itinerary}
                  onItineraryToggle={onItineraryToggle}
                  friendsByEvent={friendsByEvent}
                  checkInCounts={checkInCounts}
                  onSelectEvent={setSelectedEvent}
                  conference={conference}
                  showFriends={showFriends}
                  liveEventIds={liveEventIds}
                  userLocation={userLocation}
                  onShowFriends={onShowFriendsModal}
                />
              );
            })}
            {paddingBottom > 0 && (
              <tr aria-hidden="true" style={{ border: 0 }}><td colSpan={columnCount} style={{ height: paddingBottom, padding: 0, border: 0 }} /></tr>
            )}
          </tbody>
        </table>
      </div>
      {events.length === 0 && (
        <EmptyEvents onClearFilters={onClearFilters} />
      )}
      {selectedEvent && createPortal(
        <EventDetailModal
          event={selectedEvent}
          isInItinerary={itinerary?.has(selectedEvent.id) ?? false}
          onItineraryToggle={onItineraryToggle}
          friendsCount={friendsCountByEvent?.get(selectedEvent.id) ?? 0}
          friendsGoing={friendsByEvent?.get(selectedEvent.id)}
          checkedInFriends={checkedInFriendsByEvent?.get(selectedEvent.id)}
          reactions={reactionsByEvent?.get(selectedEvent.id)}
          onToggleReaction={onToggleReaction}
          commentCount={commentCounts?.get(selectedEvent.id)}
          onClose={() => setSelectedEvent(null)}
          rsvpStatus={getRsvpStatus?.(selectedEvent.id)}
          onRsvp={selectedEvent.link ? () => onRsvp?.(selectedEvent.id, selectedEvent.link!, selectedEvent.name) : undefined}
          onOpenLightbox={() => {
            const idx = allEvents.findIndex((e) => e.id === selectedEvent.id);
            if (idx >= 0) {
              setSelectedEvent(null);
              setLightboxEventIndex(idx);
            }
          }}
        />,
        document.body
      )}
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
      {friendsModalEvent && createPortal(
        <FriendsGoingModal
          eventName={friendsModalEvent.name}
          friends={friendsModalEvent.friends}
          onClose={() => setFriendsModalEvent(null)}
        />,
        document.body
      )}
    </div>
  );
});

/** Modal overlay showing full EventCard for a selected table row */
function EventDetailModal({
  event,
  isInItinerary,
  onItineraryToggle,
  friendsCount,
  friendsGoing,
  checkedInFriends,
  reactions,
  onToggleReaction,
  commentCount,
  onClose,
  rsvpStatus,
  onRsvp,
  onOpenLightbox,
}: {
  event: ETHDenverEvent;
  isInItinerary: boolean;
  onItineraryToggle?: (eventId: string) => void;
  friendsCount: number;
  friendsGoing?: FriendInfo[];
  checkedInFriends?: FriendInfo[];
  reactions?: { emoji: ReactionEmoji; count: number; reacted: boolean }[];
  onToggleReaction?: (eventId: string, emoji: ReactionEmoji) => void;
  commentCount?: number;
  onClose: () => void;
  rsvpStatus?: 'idle' | 'confirmed';
  onRsvp?: () => void;
  onOpenLightbox?: () => void;
}) {
  return (
    <Modal onClose={onClose} ariaLabel={event.name} className="relative w-full max-w-lg">
      <div>
          <EventCard
            event={event}
            isInItinerary={isInItinerary}
            onItineraryToggle={onItineraryToggle}
            friendsCount={friendsCount}
            friendsGoing={friendsGoing}
            checkedInFriends={checkedInFriends}
            reactions={reactions}
            onToggleReaction={onToggleReaction}
            commentCount={commentCount}
            rsvpStatus={rsvpStatus}
            onRsvp={onRsvp}
            onOpenLightbox={onOpenLightbox ? () => onOpenLightbox() : undefined}
          />
          <div className="mt-1.5 text-right">
            <ClaimEventLink event={event} className="!text-white/70 hover:!text-white" />
          </div>
      </div>
    </Modal>
  );
}

/** Shared row-level props passed down to TableRow / FeaturedTableRow */
interface TableRowSharedProps {
  event: ETHDenverEvent;
  /** Position in the virtual list, so the virtualizer can measure the row. */
  dataIndex: number;
  measureRef: (el: HTMLTableRowElement | null) => void;
  itinerary?: Set<string>;
  onItineraryToggle?: (eventId: string) => void;
  friendsByEvent?: Map<string, FriendInfo[]>;
  checkInCounts?: Map<string, number>;
  onSelectEvent: (event: ETHDenverEvent) => void;
  conference?: string;
  /** The friends column only exists for signed-in users. */
  showFriends: boolean;
  liveEventIds?: Map<string, 'green' | 'yellow' | 'red'>;
  userLocation?: { lat: number; lng: number } | null;
  onShowFriends?: (eventName: string, friends: FriendInfo[]) => void;
}

/** Row ref: the virtualizer measures it, and the first sighting is tracked once per session. */
function useRowRef(event: ETHDenverEvent, conference: string | undefined, measureRef: (el: HTMLTableRowElement | null) => void) {
  const rowRef = useRef<HTMLTableRowElement | null>(null);
  const impressionTracked = useRef(false);

  useEffect(() => {
    const el = rowRef.current;
    if (!el || impressionTracked.current || trackedImpressions.has(event.id)) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !impressionTracked.current) {
          impressionTracked.current = true;
          trackedImpressions.add(event.id);
          trackEvent({
            event_id: event.id,
            event_name: event.name,
            event_type: 'impression',
            conference,
            source: 'table',
          });
          observer.disconnect();
        }
      },
      { threshold: 0.5 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [event.id, event.name, conference]);

  return useCallback((el: HTMLTableRowElement | null) => {
    rowRef.current = el;
    measureRef(el);
  }, [measureRef]);
}

function StarCell({ eventId, isInItinerary, onItineraryToggle }: { eventId: string; isInItinerary: boolean; onItineraryToggle?: (eventId: string) => void }) {
  return (
    <td className="px-2 py-2">
      <button
        onClick={() => onItineraryToggle?.(eventId)}
        className="cursor-pointer p-0.5 hit-44 inline-flex items-center justify-center"
        aria-label="Add to plan"
        aria-pressed={isInItinerary}
        title={isInItinerary ? 'Remove from plan' : 'Add to plan'}
      >
        <span className={`w-6 h-6 flex items-center justify-center rounded-full border transition-colors ${
          isInItinerary
            ? 'text-[var(--theme-accent)] border-[var(--theme-accent)]'
            : 'text-[var(--theme-text-secondary)] border-[var(--theme-border-primary)] hover:text-[var(--theme-text-primary)]'
        }`} style={isInItinerary ? { backgroundColor: 'var(--theme-accent-muted)' } : undefined}>
          {isInItinerary ? <Check className="w-3 h-3" strokeWidth={3} /> : <Plus className="w-3 h-3" strokeWidth={2.5} />}
        </span>
      </button>
    </td>
  );
}

/** Friends going (signed-in users only; the column is absent otherwise). */
function FriendsCell({ event, friendsByEvent, onShowFriends }: { event: ETHDenverEvent; friendsByEvent?: Map<string, FriendInfo[]>; onShowFriends?: (eventName: string, friends: FriendInfo[]) => void }) {
  const friends = friendsByEvent?.get(event.id);
  return (
    <td
      className="px-1 py-2"
      onClick={(e) => { e.stopPropagation(); if (friends && friends.length > 0) onShowFriends?.(event.name, friends); }}
    >
      <div className="flex justify-center">
        {friends && friends.length > 0 ? <FriendAvatarStack friends={friends} maxShow={1} size="sm" /> : null}
      </div>
    </td>
  );
}

/** Start-end time, never wider than its column (it used to spill into Organizer). */
function TimeCell({ event, liveUrgency, checkInCount, userLocation }: {
  event: ETHDenverEvent;
  liveUrgency?: 'green' | 'yellow' | 'red';
  checkInCount: number;
  userLocation?: { lat: number; lng: number } | null;
}) {
  const range = formatTimeRange(event);
  return (
    <td className="px-3 py-2 text-[var(--theme-text-secondary)] overflow-hidden">
      <div className="flex items-start sm:items-center sm:flex-wrap gap-x-1.5">
        {liveUrgency && (
          <span
            className={`w-1.5 h-1.5 rounded-full animate-pulse shrink-0 mt-1.5 sm:mt-0 ${liveUrgency === 'red' ? 'bg-danger-dot' : liveUrgency === 'yellow' ? 'bg-warn-dot' : 'bg-success-dot'}`}
            title={liveUrgency === 'red' ? 'Ending soon' : liveUrgency === 'yellow' ? 'Less than 1hr left' : 'Live now'}
          />
        )}
        <span className="relative inline-block">
          <span className="sm:inline hidden whitespace-nowrap">{range}</span>
          <span className="sm:hidden flex flex-col leading-tight">
            {range === 'All day' ? (
              <span>All day</span>
            ) : (
              <>
                <span>{event.startTime}</span>
                {event.endTime && <span className="text-2xs text-[var(--theme-text-muted)]">{event.endTime}</span>}
              </>
            )}
          </span>
          {checkInCount > 0 && (
            <span className="absolute -top-1.5 -right-3 min-w-[14px] h-[14px] flex items-center justify-center rounded-full bg-success text-success-on text-2xs font-bold px-0.5 pointer-events-none">
              {checkInCount}
            </span>
          )}
        </span>
        {userLocation && event.lat && event.lng && (
          <span className="text-2xs text-[var(--theme-text-muted)]">{formatDistance(distanceMeters(userLocation.lat, userLocation.lng, event.lat, event.lng))}</span>
        )}
      </div>
    </td>
  );
}

function VenueCell({ event }: { event: ETHDenverEvent }) {
  const venue = venueLabel(event.address);
  return (
    <td className="px-3 py-2 text-[var(--theme-text-secondary)] truncate max-w-[20ch] sm:max-w-none" title={event.address}>
      {venue ? (
        <AddressLink address={event.address} navAddress={event.matchedAddress} lat={event.lat} lng={event.lng}
          eventId={event.id} eventName={event.name} ariaLabel={`Directions to ${venue}`}
          className="hover:text-[var(--theme-accent)] transition-colors">
          {venue}
        </AddressLink>
      ) : null}
    </td>
  );
}

function TagsCell({ event }: { event: ETHDenverEvent }) {
  return (
    <td className="px-3 py-2 whitespace-nowrap">
      <div className="flex gap-1 items-center" title={event.tags.join(', ')}>
        {event.tags.slice(0, 10).map((tag) => (
          <TagBadge key={tag} tag={tag} iconOnly />
        ))}
      </div>
    </td>
  );
}

function rowKeyDown(event: ETHDenverEvent, onSelectEvent: (event: ETHDenverEvent) => void) {
  return (e: React.KeyboardEvent<HTMLTableRowElement>) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
      e.preventDefault();
      onSelectEvent(event);
    }
  };
}

/** A single featured event row with impression tracking */
function FeaturedTableRow({
  event,
  dataIndex,
  measureRef,
  itinerary,
  onItineraryToggle,
  friendsByEvent,
  checkInCounts,
  onSelectEvent,
  conference,
  showFriends,
  liveEventIds,
  userLocation,
  onShowFriends,
}: TableRowSharedProps) {
  const ref = useRowRef(event, conference, measureRef);
  const isInItinerary = itinerary?.has(event.id) ?? false;

  return (
    <tr
      ref={ref}
      data-index={dataIndex}
      className="hover:bg-[var(--theme-bg-secondary)]/70 transition-colors cursor-pointer bg-[var(--theme-bg-primary)]"
      style={{ outline: '2px solid var(--theme-popup-featured-border)', outlineOffset: '-2px' }}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('a, button')) return;
        onSelectEvent(event);
      }}
      tabIndex={0}
      aria-label={`${event.name}, ${event.date} ${event.startTime}`}
      aria-haspopup="dialog"
      onKeyDown={rowKeyDown(event, onSelectEvent)}
    >
      <StarCell eventId={event.id} isInItinerary={isInItinerary} onItineraryToggle={onItineraryToggle} />
      {showFriends && <FriendsCell event={event} friendsByEvent={friendsByEvent} onShowFriends={onShowFriends} />}
      <TimeCell event={event} liveUrgency={liveEventIds?.get(event.id)} checkInCount={checkInCounts?.get(event.id) ?? 0} userLocation={userLocation} />
      <td className="px-3 py-2 text-[var(--theme-text-secondary)] truncate hidden sm:table-cell" title={event.organizer}>{event.organizer}</td>
      <td className="px-3 py-2 font-medium text-[var(--theme-text-primary)] overflow-hidden truncate max-w-[25ch] sm:max-w-none" title={event.name}>
        <span className="inline-flex items-center gap-1.5 max-w-full truncate">
          <span className="shrink-0 text-2xs font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded" style={{ color: 'var(--theme-popup-featured-border)', background: 'var(--theme-accent-muted)' }}>Featured</span>
          {isSafeHttpUrl(event.link) ? (
            <a href={event.link} target="_blank" rel="noopener noreferrer" className="hover:text-[var(--theme-accent)] transition-colors truncate"
              onClick={() => { trackEventClick(event.name, event.link!); trackEvent({ event_id: event.id, event_name: event.name, event_type: 'click', conference, url: event.link!, source: 'table' }); }}>
              {event.name}
            </a>
          ) : (<span className="truncate">{event.name}</span>)}
        </span>
        {event.organizer && (<div className="sm:hidden text-[var(--theme-text-secondary)] text-xs font-normal truncate mt-0.5">{event.organizer}</div>)}
      </td>
      <VenueCell event={event} />
      <TagsCell event={event} />
    </tr>
  );
}

/** A single regular event row with impression tracking */
function TableRow({
  event,
  dataIndex,
  measureRef,
  itinerary,
  onItineraryToggle,
  friendsByEvent,
  checkInCounts,
  onSelectEvent,
  conference,
  showFriends,
  liveEventIds,
  userLocation,
  onShowFriends,
}: TableRowSharedProps) {
  const ref = useRowRef(event, conference, measureRef);
  const isInItinerary = itinerary?.has(event.id) ?? false;

  return (
    <tr
      ref={ref}
      data-index={dataIndex}
      className={`hover:bg-[var(--theme-bg-secondary)]/70 transition-colors cursor-pointer ${event.isDuplicate ? 'bg-danger-bg' : 'bg-[var(--theme-bg-primary)]'}`}
      style={event.isFeatured && !event.isDuplicate ? { outline: '2px solid var(--theme-popup-featured-border)', outlineOffset: '-2px' } : undefined}
      title={event.isDuplicate ? 'Possible duplicate — same name, date, and time as another event' : undefined}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.closest('a, button')) return;
        onSelectEvent(event);
      }}
      tabIndex={0}
      aria-label={`${event.name}, ${event.date} ${event.startTime}`}
      aria-haspopup="dialog"
      onKeyDown={rowKeyDown(event, onSelectEvent)}
    >
      {/* Star (toggles itinerary) */}
      <StarCell eventId={event.id} isInItinerary={isInItinerary} onItineraryToggle={onItineraryToggle} />

      {/* Friends avatars */}
      {showFriends && <FriendsCell event={event} friendsByEvent={friendsByEvent} onShowFriends={onShowFriends} />}

      {/* Time */}
      <TimeCell event={event} liveUrgency={liveEventIds?.get(event.id)} checkInCount={checkInCounts?.get(event.id) ?? 0} userLocation={userLocation} />

      {/* Organizer (hidden on mobile portrait — shown inside Event cell instead) */}
      <td className="px-3 py-2 text-[var(--theme-text-secondary)] truncate hidden sm:table-cell" title={event.organizer}>
        {event.organizer}
      </td>

      {/* Event Name (+ organizer on mobile portrait) */}
      <td className="px-3 py-2 font-medium text-[var(--theme-text-primary)] overflow-hidden truncate max-w-[25ch] sm:max-w-none" title={event.name}>
        <span className="inline-flex items-center gap-1 max-w-full truncate">
          {event.isDuplicate && (
            <span title="Duplicate entry in sheet"><AlertTriangle className="w-3.5 h-3.5 text-danger-text shrink-0" /></span>
          )}
          {isSafeHttpUrl(event.link) ? (
            <a
              href={event.link}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[var(--theme-accent)] transition-colors truncate"
              onClick={() => {
                trackEventClick(event.name, event.link!);
                trackEvent({
                  event_id: event.id,
                  event_name: event.name,
                  event_type: 'click',
                  conference,
                  url: event.link!,
                  source: 'table',
                });
              }}
            >
              {event.name}
            </a>
          ) : (
            <span className="truncate">{event.name}</span>
          )}
        </span>
        {event.organizer && (
          <div className="sm:hidden text-[var(--theme-text-secondary)] text-xs font-normal truncate mt-0.5">
            {event.organizer}
          </div>
        )}
      </td>

      {/* Location */}
      <VenueCell event={event} />

      {/* Tags — single row, all visible */}
      <TagsCell event={event} />
    </tr>
  );
}
