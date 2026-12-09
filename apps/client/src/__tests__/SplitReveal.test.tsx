import { useEffect, useRef } from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SplitReveal } from '../components/editorial/SplitReveal';

interface MockSplitInstance {
  chars: HTMLElement[];
  words: HTMLElement[];
  lines: HTMLElement[];
  observerAttached: boolean;
  kill: ReturnType<typeof vi.fn>;
  revert: ReturnType<typeof vi.fn>;
}

interface MockTweenVars {
  onStart?: () => void;
  onComplete?: () => void;
  scrollTrigger?: {
    trigger: HTMLElement;
    start: string;
    once: boolean;
    onEnter?: () => void;
  };
}

interface MockSplitConfig {
  autoSplit?: boolean;
  onSplit?: (self: MockSplitInstance) => unknown;
}

const mockState = vi.hoisted(() => ({
  splitConfig: null as MockSplitConfig | null,
  splitInstance: null as MockSplitInstance | null,
  tweenVars: [] as MockTweenVars[],
  syncScrollEnter: false,
  splitCreate: vi.fn(),
  gsapFrom: vi.fn(),
  mmRevert: vi.fn(),
}));

function triggerAutoSplit() {
  const instance = mockState.splitInstance;
  const config = mockState.splitConfig;
  if (!instance || !config) return;
  config.onSplit?.(instance);
  // Mirror GSAP SplitText.js:294, which attaches obs.observe() after onSplit() returns.
  if (config.autoSplit) {
    instance.observerAttached = true;
  }
}

vi.mock('@/lib/gsap', () => {
  const MOTION_OK = '(prefers-reduced-motion: no-preference)';
  const REVEAL_EASE = 'expo.out';

  return {
    MOTION_OK,
    REVEAL_EASE,
    useGSAP: (cb: () => (() => void) | void) => {
      const cbRef = useRef(cb);
      cbRef.current = cb;
      useEffect(() => cbRef.current(), []);
    },
    SplitText: {
      create: (el: HTMLElement, config: MockSplitConfig) => {
        mockState.splitCreate(el, config);
        mockState.splitConfig = config;
        const instance: MockSplitInstance = {
          chars: [el],
          words: [el],
          lines: [el],
          observerAttached: false,
          kill: vi.fn(() => {
            instance.observerAttached = false;
          }),
          revert: vi.fn(() => {
            instance.observerAttached = false;
          }),
        };
        mockState.splitInstance = instance;
        config.onSplit?.(instance);
        // Mirror SplitText.js:289-295: ResizeObserver attaches after onSplit(this).
        if (config.autoSplit) {
          instance.observerAttached = true;
        }
        return instance;
      },
    },
    gsap: {
      from: (targets: unknown, vars: MockTweenVars) => {
        mockState.gsapFrom(targets, vars);
        mockState.tweenVars.push(vars);
        if (mockState.syncScrollEnter && vars.scrollTrigger?.onEnter) {
          vars.scrollTrigger.onEnter();
        }
        return { totalTime: vi.fn(), revert: vi.fn() };
      },
      matchMedia: () => {
        const cleanups: Array<() => void> = [];
        return {
          add: (query: string, cb: () => (() => void) | void) => {
            if (window.matchMedia(query).matches) {
              const cleanup = cb();
              if (typeof cleanup === 'function') cleanups.push(cleanup);
            }
          },
          revert: () => {
            cleanups.forEach((fn) => fn());
            mockState.mmRevert();
          },
        };
      },
    },
  };
});

function mockMatchMedia(matches: boolean) {
  return vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
}

