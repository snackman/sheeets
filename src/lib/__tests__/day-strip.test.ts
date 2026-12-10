import { describe, it, expect } from 'vitest';
import type { ETHDenverEvent } from '../types';
import {
  activeDateAtOffset,
  availableDayParts,
  buildStripDays,
  findDayHeaderIndex,
  findDayPartIndex,
  splitPastDays,
  type StripListItem,
} from '../day-strip';

function ev(id: string, dateISO: string, startTime: string, extra: Partial<ETHDenverEvent> = {}): ETHDenverEvent {
  return {
    id,
    date: dateISO,
    dateISO,
    startTime,
    endTime: '',
    isAllDay: false,
    organizer: '',
    name: id,
    address: '',
    cost: '',
    isFree: false,
    vibe: '',
    tags: [],
    conference: 'Test',
    link: '',
    hasFood: false,
    hasBar: false,
    note: '',
    timeOfDay: 'evening',
    ...extra,
  };
}

describe('buildStripDays', () => {
  it('counts events per day, ascending, so counts follow whatever events are passed in', () => {
    const events = [ev('a', '2026-12-04', '9:00a'), ev('b', '2026-12-03', '9:00a'), ev('c', '2026-12-04', '1:00p')];
    const days = buildStripDays(events);
    expect(days.map((d) => [d.dateISO, d.count])).toEqual([['2026-12-03', 1], ['2026-12-04', 2]]);
    expect(days[0]).toMatchObject({ weekday: 'Thu', dayNum: 3, longLabel: 'Thursday, December 3' });
  });

  it('shrinks counts when events are filtered out and drops days with none', () => {
    const all = [ev('a', '2026-12-03', '9:00a'), ev('b', '2026-12-04', '1:00p'), ev('c', '2026-12-04', '2:00p')];
    expect(buildStripDays(all.filter((e) => e.id !== 'b')).map((d) => d.count)).toEqual([1, 1]);
    expect(buildStripDays(all.filter((e) => e.dateISO === '2026-12-04')).map((d) => d.dateISO)).toEqual(['2026-12-04']);
  });

  it('ignores events without a date', () => {
    expect(buildStripDays([ev('a', '', '9:00a')])).toEqual([]);
  });
});

describe('splitPastDays', () => {
  const days = ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05'].map((dateISO) => ({ dateISO }));

  it('folds days already over once the event is underway', () => {
    const { past, current } = splitPastDays(days, '2026-12-04');
    expect(past.map((d) => d.dateISO)).toEqual(['2026-12-02', '2026-12-03']);
    expect(current.map((d) => d.dateISO)).toEqual(['2026-12-04', '2026-12-05']);
  });

  it('keeps every day before the event starts', () => {
    expect(splitPastDays(days, '2026-11-30')).toEqual({ past: [], current: days });
  });

  it('keeps every day once the event is over (nothing left to jump ahead to)', () => {
    expect(splitPastDays(days, '2026-12-09')).toEqual({ past: [], current: days });
  });

  it('keeps every day until today is known', () => {
    expect(splitPastDays(days, null)).toEqual({ past: [], current: days });
  });
});

describe('day part jumps', () => {
  const items: StripListItem[] = [
    { kind: 'date-header', dateISO: '2026-12-03' },
    { kind: 'event', event: ev('feat', '2026-12-03', '10:00p'), featured: true },
    { kind: 'event', event: ev('allday', '2026-12-03', '12:00a', { isAllDay: true }) },
    { kind: 'event', event: ev('late', '2026-12-03', '1:00a') },
    { kind: 'event', event: ev('am', '2026-12-03', '9:30a') },
    { kind: 'event', event: ev('pm', '2026-12-03', '1:00p') },
    { kind: 'ad' },
    { kind: 'event', event: ev('eve', '2026-12-03', '6:00p') },
    { kind: 'date-header', dateISO: '2026-12-04' },
    { kind: 'event', event: ev('only-am', '2026-12-04', '8:00a') },
  ];

  it('finds the header of a day', () => {
    expect(findDayHeaderIndex(items, '2026-12-04')).toBe(8);
    expect(findDayHeaderIndex(items, '2030-01-01')).toBe(-1);
  });

  it('jumps to the first timed event at or after the part, skipping featured, all-day and small hours', () => {
    expect(findDayPartIndex(items, '2026-12-03', 'morning')).toBe(4);
    expect(findDayPartIndex(items, '2026-12-03', 'afternoon')).toBe(5);
    expect(findDayPartIndex(items, '2026-12-03', 'evening')).toBe(7);
  });

  it('does not run past the end of the day', () => {
    expect(findDayPartIndex(items, '2026-12-04', 'afternoon')).toBe(-1);
    expect(findDayPartIndex(items, '2026-12-04', 'morning')).toBe(9);
  });

  it('only counts a part when an event starts inside its window', () => {
    const eveningOnly: StripListItem[] = [
      { kind: 'date-header', dateISO: '2026-12-05' },
      { kind: 'event', event: ev('e1', '2026-12-05', '6:00p') },
      { kind: 'event', event: ev('e2', '2026-12-05', '9:00p') },
    ];
    expect(availableDayParts(eveningOnly, '2026-12-05')).toEqual({ morning: false, afternoon: false, evening: true });
  });

  it('reports which parts have something to jump to', () => {
    expect(availableDayParts(items, '2026-12-03')).toEqual({ morning: true, afternoon: true, evening: true });
    expect(availableDayParts(items, '2026-12-04')).toEqual({ morning: true, afternoon: false, evening: false });
    expect(availableDayParts(items, null)).toEqual({ morning: false, afternoon: false, evening: false });
  });
});

describe('activeDateAtOffset', () => {
  const headers = [
    { dateISO: '2026-12-03', start: 0 },
    { dateISO: '2026-12-04', start: 1000 },
    { dateISO: '2026-12-05', start: 2400 },
  ];

  it('is the last day whose header has reached the top', () => {
    expect(activeDateAtOffset(headers, 0)).toBe('2026-12-03');
    expect(activeDateAtOffset(headers, 999)).toBe('2026-12-03');
    expect(activeDateAtOffset(headers, 1000)).toBe('2026-12-04');
    expect(activeDateAtOffset(headers, 99999)).toBe('2026-12-05');
  });

  it('is null with no days', () => {
    expect(activeDateAtOffset([], 10)).toBeNull();
  });
});
