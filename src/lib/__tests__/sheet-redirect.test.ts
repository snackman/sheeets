import { describe, it, expect } from 'vitest';
import { resolveSheetUrl, LEGACY_ADMIN_SHEET_URL, sheetTabUrl } from '../sheet-redirect';
import { FALLBACK_TABS } from '../conferences';
import type { ConferenceConfig } from '../types';

const conf = (o: Partial<ConferenceConfig>): ConferenceConfig => ({
  gid: 1, name: 'X', slug: 'x', timezone: 'UTC', startDate: '2099-01-01', endDate: '2099-01-05',
  center: { lat: 0, lng: 0 }, ...o,
});
const past = conf({ gid: 10, slug: 'past', startDate: '2020-01-01', endDate: '2020-01-02' });
const soon = conf({ gid: 20, slug: 'soon', startDate: '2098-01-01', endDate: '2098-01-05' });
const later = conf({ gid: 30, slug: 'later', startDate: '2099-06-01', endDate: '2099-06-05' });
const hidden = conf({ gid: 40, slug: 'secret', hidden: true });
const all = [past, later, hidden, soon];

describe('resolveSheetUrl', () => {
  it('root -> soonest active conference', () => {
    expect(resolveSheetUrl(undefined, all)).toBe(sheetTabUrl(20));
  });
  it('root -> upcoming when none active-sorted ahead; skips hidden', () => {
    expect(resolveSheetUrl([], [hidden, later])).toBe(sheetTabUrl(30));
  });
  it('root -> fallback tab when nothing usable', () => {
    expect(resolveSheetUrl(undefined, [past, hidden])).toBe(sheetTabUrl(FALLBACK_TABS[0].gid));
    expect(resolveSheetUrl(undefined, [])).toBe(sheetTabUrl(FALLBACK_TABS[0].gid));
  });
  it('known slug -> its tab (even past)', () => {
    expect(resolveSheetUrl(['later'], all)).toBe(sheetTabUrl(30));
    expect(resolveSheetUrl(['PAST'], all)).toBe(sheetTabUrl(10));
  });
  it('hidden slug -> root', () => {
    expect(resolveSheetUrl(['secret'], all)).toBe(sheetTabUrl(20));
  });
  it('unknown slug -> root', () => {
    expect(resolveSheetUrl(['nope'], all)).toBe(sheetTabUrl(20));
  });
  it('admin -> legacy sheet', () => {
    expect(resolveSheetUrl(['admin'], all)).toBe(LEGACY_ADMIN_SHEET_URL);
  });
});
