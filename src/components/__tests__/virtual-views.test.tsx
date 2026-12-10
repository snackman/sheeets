import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef } from 'react';
import type { ETHDenverEvent } from '@/lib/types';
import { ListView } from '../ListView';
import { TableView } from '../TableView';
import { DayStrip } from '../DayStrip';
import { buildStripDays } from '@/lib/day-strip';

// Cards and rows pull in auth, Supabase and analytics; the layout tests don't need them.
vi.mock('../EventCard', () => ({
  EventCard: ({ event }: { event: ETHDenverEvent }) => <div data-testid="card">{event.name}</div>,
}));
vi.mock('../NativeAdCard', () => ({ default: () => null }));
vi.mock('../OGImage', () => ({ imageCache: new Map(), FlyerLightbox: () => null }));
vi.mock('../AddressLink', () => ({
  AddressLink: ({ children, ariaLabel }: { children: React.ReactNode; ariaLabel?: string }) => (
    <button aria-label={ariaLabel}>{children}</button>
  ),
}));
vi.mock('../TagBadge', () => ({ TagBadge: ({ tag }: { tag: string }) => <span>{tag}</span> }));
vi.mock('../FriendAvatarStack', () => ({ FriendAvatarStack: () => <span data-testid="friends" /> }));
vi.mock('../UserAvatar', () => ({ default: () => null }));
vi.mock('../ClaimEventLink', () => ({ ClaimEventLink: () => null }));
vi.mock('@/lib/analytics', () => ({
  trackEventClick: vi.fn(),
  trackTableExport: vi.fn(),
  trackOutboundClick: vi.fn(),
}));
vi.mock('@/lib/event-tracking', () => ({ trackEvent: vi.fn() }));

/* ------------------------------------------------------------------ */
/* Fake layout: jsdom has none, and the virtualizer needs sizes.        */
/* ------------------------------------------------------------------ */

const VIEWPORT_HEIGHT = 700;

/** Real rows are taller than any estimate and vary, like the audit's 194-247px cards. */
function rowHeight(index: number) {
  return 190 + (index % 4) * 20;
}

const originals = {
  offsetHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight'),
  offsetWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth'),
  rect: HTMLElement.prototype.getBoundingClientRect,
  ro: globalThis.ResizeObserver,
};

