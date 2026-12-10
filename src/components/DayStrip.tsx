'use client';

import { memo, useMemo, useState } from 'react';
import { DAY_PARTS, splitPastDays, type DayPart, type StripDay } from '@/lib/day-strip';

interface DayStripProps {
  /** Days that have events under the active filters, ascending. */
  days: StripDay[];
  /** 'YYYY-MM-DD' for today in the conference time zone (null until known). */
  todayISO: string | null;
  /** The day currently at the top of the list. */
  activeDateISO: string | null;
  /** Which parts of the active day have an event to jump to. */
  availableParts: Record<DayPart, boolean>;
  onSelectDay: (dateISO: string) => void;
  onSelectPart: (part: DayPart) => void;
  /** Lets the host measure the strip (the list offsets its rows by it). */
  containerRef?: React.Ref<HTMLDivElement>;
  className?: string;
}

const CHIP_BASE =
  'shrink-0 inline-flex items-center justify-center gap-1.5 rounded-full border text-sm font-medium whitespace-nowrap transition-colors cursor-pointer';

/**
 * Sticky jump bar for multi-day events: one chip per day with its event count
 * (counts follow the active filters), plus Morning / Afternoon / Evening
 * shortcuts within the day in view. Days already over are folded behind an
 * "Earlier" chip once the event is underway.
 */
export const DayStrip = memo(function DayStrip({
  days,
  todayISO,
  activeDateISO,
  availableParts,
  onSelectDay,
  onSelectPart,
  containerRef,
  className = '',
}: DayStripProps) {
  const [showEarlier, setShowEarlier] = useState(false);
  const { past, current } = useMemo(() => splitPastDays(days, todayISO), [days, todayISO]);
  // An active day inside the folded group keeps the group open.
  const activeIsPast = past.some((d) => d.dateISO === activeDateISO);
  const earlierOpen = showEarlier || activeIsPast;
  const shown = earlierOpen ? [...past, ...current] : current;

  if (days.length === 0) return null;

  return (
    <div
      ref={containerRef}
      role="navigation"
      aria-label="Jump to a day"
      className={`[background:linear-gradient(var(--theme-bg-list),var(--theme-bg-list)),var(--theme-bg-primary)] border-b border-[var(--theme-border-secondary)] sm:flex sm:items-center sm:justify-between sm:gap-3 ${className}`}
    >
      {/* Chips are 44px tall: the row scrolls, so an invisible hit area would be clipped. */}
      <div
        className="flex items-center gap-1.5 overflow-x-auto px-2 sm:px-4 min-w-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {past.length > 0 && !earlierOpen && (
          <button
            type="button"
            onClick={() => setShowEarlier(true)}
            className={`${CHIP_BASE} h-11 px-3 border-transparent text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]`}
            aria-label={`Show ${past.length} earlier ${past.length === 1 ? 'day' : 'days'}`}
          >
            Earlier
            <span className="text-xs tabular-nums text-[var(--theme-text-muted)]">{past.length}d</span>
          </button>
        )}
        {shown.map((day) => {
          const active = day.dateISO === activeDateISO;
          const isToday = day.dateISO === todayISO;
          return (
            <button
              key={day.dateISO}
              type="button"
              onClick={() => onSelectDay(day.dateISO)}
              aria-current={active ? 'date' : undefined}
              aria-label={`${day.longLabel}, ${day.count} ${day.count === 1 ? 'event' : 'events'}`}
              className={`${CHIP_BASE} h-11 px-3 ${
                active
                  ? 'bg-[var(--theme-accent-muted)] border-[var(--theme-accent)] text-[var(--theme-text-primary)]'
                  : 'border-[var(--theme-border-primary)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)] hover:bg-[var(--theme-bg-tertiary)]'
              }`}
            >
              <span>
                {day.weekday} {day.dayNum}
              </span>
              <span className="text-xs tabular-nums text-[var(--theme-text-muted)]">{day.count}</span>
              {isToday && <span className="sr-only"> (today)</span>}
              {isToday && <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-[var(--theme-accent)]" />}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1 px-2 sm:px-4 pb-1.5 sm:pb-0 sm:shrink-0" role="group" aria-label="Jump within the day">
        <span className="text-xs text-[var(--theme-text-muted)] mr-1" aria-hidden="true">Jump to</span>
        {DAY_PARTS.map((part) => (
          <button
            key={part.id}
            type="button"
            disabled={!availableParts[part.id]}
            onClick={() => onSelectPart(part.id)}
            className="hit-44 px-2.5 py-0.5 rounded-md text-xs font-medium text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)] hover:bg-[var(--theme-bg-tertiary)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
          >
            {part.label}
          </button>
        ))}
      </div>
    </div>
  );
});
