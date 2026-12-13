import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { ScrollReveal } from '@/components/motion/ScrollReveal';
import { useSiteConfig } from '../hooks/useSiteConfig';
import { toTelHref } from '../services/site-config.api';

const WORDMARK = 'Co-Space.';

/**
 * Oversized decorative wordmark whose letters rise when it scrolls into view. CSS-only (see
 * index.css `[data-wordmark]`) so the shared layout never ships GSAP; visible without JS.
 */
function FooterWordmark() {
  const ref = useRef<HTMLParagraphElement>(null);
  const [state, setState] = useState<{ ready: boolean; inView: boolean }>({
    ready: false,
    inView: false,
  });

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof window.IntersectionObserver !== 'function') return;
    setState((s) => ({ ...s, ready: true }));
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setState({ ready: true, inView: true });
          observer.disconnect();
        }
      },
      { threshold: 0.35 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <p
      ref={ref}
      aria-hidden="true"
      data-wordmark={state.ready ? 'ready' : undefined}
      data-inview={state.inView ? 'true' : undefined}
      className="flex overflow-hidden pb-[0.08em] text-[clamp(3.25rem,1rem+10vw,9.5rem)] leading-[0.98] font-normal tracking-[-0.04em]"
    >
      {Array.from(WORDMARK).map((char, index) => (
        <span
          key={index}
          data-char
          className="inline-block"
          style={{ '--i': index } as React.CSSProperties}
        >
          {char}
        </span>
      ))}
    </p>
  );
}

// Only destinations every visitor can open (role-specific links live in the header).
const LINKS = [
  { to: '/', label: 'Trang chủ' },
  { to: '/rooms', label: 'Khám phá không gian' },
  { to: '/booking-policy', label: 'Chính sách đặt phòng' },
  { to: '/terms', label: 'Điều khoản sử dụng' },
  { to: '/privacy', label: 'Chính sách bảo mật' },
];

/**
 * Matte stone footer anchored by the bottom iridescent Horizon Glow (Figma `36:662`).
 * The horizon wash uses a one-shot 0.55s opacity settle — zero continuous blur loops.
 */
export const AppFooter: React.FC = () => {
  const { contact } = useSiteConfig();

  return (
    <footer className="relative mt-auto overflow-hidden border-t border-border bg-background">
      <ScrollReveal
        as="div"
        variant="horizon"
        aria-hidden="true"
        className="footer-horizon-glow pointer-events-none absolute inset-x-0 bottom-0 h-56"
      />
      <div className="container-page relative z-10 grid gap-10 pt-14 pb-8 md:pt-20">
        <div className="grid gap-8 md:grid-cols-12">
          <div className="grid content-start gap-3 md:col-span-4">
            <p className="eyebrow">Co-Space Working</p>
            <p className="max-w-[44ch] text-[0.9375rem] text-muted-foreground">
              Đặt phòng làm việc và phòng họp theo giờ. Mỗi lượt từ 1 đến 8 giờ, đặt trước ít nhất
              30 phút. Thanh toán tại quầy hoặc chuyển khoản.
            </p>
            <p className="font-mono text-xs text-muted-foreground tabular-nums">
              Giờ mở cửa: {contact.openingTime} – {contact.closingTime} (GMT+7)
            </p>
          </div>
          <nav aria-label="Liên kết chân trang" className="md:col-span-3 md:col-start-6">
            <ul className="grid gap-1 text-[0.9375rem]">
              {LINKS.map((link) => (
                <li key={link.to}>
                  <Link
                    to={link.to}
                    className="inline-flex min-h-11 items-center text-foreground/85 underline-offset-4 transition-colors hover:text-foreground hover:underline"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <address className="grid content-start gap-2 text-sm not-italic text-muted-foreground md:col-span-4">
            <p className="font-mono text-xs tracking-[0.04em] text-on-background uppercase">
              Liên hệ &amp; Lễ tân
            </p>
            <p>{contact.address}</p>
            {contact.mapsUrl && (
              <a
                href={contact.mapsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 w-fit items-center gap-1 font-normal text-foreground underline underline-offset-4"
              >
                Xem bản đồ
                <ArrowUpRight aria-hidden="true" className="size-3.5" />
              </a>
            )}
            <p>
              Hotline:{' '}
              <a
                href={toTelHref(contact.hotline)}
                className="inline-flex min-h-11 items-center font-mono text-foreground underline-offset-4 hover:underline tabular-nums"
              >
                {contact.hotline}
              </a>
            </p>
            <p>
              Email:{' '}
              <a
                href={`mailto:${contact.email}`}
                className="inline-flex min-h-11 items-center break-all text-foreground underline-offset-4 hover:underline"
              >
                {contact.email}
              </a>
            </p>
          </address>
        </div>
        <div className="flex flex-col gap-4 border-t border-border pt-6 md:flex-row md:items-end md:justify-between">
          <FooterWordmark />
          <span className="font-mono text-xs tracking-[0.04em] text-muted-foreground uppercase">
            © {new Date().getFullYear()} Co-Space Working
          </span>
        </div>
      </div>
    </footer>
  );
};
