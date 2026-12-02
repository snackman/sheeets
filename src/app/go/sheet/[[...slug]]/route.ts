import { NextResponse } from 'next/server';
import { getAllConferenceConfigs } from '@/lib/get-conferences';
import { resolveSheetUrl } from '@/lib/sheet-redirect';

export const dynamic = 'force-dynamic';

/**
 * sheeets.xyz[/slug] lands here (cPanel .htaccess -> 302) and bounces to the
 * Google Sheet tab. Always 302 (never 301) so the target can change.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params;
  let confs: Awaited<ReturnType<typeof getAllConferenceConfigs>> = [];
  try {
    confs = await getAllConferenceConfigs();
  } catch {
    // fall through to the fallback tab
  }
  const res = NextResponse.redirect(resolveSheetUrl(slug, confs), 302);
  res.headers.set('Cache-Control', 'no-store');
  return res;
}
