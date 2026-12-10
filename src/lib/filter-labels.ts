/** Label for the filter panel's footer button, e.g. "Show 312 events". */
export function showEventsLabel(count: number): string {
  return `Show ${count.toLocaleString('en-US')} ${count === 1 ? 'event' : 'events'}`;
}
