/**
 * Pure helpers behind the sticky day strip (list + table views).
 *
 * Kept free of React so the grouping, "earlier days" collapsing and
 * Morning / Afternoon / Evening jump targets can be unit tested directly.
 */

import type { ETHDenverEvent } from './types';
import { parseTimeToMinutes } from './time-parse';
import { getConferenceNow } from './filters';

export type DayPart = 'morning' | 'afternoon' | 'evening';

/** Start-of-part thresholds, in minutes since midnight. */
export const DAY_PARTS: { id: DayPart; label: string; startMinutes: number }[] = [
  { id: 'morning', label: 'Morning', startMinutes: 6 * 60 },
  { id: 'afternoon', label: 'Afternoon', startMinutes: 12 * 60 },
  { id: 'evening', label: 'Evening', startMinutes: 17 * 60 },
];

export interface StripDay {
  dateISO: string;
  /** "Thu" */
  weekday: string;
  /** 3 */
  dayNum: number;
  /** Accessible name, e.g. "Thursday, December 3" */
  longLabel: string;
  /** Events on this day that match the active filters. */
  count: number;
}

/** A flattened list row, as far as the strip cares. */
export interface StripListItem {
  kind: string;
  dateISO?: string;
  event?: ETHDenverEvent;
  /** Featured events are injected at the top of a day, out of time order. */
  featured?: boolean;
}

function parseISO(dateISO: string): Date {
  const [y, m, d] = dateISO.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

/** Group the (already filtered) events by day, ascending, with a count each. */
export function buildStripDays(events: ETHDenverEvent[]): StripDay[] {
  const counts = new Map<string, number>();
  for (const e of events) {
    if (!e.dateISO) continue;
    counts.set(e.dateISO, (counts.get(e.dateISO) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([dateISO, count]) => {
      const d = parseISO(dateISO);
      return {
        dateISO,
        weekday: d.toLocaleDateString('en-US', { weekday: 'short' }),
        dayNum: d.getDate(),
        longLabel: d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }),
        count,
      };
    });
}

/**
 * Split days into those already over and those still to come (or today).
 * Past days are only separated once the event is underway, i.e. today falls
 * inside the range and at least one day is still ahead. Before it starts, or
 * after it ends, every day stays visible.
 */
export function splitPastDays<T extends { dateISO: string }>(
  days: T[],
  todayISO: string | null,
): { past: T[]; current: T[] } {
  if (!todayISO || days.length === 0) return { past: [], current: days };
  const past = days.filter((d) => d.dateISO < todayISO);
  const current = days.filter((d) => d.dateISO >= todayISO);
  if (past.length === 0 || current.length === 0) return { past: [], current: days };
  return { past, current };
}

/** 'YYYY-MM-DD' for today in the conference's time zone. */
export function getTodayISO(conference?: string): string {
  const now = getConferenceNow(conference);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Index of a day's date-header row in a flat list, or -1. */
export function findDayHeaderIndex(items: StripListItem[], dateISO: string): number {
  return items.findIndex((it) => it.kind === 'date-header' && it.dateISO === dateISO);
}

/**
 * Index of the first timed event on `dateISO` that starts within the given
 * part of the day (6a-12p, 12p-5p, 5p-midnight), or -1 when the day has none. Relies on the day's
 * events being sorted by start time (as both views do) and ignores featured
 * rows, which are pinned to the top of the day regardless of time.
 */
export function findDayPartIndex(items: StripListItem[], dateISO: string, part: DayPart): number {
  const headerIdx = findDayHeaderIndex(items, dateISO);
  if (headerIdx < 0) return -1;
  const idxPart = DAY_PARTS.findIndex((p) => p.id === part);
  const threshold = DAY_PARTS[idxPart].startMinutes;
  // A part only counts if an event starts inside its window, before the next part begins.
  const limit = idxPart + 1 < DAY_PARTS.length ? DAY_PARTS[idxPart + 1].startMinutes : 24 * 60;
  for (let i = headerIdx + 1; i < items.length; i++) {
    const it = items[i];
    if (it.kind === 'date-header') break;
    if (it.kind !== 'event' || !it.event || it.featured || it.event.isAllDay) continue;
    const minutes = parseTimeToMinutes(it.event.startTime);
    if (minutes !== null && minutes >= threshold && minutes < limit) return i;
  }
  return -1;
}

/** Which parts of the day have something to jump to. */
export function availableDayParts(items: StripListItem[], dateISO: string | null): Record<DayPart, boolean> {
  const result: Record<DayPart, boolean> = { morning: false, afternoon: false, evening: false };
  if (!dateISO) return result;
  for (const p of DAY_PARTS) result[p.id] = findDayPartIndex(items, dateISO, p.id) >= 0;
  return result;
}

/**
 * The day whose header was last scrolled past (or the first day at the top).
 * `headers` are in document order, `offset` is the scroll position that
 * counts as "the top of the list".
 */
export function activeDateAtOffset(
  headers: { dateISO: string; start: number }[],
  offset: number,
): string | null {
  if (headers.length === 0) return null;
  let active = headers[0].dateISO;
  for (const h of headers) {
    if (h.start <= offset) active = h.dateISO;
    else break;
  }
  return active;
}
