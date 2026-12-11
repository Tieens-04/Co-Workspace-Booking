import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { LivePulseDot, ScrollReveal, TerminalCursor } from '../components/motion/ScrollReveal';
import { TerminalReceiptCard } from '../components/booking/TerminalReceiptCard';

type IntersectionCallback = (
  entries: IntersectionObserverEntry[],
  observer: IntersectionObserver,
) => void;

function setupIntersectionObserverMock() {
  const callbacks: IntersectionCallback[] = [];
  const observe = vi.fn();
  const unobserve = vi.fn();
  const disconnect = vi.fn();

  class MockIntersectionObserver implements IntersectionObserver {
    readonly root = null;
    readonly rootMargin = '0px';
    readonly thresholds = [0];

    constructor(cb: IntersectionCallback) {
      callbacks.push(cb);
    }

    observe = observe;
    unobserve = unobserve;
    disconnect = disconnect;
    takeRecords = () => [];
  }

  vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
  return { callbacks, observe, unobserve, disconnect };
}

function stubMatchMedia(reducedMotion: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
    matches: query.includes('prefers-reduced-motion: reduce') ? reducedMotion : false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
}

describe('Liquid Glass motion primitives & TerminalReceiptCard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('ScrollReveal renders immediately visible when below-fold geometry is absent (JSDOM fallback)', () => {
    stubMatchMedia(false);
    render(
      <ScrollReveal data-testid="reveal-box" variant="card">
        Nội dung
      </ScrollReveal>,
    );

    const box = screen.getByTestId('reveal-box');
    expect(box).not.toHaveClass('opacity-0');
    expect(box.style.animationName).toBe('cospace-card-reveal');
    expect(box.style.willChange).toBe('transform, opacity');

    fireEvent(box, new Event('animationend', { bubbles: true }));
    expect(box.style.animationName).toBe('');
    expect(box.style.willChange).toBe('');
  });

  it('ScrollReveal defers below-fold content, unobserves once intersecting, and disconnects on unmount', () => {
    stubMatchMedia(false);
    const { callbacks, observe, unobserve, disconnect } = setupIntersectionObserverMock();

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 1800,
      bottom: 2000,
      left: 0,
      right: 400,
      width: 400,
      height: 200,
      x: 0,
      y: 1800,
      toJSON: () => {},
    });

    const { unmount } = render(
      <ScrollReveal data-testid="below-fold" variant="hero">
        Bento card
      </ScrollReveal>,
    );

    const box = screen.getByTestId('below-fold');
    expect(box).toHaveClass('opacity-0');
    expect(observe).toHaveBeenCalledWith(box);
    expect(callbacks).toHaveLength(1);

    act(() => {
      callbacks[0](
        [{ isIntersecting: true, target: box } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      );
    });

    expect(box).not.toHaveClass('opacity-0');
    expect(box.style.animationName).toBe('cospace-hero-fade-up');
    expect(unobserve).toHaveBeenCalledWith(box);

    unmount();
    expect(disconnect).toHaveBeenCalled();
  });

  it('ScrollReveal skips keyframe animations when prefers-reduced-motion: reduce is active', () => {
    stubMatchMedia(true);
    const { observe } = setupIntersectionObserverMock();

    render(
      <ScrollReveal data-testid="reduced-box" variant="terminal">
        Tĩnh
      </ScrollReveal>,
    );

    const box = screen.getByTestId('reduced-box');
    expect(box).not.toHaveClass('opacity-0');
    expect(box.style.animationName).toBe('');
    expect(observe).not.toHaveBeenCalled();
  });

  it('LivePulseDot and TerminalCursor toggle data-in-view from real viewport rects and clean up on unmount', () => {
    stubMatchMedia(false);
    const { callbacks, observe, disconnect } = setupIntersectionObserverMock();

    const { container, unmount } = render(
      <div>
        <LivePulseDot />
        <TerminalCursor />
      </div>,
    );

    const dot = container.querySelector('.cospace-pulse-dot') as HTMLElement;
    const cursor = container.querySelector('.cospace-terminal-cursor') as HTMLElement;
    expect(dot).toHaveAttribute('data-in-view', 'true');
    expect(cursor).toHaveAttribute('data-in-view', 'true');
    expect(observe).toHaveBeenCalledTimes(2);
    expect(callbacks).toHaveLength(2);

    // Zero-rect synthetic observations must not pause ambient indicators.
    act(() => {
      callbacks[0](
        [
          {
            isIntersecting: false,
            boundingClientRect: { width: 0, height: 0 },
          } as unknown as IntersectionObserverEntry,
        ],
        {} as IntersectionObserver,
      );
    });
    expect(dot).toHaveAttribute('data-in-view', 'true');

    // Non-zero rect out of viewport pauses both indicators.
    act(() => {
      callbacks[0](
        [
          {
            isIntersecting: false,
            boundingClientRect: { width: 8, height: 8 },
          } as unknown as IntersectionObserverEntry,
        ],
        {} as IntersectionObserver,
      );
      callbacks[1](
        [
          {
            isIntersecting: false,
            boundingClientRect: { width: 6, height: 12 },
          } as unknown as IntersectionObserverEntry,
        ],
        {} as IntersectionObserver,
      );
    });

    expect(dot).toHaveAttribute('data-in-view', 'false');
    expect(cursor).toHaveAttribute('data-in-view', 'false');

    unmount();
    expect(disconnect).toHaveBeenCalledTimes(2);
  });

  it('TerminalReceiptCard renders bookingCode, badges, subtitle, and copy button', () => {
    render(
      <TerminalReceiptCard
        bookingCode="CS-20261209-1234"
        bookingStatus="CONFIRMED"
        paymentStatus="UNPAID"
        subtitle="Phòng Focus Alpha"
        codeTestId="receipt-code"
        codeInnerTestId="receipt-code-inner"
        statusTestId="receipt-status"
        paymentTestId="receipt-payment"
      />,
    );

    const codeBlock = screen.getByTestId('receipt-code');
    expect(codeBlock).toHaveAttribute('data-booking-code', 'CS-20261209-1234');
    expect(screen.getByTestId('receipt-code-inner')).toHaveTextContent('CS-20261209-1234');
    expect(screen.getByTestId('receipt-status')).toHaveAttribute('data-status', 'CONFIRMED');
    expect(screen.getByTestId('receipt-payment')).toHaveAttribute('data-status', 'UNPAID');
    expect(screen.getByText('Phòng Focus Alpha')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sao chép/i })).toBeInTheDocument();
  });
});
