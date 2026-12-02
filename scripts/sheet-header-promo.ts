/**
 * Put a plan.wtf promo banner in row 1 of every conference tab.
 *
 *   npx tsx --env-file=.env.local scripts/sheet-header-promo.ts [--apply] [--tab <gid>]
 *
 * Dry-run by default (prints a diff, writes nothing). Row 1 only: becomes a
 * HYPERLINK to https://plan.wtf/<slug>, bold, accent fill, merged A:L.
 * Safety:
 *  - Row 1 is only replaced if empty, an old SHEEETS/PLAN.WTF notice, or our
 *    own banner. Anything else is left alone and reported.
 *  - Rows 3-13 (paid "Header Highlight" slots) are never touched.
 *  - Nothing is inserted/deleted; col B is never set to "Start Time".
 *  - Tabs whose header row is row 1 (or that have a merge crossing row 1
 *    into row 2+) are skipped.
 *  - Every write is re-read and verified.
 */
import { readRange } from '../src/lib/google-sheets';
import {
  parseArgs, getSheetMetas, getConferenceTargets, findHeaderRow, batchUpdate, sheetsFetch,
} from './_sheet-header-common';

const BANNER_TEXT = '📍 Open this list on PLAN.WTF: map, filters, your itinerary, friends going →';
const LAST_COL_INDEX = 12; // exclusive: A..L
const ACCENT = { red: 0.388, green: 0.4, blue: 0.945 }; // indigo accent
const WHITE = { red: 1, green: 1, blue: 1 };

const bannerFormula = (slug: string) => `=HYPERLINK("https://plan.wtf/${slug}","${BANNER_TEXT}")`;

function isReplaceable(current: string): boolean {
  const t = current.trim();
  if (!t) return true;
  return /plan\.wtf|sheeets/i.test(t); // old "SHEEETS is now PLAN.WTF" notice or our banner
}

async function main() {
  const { apply, tab } = parseArgs(process.argv.slice(2));
  const metas = await getSheetMetas();
  const confs = await getConferenceTargets(tab);
  console.log(`Mode: ${apply ? 'APPLY' : 'DRY-RUN'}; ${confs.length} tab(s)\n`);
  let problems = 0;

  for (const c of confs) {
    const meta = metas.get(c.gid);
    const label = `[${c.slug}] gid=${c.gid}`;
    if (!meta) { console.log(`${label}: tab not found in sheet, skipped`); problems++; continue; }

    const headerRow = await findHeaderRow(meta.title);
    if (headerRow === -1) { console.log(`${label} "${meta.title}": header row not found, skipped`); problems++; continue; }
    if (headerRow === 0) { console.log(`${label} "${meta.title}": header IS row 1 (no promo area), skipped`); continue; }

    const crossing = meta.merges.find((m) => m.startRowIndex === 0 && m.endRowIndex > 1);
    if (crossing) { console.log(`${label}: merge spans rows 1-${crossing.endRowIndex}, skipped`); problems++; continue; }

    const row1 = (await readRange(meta.title, 'A1:L1'))[0] ?? [];
    const a1 = row1[0] ?? '';
    const rest = row1.slice(1).filter((v) => v && v.trim());
    const allText = [a1, ...rest].join(' ').trim();
    if (!isReplaceable(allText)) {
      console.log(`${label} "${meta.title}": row 1 holds other content ("${allText.slice(0, 60)}"), left alone`);
      problems++;
      continue;
    }
    if (a1.trim().toLowerCase() === 'start time' || (row1[1] ?? '').trim().toLowerCase() === 'start time') {
      console.log(`${label}: row 1 looks like a header row, skipped`); problems++; continue;
    }

    const same = a1 === BANNER_TEXT && rest.length === 0;
    console.log(`${label} "${meta.title}" (header row ${headerRow + 1})`);
    console.log(`  row 1 now : ${JSON.stringify(allText)}`);
    console.log(`  row 1 new : ${BANNER_TEXT}  -> https://plan.wtf/${c.slug}${same ? '  (already current; re-asserting format)' : ''}`);

    if (!apply) continue;

    const row1Merges = meta.merges.filter((m) => m.startRowIndex === 0 && m.endRowIndex === 1);
    const rng = { sheetId: c.gid, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: LAST_COL_INDEX };
    await batchUpdate([
      ...row1Merges.map((m) => ({ unmergeCells: { range: { sheetId: c.gid, ...m } } })),
      {
        updateCells: {
          range: rng,
          rows: [{
            values: Array.from({ length: LAST_COL_INDEX }, (_, i) => (i === 0
              ? { userEnteredValue: { formulaValue: bannerFormula(c.slug) } }
              : { userEnteredValue: { stringValue: '' } })),
          }],
          fields: 'userEnteredValue',
        },
      },
      { mergeCells: { range: rng, mergeType: 'MERGE_ALL' } },
      {
        repeatCell: {
          range: rng,
          cell: {
            userEnteredFormat: {
              backgroundColor: ACCENT,
              horizontalAlignment: 'CENTER',
              verticalAlignment: 'MIDDLE',
              textFormat: { bold: true, fontSize: 12, foregroundColor: WHITE },
            },
          },
          fields: 'userEnteredFormat(backgroundColor,horizontalAlignment,verticalAlignment,textFormat)',
        },
      },
    ]);

    // Verify: displayed text, formula, merge, and that the header row didn't move.
    const after = (await readRange(meta.title, 'A1:L1'))[0] ?? [];
    const check = await sheetsFetch(
      `?ranges=${encodeURIComponent(`'${meta.title}'!A1`)}&fields=sheets(merges,data.rowData.values.userEnteredValue)`
    );
    const formula = check.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values?.[0]?.userEnteredValue?.formulaValue;
    const merged = (check.sheets?.[0]?.merges ?? []).some(
      (m: { startRowIndex: number; endRowIndex: number; startColumnIndex: number; endColumnIndex: number }) =>
        m.startRowIndex === 0 && m.endRowIndex === 1 && m.startColumnIndex === 0 && m.endColumnIndex === LAST_COL_INDEX
    );
    const headerAfter = await findHeaderRow(meta.title);
    const ok = after[0] === BANNER_TEXT && formula === bannerFormula(c.slug) && merged && headerAfter === headerRow;
    console.log(`  verify    : ${ok ? 'OK' : 'FAILED'}`);
    if (!ok) { problems++; process.exitCode = 1; }
  }

  console.log(`\nDone. ${problems} tab(s) skipped/failed.${apply ? '' : ' (dry-run: nothing written)'}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