function heightOf(el: HTMLElement) {
  const idx = el.getAttribute('data-index');
  return idx === null ? VIEWPORT_HEIGHT : rowHeight(Number(idx));
}

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get() { return heightOf(this as HTMLElement); } });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get() { return 390; } });
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    const h = heightOf(this);
    return { width: 390, height: h, top: 0, left: 0, bottom: h, right: 390, x: 0, y: 0, toJSON() {} } as DOMRect;
  };
  globalThis.ResizeObserver = class {
    constructor(private cb: ResizeObserverCallback) {}
    observe(target: Element) { queueMicrotask(() => this.cb([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver)); }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.matchMedia = ((query: string) => ({
    matches: query.includes('max-width'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() { return []; }
  } as unknown as typeof IntersectionObserver;
});

afterEach(() => {
  if (originals.offsetHeight) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', originals.offsetHeight);
  if (originals.offsetWidth) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', originals.offsetWidth);
  HTMLElement.prototype.getBoundingClientRect = originals.rect;
  globalThis.ResizeObserver = originals.ro;
});

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

// Far in the future, so "today" never falls inside the range and the views start at the top.
function makeEvents(perDay = 30): ETHDenverEvent[] {
  const out: ETHDenverEvent[] = [];
  for (const day of ['2099-03-03', '2099-03-04', '2099-03-05']) {
    for (let i = 0; i < perDay; i++) {
      const hour = 8 + Math.floor((i * 14) / perDay);
      out.push({
        id: `${day}-${i}`,
        date: day,
        dateISO: day,
        startTime: `${hour % 12 === 0 ? 12 : hour % 12}:00${hour >= 12 ? 'p' : 'a'}`,
        endTime: '',
        isAllDay: false,
        organizer: '',
        name: `Event ${day} #${i}`,
        address: '1 Main St, Miami, FL',
        cost: '',
        isFree: false,
        vibe: '',
        tags: [],
        conference: 'Test',
        link: '',
        hasFood: false,
        hasBar: false,
        note: '',
        timeOfDay: 'afternoon',
      });
    }
  }
  return out;
}

/** Let ResizeObserver callbacks and the re-renders they trigger settle. */
async function flush() {
  for (let i = 0; i < 4; i++) await act(async () => { await Promise.resolve(); });
}

function translateY(el: HTMLElement) {
  const m = /translateY\((-?[\d.]+)px\)/.exec(el.style.transform);
  return m ? Number(m[1]) : NaN;
}

/** The mounted rows in order, with their on-screen top and height. */
function mountedRows(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>('[data-index]'))
    .map((el) => ({ index: Number(el.dataset.index), top: translateY(el), height: heightOf(el) }))
    .sort((a, b) => a.index - b.index);
}

function expectNoOverlap(rows: { index: number; top: number; height: number }[]) {
  expect(rows.length).toBeGreaterThan(2);
  for (let i = 1; i < rows.length; i++) {
    if (rows[i].index !== rows[i - 1].index + 1) continue;
    expect(rows[i].top).toBeGreaterThanOrEqual(rows[i - 1].top + rows[i - 1].height);
  }
}

function ListHarness({ events }: { events: ETHDenverEvent[] }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} style={{ height: VIEWPORT_HEIGHT, overflow: 'auto' }}>
      <ListView events={events} totalCount={events.length} scrollContainerRef={ref} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* ListView: measured heights must stay applied                         */
/* ------------------------------------------------------------------ */

describe('ListView virtualizer', () => {
  it('places rows by their measured heights, so cards never overlap', async () => {
    const { container } = render(<ListHarness events={makeEvents()} />);
    await flush();
    expectNoOverlap(mountedRows(container));
  });

  it('keeps measured heights when the events change (a new array used to wipe them)', async () => {
    const events = makeEvents();
    const { container, rerender } = render(<ListHarness events={events} />);
    await flush();
    // New array, same content: what a filter or ad refresh produces.
    rerender(<ListHarness events={[...events]} />);
    await flush();
    expectNoOverlap(mountedRows(container));
    // Second row sits right below the (measured) header, not at an estimate.
    const rows = mountedRows(container);
    expect(rows[1].top).toBe(rows[0].top + rows[0].height);
  });
});

/* ------------------------------------------------------------------ */
/* TableView                                                           */
/* ------------------------------------------------------------------ */

describe('TableView', () => {
  it('only mounts the rows in view, not all of them', async () => {
    const events = makeEvents(200);
    const { container } = render(<TableView events={events} totalCount={events.length} />);
    await flush();
    const rendered = container.querySelectorAll('tbody tr[data-index]').length;
    expect(rendered).toBeGreaterThan(0);
    expect(rendered).toBeLessThan(events.length / 4);
  });

  it('hides the friends column for signed-out users and shows it when signed in', async () => {
    const events = makeEvents(5);
    const { rerender } = render(<TableView events={events} totalCount={events.length} isSignedIn={false} />);
    await flush();
    expect(screen.queryByRole('columnheader', { name: 'Friends going' })).toBeNull();
    expect(screen.queryByRole('button', { name: '?' })).toBeNull();

    rerender(<TableView events={events} totalCount={events.length} isSignedIn />);
    await flush();
    expect(screen.getByRole('columnheader', { name: 'Friends going' })).toBeInTheDocument();
  });

  it('gives every column header an accessible name', async () => {
    const events = makeEvents(3);
    render(<TableView events={events} totalCount={events.length} isSignedIn />);
    await flush();
    for (const th of screen.getAllByRole('columnheader')) {
      expect((th.textContent ?? '').trim().length + (th.getAttribute('aria-label')?.length ?? 0)).toBeGreaterThan(0);
    }
  });

  it('shows "All day" instead of 12:00a-11:59p', async () => {
    const [base] = makeEvents(1);
    const events = [
      { ...base, id: 'a', name: 'Gallery show', startTime: '12:00a', endTime: '11:59p', isAllDay: false },
      { ...base, id: 'b', name: 'Flagged all day', startTime: '12:00a', endTime: '', isAllDay: true },
    ];
    render(<TableView events={events} totalCount={2} />);
    await flush();
    expect(screen.getAllByText('All day').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText('12:00a-11:59p')).toBeNull();
  });

  it('labels the venue button even when the venue name is empty', async () => {
    const [base] = makeEvents(1);
    const events = [{ ...base, address: ', Miami Beach, FL' }];
    render(<TableView events={events} totalCount={1} />);
    await flush();
    for (const btn of screen.getAllByRole('button', { name: /Directions to/ })) {
      expect((btn.textContent ?? '').trim()).not.toBe('');
    }
    expect(screen.getByRole('button', { name: 'Directions to Miami Beach' })).toBeInTheDocument();
  });

  it('keeps the time in its own column (no wrap, clipped to the cell)', async () => {
    const [base] = makeEvents(1);
    render(<TableView events={[{ ...base, startTime: '12:30a', endTime: '11:30p' }]} totalCount={1} />);
    await flush();
    const time = screen.getByText('12:30a-11:30p');
    expect(time.className).toContain('whitespace-nowrap');
    expect(time.closest('td')?.className).toContain('overflow-hidden');
  });
});

/* ------------------------------------------------------------------ */
/* DayStrip                                                            */
/* ------------------------------------------------------------------ */

describe('DayStrip', () => {
  const days = buildStripDays(makeEvents(4));
  const parts = { morning: true, afternoon: false, evening: true };

  function setup(overrides: Partial<React.ComponentProps<typeof DayStrip>> = {}) {
    const onSelectDay = vi.fn();
    const onSelectPart = vi.fn();
    render(
      <DayStrip
        days={days}
        todayISO={null}
        activeDateISO="2099-03-04"
        availableParts={parts}
        onSelectDay={onSelectDay}
        onSelectPart={onSelectPart}
        {...overrides}
      />,
    );
    return { onSelectDay, onSelectPart };
  }

  it('shows a chip per day with its event count and marks the active one', () => {
    setup();
    const nav = screen.getByRole('navigation', { name: 'Jump to a day' });
    const chips = within(nav).getAllByRole('button', { name: /events?$/ });
    expect(chips).toHaveLength(3);
    expect(chips[1]).toHaveAttribute('aria-current', 'date');
    expect(chips[0]).toHaveAccessibleName('Tuesday, March 3, 4 events');
  });

  it('jumps to the tapped day', async () => {
    const { onSelectDay } = setup();
    await userEvent.click(screen.getByRole('button', { name: /Wednesday, March 4/ }));
    expect(onSelectDay).toHaveBeenCalledWith('2099-03-04');
  });

  it('offers Morning / Afternoon / Evening and disables parts with nothing in them', async () => {
    const { onSelectPart } = setup();
    expect(screen.getByRole('button', { name: 'Afternoon' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Evening' }));
    expect(onSelectPart).toHaveBeenCalledWith('evening');
  });

  it('folds days that are over behind "Earlier" once the event is underway', async () => {
    setup({ todayISO: '2099-03-05', activeDateISO: '2099-03-05' });
    expect(screen.queryByRole('button', { name: /Tuesday, March 3/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Thursday, March 5/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /earlier days/ }));
    expect(screen.getByRole('button', { name: /Tuesday, March 3/ })).toBeInTheDocument();
  });

  it('shows every day when the event has not started', () => {
    setup({ todayISO: '2099-01-01' });
    expect(screen.queryByRole('button', { name: /earlier/i })).toBeNull();
    expect(screen.getAllByRole('button', { name: /events?$/ })).toHaveLength(3);
  });
});
