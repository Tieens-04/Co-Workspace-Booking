import { useEffect, useState } from 'react';
import { Link, useLocation, useOutlet } from 'react-router-dom';
import { AnimatePresence, m } from 'motion/react';
import { DURATION, EASE_EDITORIAL } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { RouteSuspense } from '../components/RouteSuspense';
import { BrandMark } from '../components/BrandMark';
import { SkipLink } from '../components/SkipLink';
import { ScrollToTop } from '../components/ScrollToTop';
import { ThemeToggle } from '../components/ThemeToggle';
import { AuthTabs } from '../components/auth/AuthTabs';
import { roomApi } from '../services/room.api';

const BRAND_LINE = 'Không gian cho ý tưởng lớn.';

const FACTS = [
  { label: 'BƯỚC ĐẶT', value: '30 phút' },
  { label: 'MỖI LƯỢT', value: '1 – 8 giờ' },
  { label: 'TỰ HỦY', value: 'Trước 1 giờ' },
];

const AUTH_ROUTE_ORDER: Record<string, number> = {
  '/login': 0,
  '/register': 1,
};

const authTransitionVariants = {
  enter: (direction: number) => ({
    opacity: 0,
    x: direction === 0 ? 0 : direction > 0 ? 8 : -8,
  }),
  center: {
    opacity: 1,
    x: 0,
    transition: {
      duration: DURATION.base,
      ease: EASE_EDITORIAL,
    },
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction === 0 ? 0 : direction > 0 ? -8 : 8,
    transition: {
      duration: DURATION.fast,
      ease: EASE_EDITORIAL,
    },
  }),
};

interface AuthPhoto {
  src: string;
  roomName: string;
}

type PhotoState =
  | { status: 'loading' }
  | { status: 'photo'; photo: AuthPhoto }
  | { status: 'typographic' };

/** Reads one room cover (read-only) for the desktop panel; any failure falls back to type. */
function useAuthPhoto() {
  const [state, setState] = useState<PhotoState>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    roomApi
      .getRooms({ page: 1, limit: 1 }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        const room = res?.data?.items?.[0];
        if (room && typeof room.coverImage === 'string' && room.coverImage.trim() !== '') {
          setState({ status: 'photo', photo: { src: room.coverImage, roomName: room.name } });
        } else {
          setState({ status: 'typographic' });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: 'typographic' });
      });
    return () => controller.abort();
  }, []);

  return { state, fallBack: () => setState({ status: 'typographic' }) };
}

/**
 * Login/register shell (Figma Auth Atmospheric Showcase `9:36`):
 * Desktop: form column + matte stone showcase with one-shot settling horizon glow
 * (zero infinite blur loops) and floating Auth Liquid Glass Card.
 */
export function AuthLayout() {
  const { state, fallBack } = useAuthPhoto();
  const [photoLoaded, setPhotoLoaded] = useState(false);
  const location = useLocation();
  const outlet = useOutlet();

  const [prevPath, setPrevPath] = useState(location.pathname);
  const [direction, setDirection] = useState(0);

  if (prevPath !== location.pathname) {
    const prevIndex = AUTH_ROUTE_ORDER[prevPath];
    const nextIndex = AUTH_ROUTE_ORDER[location.pathname];
    setPrevPath(location.pathname);
    if (typeof prevIndex === 'number' && typeof nextIndex === 'number') {
      setDirection(nextIndex > prevIndex ? 1 : -1);
    } else {
      setDirection(0);
    }
  }

  const photo = state.status === 'photo' ? state.photo : null;
  const variant = state.status === 'typographic' ? 'typographic' : photo ? 'photo' : 'loading';

  return (
    <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)]">
      <SkipLink />
      <ScrollToTop />

      <div className="flex min-w-0 flex-col justify-between">
        <div className="flex h-18 items-center justify-between px-5 sm:px-8 lg:px-12">
          <BrandMark />
          <ThemeToggle />
        </div>
        <main
          id="main-content"
          tabIndex={-1}
          className="flex flex-1 items-start justify-center px-5 pt-4 pb-12 outline-none sm:items-center sm:px-8 lg:px-12"
        >
          <div className="grid w-full max-w-[420px] gap-6">
            <AuthTabs />
            <div className="overflow-x-clip">
              <RouteSuspense>
                <AnimatePresence mode="wait" custom={direction}>
                  <m.div
                    key={location.pathname}
                    custom={direction}
                    variants={authTransitionVariants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    className="w-full"
                  >
                    {outlet}
                  </m.div>
                </AnimatePresence>
              </RouteSuspense>
            </div>
          </div>
        </main>
        <div className="px-5 pb-6 text-center sm:px-8 lg:px-12 lg:text-left">
          <Link
            to="/"
            className="inline-flex min-h-10 items-center text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            ‹ Quay về trang chủ Co-Space Working
          </Link>
        </div>
      </div>

      <m.aside
        aria-label="Co-Space Working"
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: DURATION.card, ease: EASE_EDITORIAL }}
        className="hidden p-4 lg:sticky lg:top-0 lg:block lg:h-dvh"
      >
        <div
          data-testid="auth-visual"
          data-variant={variant}
          className="relative flex h-full flex-col justify-end overflow-hidden rounded-[36px] border border-outline-tint bg-card p-8 xl:p-10"
        >
          {/* Ambient iridescent horizon washes settle once in 0.55s (zero continuous blur loops). */}
          <div
            aria-hidden="true"
            className="footer-horizon-glow pointer-events-none absolute inset-x-0 bottom-0 h-2/3 animate-[cospace-horizon-settle_550ms_var(--ease-editorial)_both]"
          />

          {photo && (
            <>
              <img
                src={photo.src}
                alt={`Ảnh phòng ${photo.roomName}`}
                loading="lazy"
                decoding="async"
                onLoad={() => setPhotoLoaded(true)}
                onError={fallBack}
                className={cn(
                  'absolute inset-0 size-full object-cover transition-opacity duration-200 ease-editorial',
                  photoLoaded ? 'opacity-100' : 'opacity-0',
                )}
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-background/85 via-background/35 to-transparent"
              />
            </>
          )}

          <div className="glass-panel relative z-10 grid gap-6 rounded-[32px] p-7 xl:p-8">
            <div className="grid gap-3">
              <p className="eyebrow">CO-SPACE WORKING · QUY CHUẨN ĐẶT CHỖ</p>
              <p className="max-w-[13ch] text-display-xl font-normal text-balance text-foreground">
                {BRAND_LINE}
              </p>
              {photo && (
                <p className="text-sm text-muted-foreground">
                  Không gian tiêu biểu:{' '}
                  <span className="font-normal text-foreground">{photo.roomName}</span>
                </p>
              )}
            </div>
            <dl className="grid grid-cols-3 gap-3">
              {FACTS.map((fact) => (
                <div
                  key={fact.label}
                  className="grid gap-1 rounded-[16px] border border-border bg-surface-elevated px-3.5 py-3"
                >
                  <dt className="font-mono text-[0.6875rem] tracking-[0.04em] text-muted-foreground uppercase">
                    {fact.label}
                  </dt>
                  <dd className="text-[1.0625rem] font-normal text-foreground tabular-nums">
                    {fact.value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </m.aside>
    </div>
  );
}
