import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { isConferencePast, findConference, pickCurrentConference } from '../conferences';
import type { ConferenceConfig } from '../types';

const base = { timezone: 'UTC', center: { lat: 0, lng: 0 } };
const conf = (slug: string, startDate: string, endDate: string, hidden = false): ConferenceConfig => ({
  ...base, gid: slug.length, name: slug.toUpperCase(), slug, startDate, endDate, hidden,
});

const basel = conf('artbaselmiami', '2026-12-02', '2026-12-06');
const hk = conf('consensushk2027', '2026-12-10', '2027-02-12');
const later = conf('later', '2027-05-01', '2027-05-03');
const denver = conf('ethdenver2027', '2027-02-20', '2027-02-28', true);

beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-14T12:00:00Z')); });
afterAll(() => vi.useRealTimers());

describe('archive resolution', () => {
  it('classifies past / active / hidden-future', () => {
    expect(isConferencePast(basel)).toBe(true);
    expect(isConferencePast(hk)).toBe(false);
    expect(isConferencePast(denver)).toBe(false); // hidden future: not archive
  });
  it('finds by slug or name, case-insensitively', () => {
    expect(findConference([basel, hk], 'ARTBASELMIAMI')).toBe(basel);
    expect(findConference([basel, hk], 'consensushk2027')).toBe(hk);
    expect(findConference([basel], 'nope')).toBeUndefined();
  });
});

describe('pickCurrentConference', () => {
  it('prefers the first active conference', () => {
    expect(pickCurrentConference([basel, later, hk, denver])).toBe(hk);
  });
  it('falls back to first upcoming non-hidden, never hidden', () => {
    expect(pickCurrentConference([basel, denver, later])).toBe(later);
  });
  it('returns undefined when nothing is current', () => {
    expect(pickCurrentConference([basel, denver])).toBeUndefined();
    expect(pickCurrentConference([])).toBeUndefined();
  });
});
