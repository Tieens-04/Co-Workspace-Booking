import { useCallback, useEffect, useRef } from 'react';
import Lenis from 'lenis';

/** Elements whose own scrolling must stay native (dialogs, sheets, nested scroll areas). */
const NATIVE_SCROLL = [
  '[data-lenis-prevent]',
  '[role="dialog"]',
  '[role="menu"]',
  '[data-slot$="-overlay"]',
  '[data-slot="dialog-content"]',
  '[data-slot="sheet-content"]',
  '[data-slot="dropdown-menu-content"]',
].join(', ');

export interface SmoothScrollOptions {
  immediate?: boolean;
}

/**
 * Inertial wheel scrolling for long discovery pages (landing, explorer). Touch keeps native
 * momentum, reduced-motion users keep native scrolling, and the instance is destroyed on unmount
 * so product screens (booking, admin) are never affected.
 */
export function useSmoothScroll(onScroll?: () => void) {
  const lenisRef = useRef<Lenis | null>(null);
  const onScrollRef = useRef(onScroll);
  onScrollRef.current = onScroll;

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!window.matchMedia('(pointer: fine)').matches) return;

    const lenis = new Lenis({
      autoRaf: true,
      lerp: 0.09,
      smoothWheel: true,
      syncTouch: false,
      prevent: (node) => Boolean(node.closest?.(NATIVE_SCROLL)),
    });
    lenisRef.current = lenis;
    lenis.on('scroll', () => {
      onScrollRef.current?.();
    });
    return () => {
      lenisRef.current = null;
      lenis.destroy();
    };
  }, []);

  const scrollTo = useCallback((target: number | HTMLElement, options?: SmoothScrollOptions) => {
    const prefersReducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const immediate = Boolean(options?.immediate) || prefersReducedMotion;
    const lenis = lenisRef.current;
    if (lenis) {
      lenis.scrollTo(target, { immediate });
      return;
    }
    const behavior = immediate ? 'auto' : 'smooth';
    if (typeof target === 'number') {
      window.scrollTo({ top: target, behavior });
      return;
    }
    target.scrollIntoView({ behavior, block: 'start' });
  }, []);

  return { scrollTo };
}
