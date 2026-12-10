import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OnboardingBanner } from '../OnboardingBanner';

describe('OnboardingBanner', () => {
  it('opens the tour on click', async () => {
    const onOpen = vi.fn();
    const onDismiss = vi.fn();
    render(<OnboardingBanner onOpen={onOpen} onDismiss={onDismiss} />);
    await userEvent.click(screen.getByText(/Take the 30-second tour/));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('dismisses without opening', async () => {
    const onOpen = vi.fn();
    const onDismiss = vi.fn();
    render(<OnboardingBanner onOpen={onOpen} onDismiss={onDismiss} />);
    await userEvent.click(screen.getByRole('button', { name: /dismiss/i }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });
});
