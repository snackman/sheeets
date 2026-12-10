'use client';

import { Sparkles, X } from 'lucide-react';

interface OnboardingBannerProps {
  onOpen: () => void;
  onDismiss: () => void;
}

/** Small inline prompt for first-time visitors; replaces auto-opening the wizard. */
export function OnboardingBanner({ onOpen, onDismiss }: OnboardingBannerProps) {
  return (
    <div className="flex items-center gap-2 px-3 sm:px-4 bg-[var(--theme-bg-secondary)] border-b border-[var(--theme-border-secondary)] text-sm text-[var(--theme-text-secondary)]">
      <button
        type="button"
        onClick={onOpen}
        className="flex-1 min-w-0 flex items-center gap-2 min-h-11 text-left cursor-pointer hover:text-[var(--theme-text-primary)] transition-colors"
      >
        <Sparkles className="w-4 h-4 shrink-0 text-[var(--theme-accent)]" aria-hidden="true" />
        <span className="truncate">
          New here? <span className="font-medium text-[var(--theme-accent)] underline underline-offset-2">Take the 30-second tour</span>
        </span>
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss tour prompt"
        className="shrink-0 w-11 h-11 flex items-center justify-center rounded-lg text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)] cursor-pointer transition-colors"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
