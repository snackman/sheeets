import { describe, it, expect } from 'vitest';
import { showEventsLabel } from '@/lib/filter-labels';

describe('showEventsLabel', () => {
  it('formats the live count', () => {
    expect(showEventsLabel(312)).toBe('Show 312 events');
    expect(showEventsLabel(1)).toBe('Show 1 event');
    expect(showEventsLabel(0)).toBe('Show 0 events');
    expect(showEventsLabel(1234)).toBe('Show 1,234 events');
  });
});
