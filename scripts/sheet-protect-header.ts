/**
 * Lock the top section (row 1 .. header row) of every conference tab with a
 * protected range; the rest of each tab stays open edit.
 *
 *   npx tsx --env-file=.env.local scripts/sheet-protect-header.ts [--apply] [--tab <gid>]
 *
 * Dry-run by default. Editors: the service account (GOOGLE_SERVICE_ACCOUNT_EMAIL)
 * plus the sheet owner (owners can always edit protected ranges; set
 * SHEET_OWNER_EMAIL to also list them explicitly). Idempotent: an existing
 * protection described "plan.wtf header lock" is updated, never duplicated.
 */
import {
  parseArgs, getSheetMetas, getConferenceTargets, findHeaderRow, batchUpdate, serviceAccountEmail,
} from './_sheet-header-common';

const DESCRIPTION = 'plan.wtf header lock';

async function main() {
  const { apply, tab } = parseArgs(process.argv.slice(2));
  const sa = serviceAccountEmail();
  const owner = process.env.SHEET_OWNER_EMAIL?.trim();
  const editors = [...new Set([sa, ...(owner ? [owner] : [])])];
  const metas = await getSheetMetas();
  const confs = await getConferenceTargets(tab);
  console.log(`Mode: ${apply ? 'APPLY' : 'DRY-RUN'}; ${confs.length} tab(s); editors: ${editors.join(', ')}\n`);
  let problems = 0;

  for (const c of confs) {
    const meta = metas.get(c.gid);
    const label = `[${c.slug}] gid=${c.gid}`;
    if (!meta) { console.log(`${label}: tab not found, skipped`); problems++; continue; }
    const headerRow = await findHeaderRow(meta.title);
    if (headerRow === -1) { console.log(`${label} "${meta.title}": header row not found, skipped`); problems++; continue; }

    const endRowIndex = headerRow + 1; // exclusive; covers rows 1..headerRow+1 (1-indexed)
    const existing = meta.protectedRanges.filter((p) => p.description === DESCRIPTION);
    const current = existing[0];
    const protection = {
      range: { sheetId: c.gid, startRowIndex: 0, endRowIndex },
      description: DESCRIPTION,
      warningOnly: false,
      editors: { users: editors },
    };

    const sameRange = !!current && current.range.startRowIndex === 0 && current.range.endRowIndex === endRowIndex
      && current.range.startColumnIndex === undefined && current.range.endColumnIndex === undefined;
    const sameEditors = !!current
      && JSON.stringify([...(current.editors?.users ?? [])].sort()) === JSON.stringify([...editors].sort());

    const action = !current ? 'ADD' : sameRange && sameEditors && !current.warningOnly ? 'NOOP (already correct)' : 'UPDATE';
    console.log(`${label} "${meta.title}": ${action} protected rows 1-${endRowIndex}` +
      (existing.length > 1 ? `  (warning: ${existing.length} duplicates exist; only first is managed)` : ''));
    if (current) console.log(`  existing editors: ${(current.editors?.users ?? []).join(', ') || '(none listed)'}`);
    if (!apply || action.startsWith('NOOP')) continue;

    if (!current) {
      await batchUpdate([{ addProtectedRange: { protectedRange: protection } }]);
    } else {
      await batchUpdate([{
        updateProtectedRange: {
          protectedRange: { protectedRangeId: current.protectedRangeId, ...protection },
          fields: 'range,description,warningOnly,editors',
        },
      }]);
    }

    const after = (await getSheetMetas()).get(c.gid)?.protectedRanges.filter((p) => p.description === DESCRIPTION) ?? [];
    const ok = after.length === 1 && after[0].range.endRowIndex === endRowIndex
      && editors.every((e) => after[0].editors?.users?.includes(e));
    console.log(`  verify    : ${ok ? 'OK' : 'FAILED'}`);
    if (!ok) { problems++; process.exitCode = 1; }
  }
  console.log(`\nDone. ${problems} tab(s) skipped/failed.${apply ? '' : ' (dry-run: nothing written)'}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
