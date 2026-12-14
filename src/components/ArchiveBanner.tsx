import Link from 'next/link';
import { Archive } from 'lucide-react';

export interface ArchiveNotice {
  name: string;
  current: { name: string; slug: string } | null;
}

/** Non-blocking notice shown at the top of a past conference's page. */
export function ArchiveBanner({ notice }: { notice: ArchiveNotice }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 sm:px-4 py-2 min-h-11 bg-[var(--theme-bg-secondary)] border-b border-[var(--theme-border-secondary)] text-sm text-[var(--theme-text-secondary)]"
    >
      <Archive className="w-4 h-4 shrink-0 text-[var(--theme-accent)]" aria-hidden="true" />
      <span>{notice.name} has ended — showing the archive.</span>
      {notice.current && (
        <Link
          href={`/${notice.current.slug}`}
          className="font-medium text-[var(--theme-accent)] underline underline-offset-2"
        >
          See {notice.current.name} →
        </Link>
      )}
    </div>
  );
}