describe('SplitReveal', () => {
  let matchMediaSpy: ReturnType<typeof vi.spyOn> | null = null;

  beforeEach(() => {
    mockState.splitConfig = null;
    mockState.splitInstance = null;
    mockState.tweenVars = [];
    mockState.syncScrollEnter = false;
    mockState.splitCreate.mockClear();
    mockState.gsapFrom.mockClear();
    mockState.mmRevert.mockClear();
  });

  afterEach(() => {
    matchMediaSpy?.mockRestore();
    matchMediaSpy = null;
  });

  it('leaves content untouched when reduced motion is preferred', () => {
    matchMediaSpy = mockMatchMedia(false);
    render(
      <SplitReveal as="h1" by="chars" trigger="mount">
        Không gian làm việc
      </SplitReveal>,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Không gian làm việc' })).toBeVisible();
    expect(mockState.splitCreate).not.toHaveBeenCalled();
    expect(mockState.gsapFrom).not.toHaveBeenCalled();
  });

  it('allows autoSplit before reveal starts, then kills autoSplit and blocks replay after start', () => {
    matchMediaSpy = mockMatchMedia(true);
    const { unmount } = render(
      <SplitReveal as="h2" by="words" trigger="scroll">
        Phòng họp linh hoạt
      </SplitReveal>,
    );

    expect(mockState.splitCreate).toHaveBeenCalledTimes(1);
    expect(mockState.splitConfig?.autoSplit).toBe(true);
    expect(mockState.gsapFrom).toHaveBeenCalledTimes(1);

    const instance = mockState.splitInstance!;
    expect(instance.observerAttached).toBe(true);

    // Resize before the scroll reveal has started still re-splits and prepares a fresh tween.
    triggerAutoSplit();
    expect(mockState.gsapFrom).toHaveBeenCalledTimes(2);
    expect(instance.kill).not.toHaveBeenCalled();
    expect(instance.observerAttached).toBe(true);

    // Once ScrollTrigger enters, autoSplit is killed and later onSplit calls revert without replay.
    mockState.tweenVars[1].scrollTrigger?.onEnter?.();
    expect(instance.kill).toHaveBeenCalledTimes(1);
    expect(instance.observerAttached).toBe(false);

    mockState.splitConfig?.onSplit?.(instance);
    expect(mockState.gsapFrom).toHaveBeenCalledTimes(2);
    expect(instance.revert).toHaveBeenCalledTimes(1);

    // Completing the reveal reverts the split DOM cleanly.
    mockState.tweenVars[1].onComplete?.();
    expect(instance.revert).toHaveBeenCalledTimes(2);
    expect(instance.observerAttached).toBe(false);

    unmount();
    expect(mockState.mmRevert).toHaveBeenCalledTimes(1);
  });

  it('locks mount reveals on start and reverts on completion', () => {
    matchMediaSpy = mockMatchMedia(true);
    render(
      <SplitReveal as="h1" by="chars" trigger="mount">
        Không gian cho ý tưởng lớn
      </SplitReveal>,
    );

    const instance = mockState.splitInstance!;
    expect(mockState.gsapFrom).toHaveBeenCalledTimes(1);
    expect(instance.observerAttached).toBe(true);

    mockState.tweenVars[0].onStart?.();
    expect(instance.kill).toHaveBeenCalledTimes(1);
    expect(instance.observerAttached).toBe(false);

    // Font load / resize firing after animation started must not re-trigger the reveal.
    mockState.splitConfig?.onSplit?.(instance);
    expect(mockState.gsapFrom).toHaveBeenCalledTimes(1);
    expect(instance.revert).toHaveBeenCalledTimes(1);

    mockState.tweenVars[0].onComplete?.();
    expect(instance.revert).toHaveBeenCalledTimes(2);
  });

  it('disconnects ResizeObserver even when ScrollTrigger.onEnter fires synchronously on mount', async () => {
    matchMediaSpy = mockMatchMedia(true);
    mockState.syncScrollEnter = true;

    render(
      <SplitReveal as="h2" by="words" trigger="scroll">
        Phòng họp trong viewport
      </SplitReveal>,
    );

    const instance = mockState.splitInstance!;
    expect(mockState.gsapFrom).toHaveBeenCalledTimes(1);
    expect(instance.kill).toHaveBeenCalled();
    expect(instance.observerAttached).toBe(false);

    // Even if a stray onSplit occurs later, it reverts without replaying gsap.from.
    mockState.splitConfig?.onSplit?.(instance);
    await Promise.resolve();
    expect(mockState.gsapFrom).toHaveBeenCalledTimes(1);
    expect(instance.revert).toHaveBeenCalledTimes(1);
    expect(instance.observerAttached).toBe(false);
  });

  it('disconnects ResizeObserver when synchronous ScrollTrigger.onEnter fires during pre-start resize', async () => {
    matchMediaSpy = mockMatchMedia(true);

    render(
      <SplitReveal as="h2" by="words" trigger="scroll">
        Phòng họp chờ cuộn
      </SplitReveal>,
    );

    const instance = mockState.splitInstance!;
    expect(instance.observerAttached).toBe(true);

    // Simulate resize moving the element into view so _split() triggers ScrollTrigger.onEnter synchronously.
    mockState.syncScrollEnter = true;
    triggerAutoSplit();
    await Promise.resolve();

    expect(mockState.gsapFrom).toHaveBeenCalledTimes(2);
    expect(instance.kill).toHaveBeenCalled();
    expect(instance.observerAttached).toBe(false);
  });
});
