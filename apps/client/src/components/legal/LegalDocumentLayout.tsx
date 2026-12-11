import type * as React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Clock, Mail, MapPin, Phone } from 'lucide-react';
import { PageHeader } from '../common/PageHeader';
import { Notice } from '../booking/Notice';
import { useSiteConfig } from '../../hooks/useSiteConfig';
import { toTelHref } from '../../services/site-config.api';

interface LegalDocumentLayoutProps {
  eyebrow: string;
  title: string;
  description: string;
  currentPath: '/terms' | '/privacy' | '/booking-policy';
  showDraftNotice?: boolean;
  children: React.ReactNode;
}

const LEGAL_NAV = [
  { to: '/terms', label: 'Điều khoản sử dụng' },
  { to: '/privacy', label: 'Chính sách bảo mật' },
  { to: '/booking-policy', label: 'Chính sách đặt & hoàn tiền' },
] as const;

export function LegalDocumentLayout({
  eyebrow,
  title,
  description,
  currentPath,
  showDraftNotice = false,
  children,
}: LegalDocumentLayoutProps) {
  const { contact, bookingPolicy } = useSiteConfig();

  return (
    <div className="container-page grid gap-10 py-10 md:py-14">
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        description={description}
        actions={
          <span className="font-mono text-xs font-normal tracking-wider text-muted-foreground uppercase tabular-nums">
            Phiên bản {bookingPolicy.termsVersion}
          </span>
        }
      />

      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_300px] lg:items-start">
        <article className="grid max-w-[68ch] gap-8">
          {showDraftNotice && (
            <Notice tone="info" role="note" data-testid="legal-draft-notice">
              <p className="font-semibold">
                Nội dung dự thảo mẫu — Chờ bộ phận Product / Pháp chế phê duyệt chính thức
              </p>
              <p className="mt-1 text-muted-foreground">
                Văn bản dưới đây mô tả đúng quy trình kỹ thuật và luồng dữ liệu hiện hành của
                Co-Space Working. Vui lòng cập nhật nội dung pháp lý chính thức trước khi vận hành
                thương mại.
              </p>
            </Notice>
          )}
          {children}
        </article>

        <aside className="bento-card grid gap-6 p-6 lg:sticky lg:top-24">
          <div className="grid gap-3">
            <h2 className="font-mono text-xs font-normal tracking-wider text-muted-foreground uppercase">
              Tài liệu liên quan
            </h2>
            <nav aria-label="Điều hướng tài liệu chính sách">
              <ul className="grid gap-1 text-sm">
                {LEGAL_NAV.map((item) => {
                  const isCurrent = item.to === currentPath;
                  return (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        aria-current={isCurrent ? 'page' : undefined}
                        className={
                          isCurrent
                            ? 'inline-flex min-h-11 w-full items-center rounded-full border border-border bg-surface-elevated px-4 font-medium text-foreground'
                            : 'inline-flex min-h-11 w-full items-center rounded-full px-4 text-muted-foreground transition-colors hover:bg-surface-elevated/60 hover:text-foreground'
                        }
                      >
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
          </div>

          <div className="grid gap-3 border-t pt-5 text-sm">
            <h2 className="text-sm font-semibold tracking-wider text-muted-foreground uppercase">
              Liên hệ quầy lễ tân
            </h2>
            <div className="grid gap-2.5 text-muted-foreground">
              <p className="flex items-start gap-2">
                <MapPin aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-foreground" />
                <span>{contact.address}</span>
              </p>
              {contact.mapsUrl && (
                <a
                  href={contact.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1.5 font-medium text-foreground underline underline-offset-4"
                >
                  Xem bản đồ
                  <ArrowUpRight aria-hidden="true" className="size-3.5" />
                </a>
              )}
              <p className="flex items-center gap-2">
                <Phone aria-hidden="true" className="size-4 shrink-0 text-foreground" />
                <a
                  href={toTelHref(contact.hotline)}
                  className="inline-flex min-h-11 items-center text-foreground underline-offset-4 hover:underline tabular-nums"
                >
                  {contact.hotline}
                </a>
              </p>
              <p className="flex items-center gap-2">
                <Mail aria-hidden="true" className="size-4 shrink-0 text-foreground" />
                <a
                  href={`mailto:${contact.email}`}
                  className="inline-flex min-h-11 items-center break-all text-foreground underline-offset-4 hover:underline"
                >
                  {contact.email}
                </a>
              </p>
              <p className="flex items-center gap-2">
                <Clock aria-hidden="true" className="size-4 shrink-0 text-foreground" />
                <span className="tabular-nums">
                  {contact.openingTime} – {contact.closingTime} (GMT+7)
                </span>
              </p>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
