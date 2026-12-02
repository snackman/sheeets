import { SHEET_ID, FALLBACK_TABS, getActiveConferences, isConferencePast } from './conferences';
import type { ConferenceConfig } from './types';

/** Legacy "admin" sheet that sheeets.xyz/admin has always pointed at. */
export const LEGACY_ADMIN_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/109ewR7PuCzb_Z8iMGakqrBavJtY6Yc01A74jbnSy2TY';

export function sheetTabUrl(gid: number): string {
  return `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#gid=${gid}`;
}

/**
 * Resolve /go/sheet[/slug] to a Google Sheet URL.
 * - no/unknown/hidden slug -> active conference, else next upcoming, else first fallback tab
 * - non-hidden conference slug -> that conference's tab
 * - "admin" -> legacy admin sheet
 */
export function resolveSheetUrl(slugParts: string[] | undefined, allConfs: ConferenceConfig[]): string {
  const slug = slugParts?.[0]?.toLowerCase();
  if (slug === 'admin') return LEGACY_ADMIN_SHEET_URL;

  if (slug) {
    const match = allConfs.find((c) => !c.hidden && c.slug.toLowerCase() === slug);
    if (match) return sheetTabUrl(match.gid);
  }

  const active = getActiveConferences(allConfs)[0];
  if (active) return sheetTabUrl(active.gid);

  const upcoming = allConfs
    .filter((c) => !c.hidden && !isConferencePast(c))
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  if (upcoming) return sheetTabUrl(upcoming.gid);

  return sheetTabUrl(FALLBACK_TABS[0].gid);
}
