import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSmoothScroll } from '../components/editorial/useSmoothScroll';

interface MockLenisInstance {
  on: ReturnType<typeof vi.fn>;
  scrollTo: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
}

const mockLenisState = vi.hoisted(() => ({
  instances: [] as MockLenisInstance[],
}));

vi.mock('lenis', () => ({
  default: class MockLenis {
    on = vi.fn();
    scrollTo = vi.fn();
    destroy = vi.fn();

    constructor() {
      mockLenisState.instances.push(this);
    }
  },
}));

function mockMedia({
  reducedMotion = false,
  finePointer = true,
}: {
  reducedMotion?: boolean;
  finePointer?: boolean;
}) {
  return vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
    matches: query.includes('prefers-reduced-motion: reduce')
      ? reducedMotion
      : query.includes('pointer: fine')
        ? finePointer
        : false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
}

describe('useSmoothScroll', () => {
  let matchMediaSpy: ReturnType<typeof vi.spyOn> | null = null;
  let scrollToSpy: ReturnType<typeof vi.spyOn> | null = null;

  beforeEach(() => {
    mockLenisState.instances = [];
    scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  });

  afterEach(() => {
    matchMediaSpy?.mockRestore();
    matchMediaSpy = null;
    scrollToSpy?.mockRestore();
    scrollToSpy = null;
  });

  it('delegates scrollTo to Lenis, reads latest onScroll without recreating Lenis, and destroys on unmount', () => {
    matchMediaSpy = mockMedia({ reducedMotion: false, finePointer: true });
    const firstOnScroll = vi.fn();
    const secondOnScroll = vi.fn();

    const { result, rerender, unmount } = renderHook(
      ({ onScroll }: { onScroll?: () => void }) => useSmoothScroll(onScroll),
      { initialProps: { onScroll: firstOnScroll } },
    );

    expect(mockLenisState.instances).toHaveLength(1);
    const lenis = mockLenisState.instances[0];
    expect(lenis.on).toHaveBeenCalledWith('scroll', expect.any(Function));

    const registeredHandler = lenis.on.mock.calls[0][1] as () => void;
    registeredHandler();
    expect(firstOnScroll).toHaveBeenCalledTimes(1);

    rerender({ onScroll: secondOnScroll });
    expect(mockLenisState.instances).toHaveLength(1);
    expect(lenis.destroy).not.toHaveBeenCalled();

    registeredHandler();
    expect(firstOnScroll).toHaveBeenCalledTimes(1);
    expect(secondOnScroll).toHaveBeenCalledTimes(1);

    const targetEl = document.createElement('section');
    result.current.scrollTo(targetEl, { immediate: false });
    expect(lenis.scrollTo).toHaveBeenLastCalledWith(targetEl, { immediate: false });

    result.current.scrollTo(targetEl, { immediate: true });
    expect(lenis.scrollTo).toHaveBeenLastCalledWith(targetEl, { immediate: true });

    unmount();
    expect(lenis.destroy).toHaveBeenCalledTimes(1);
  });

  it('forces auto scroll behavior when prefers-reduced-motion is reduce', () => {
    matchMediaSpy = mockMedia({ reducedMotion: true, finePointer: true });
    const { result } = renderHook(() => useSmoothScroll());
    expect(mockLenisState.instances).toHaveLength(0);

    const targetEl = document.createElement('div');
    const scrollIntoViewSpy = vi.fn();
    targetEl.scrollIntoView = scrollIntoViewSpy;

    result.current.scrollTo(targetEl);
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });

    result.current.scrollTo(0);
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });

  it('falls back to native smooth or auto scroll on touch devices without Lenis', () => {
    matchMediaSpy = mockMedia({ reducedMotion: false, finePointer: false });
    const { result } = renderHook(() => useSmoothScroll());
    expect(mockLenisState.instances).toHaveLength(0);

    const targetEl = document.createElement('div');
    const scrollIntoViewSpy = vi.fn();
    targetEl.scrollIntoView = scrollIntoViewSpy;

    result.current.scrollTo(targetEl);
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    result.current.scrollTo(targetEl, { immediate: true });
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });

    result.current.scrollTo(0, { immediate: true });
    expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'auto' });
  });
});
