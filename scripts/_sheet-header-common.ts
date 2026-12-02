/**
 * Shared helpers for scripts/sheet-header-promo.ts and
 * scripts/sheet-protect-header.ts (both dry-run by default).
 *
 * Run with env loaded, e.g.:
 *   npx tsx --env-file=.env.local scripts/sheet-header-promo.ts [--apply] [--tab <gid>]
 */
import { SHEET_ID } from '../src/lib/conferences';
import { getAccessToken, readRange } from '../src/lib/google-sheets';
import { getAllConferenceConfigs } from '../src/lib/get-conferences';
import type { ConferenceConfig } from '../src/lib/types';

export interface CliArgs { apply: boolean; tab: number | null }

export function parseArgs(argv: string[]): CliArgs {
  const apply = argv.includes('--apply');
  const i = argv.indexOf('--tab');
  let tab: number | null = null;
  if (i !== -1) {
    tab = Number(argv[i + 1]);
    if (!Number.isFinite(tab)) throw new Error(`--tab needs a numeric gid, got "${argv[i + 1]}"`);
  }
  return { apply, tab };
}

export interface SheetMeta {
  sheetId: number;
  title: string;
  merges: { startRowIndex: number; endRowIndex: number; startColumnIndex: number; endColumnIndex: number }[];
  protectedRanges: {
    protectedRangeId: number;
    description?: string;
    warningOnly?: boolean;
    range: Record<string, number>;
    editors?: { users?: string[]; groups?: string[]; domainUsersCanEdit?: boolean };
  }[];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function sheetsFetch(path: string, init?: RequestInit): Promise<any> {
  const token = await getAccessToken();
  const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`Sheets API ${res.status}: ${await res.text()}`);
  return res.json();
}

export async function getSheetMetas(): Promise<Map<number, SheetMeta>> {
  const data = await sheetsFetch('?fields=sheets(properties(sheetId,title),merges,protectedRanges)');
  const out = new Map<number, SheetMeta>();
  for (const s of data.sheets ?? []) {
    out.set(s.properties.sheetId, {
      sheetId: s.properties.sheetId,
      title: s.properties.title,
      merges: s.merges ?? [],
      protectedRanges: s.protectedRanges ?? [],
    });
  }
  return out;
}

export async function batchUpdate(requests: unknown[]): Promise<void> {
  if (requests.length === 0) return;
  await sheetsFetch(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) });
}

/** Conferences with a tab, hidden ones included (every conference tab gets the treatment). */
export async function getConferenceTargets(tab: number | null): Promise<ConferenceConfig[]> {
  const all = await getAllConferenceConfigs();
  if (all.length === 0) throw new Error('No conferences read from admin_config (check Supabase env).');
  const seen = new Set<number>();
  return all.filter((c) => {
    if (seen.has(c.gid)) return false;
    seen.add(c.gid);
    return tab == null || c.gid === tab;
  });
}

/**
 * 0-indexed header row of a tab: first row where col B = "Start Time" or
 * col E = "Event Name" (mirrors findHeaderIndex in src/lib/fetch-events.ts,
 * over raw Sheets API values rather than gviz rows). -1 if none.
 */
export async function findHeaderRow(title: string): Promise<number> {
  const rows = await readRange(title, 'A1:L60');
  for (let i = 0; i < rows.length; i++) {
    const b = (rows[i]?.[1] ?? '').toLowerCase().trim();
    const e = (rows[i]?.[4] ?? '').toLowerCase().trim();
    if (b === 'start time' || e === 'event name') return i;
  }
  return -1;
}

export function serviceAccountEmail(): string {
  const e = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL?.trim();
  if (!e) throw new Error('Missing GOOGLE_SERVICE_ACCOUNT_EMAIL');
  return e;
}
