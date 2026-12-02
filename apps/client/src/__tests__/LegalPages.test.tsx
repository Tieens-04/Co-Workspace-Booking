import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { TermsPage } from '../pages/TermsPage';
import { PrivacyPage } from '../pages/PrivacyPage';
import { BookingPolicyPage } from '../pages/BookingPolicyPage';
import { siteConfigApi } from '../services/site-config.api';
import { resetSiteConfigCacheForTests } from '../hooks/useSiteConfig';

vi.mock('../services/site-config.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/site-config.api')>();
  return {
    ...actual,
    siteConfigApi: {
      getPublicConfig: vi.fn(),
    },
  };
});

describe('Legal & Policy Pages (CWB-101)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetSiteConfigCacheForTests();
    vi.mocked(siteConfigApi.getPublicConfig).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        contact: {
          address: '88 Đồng Khởi, Quận 1, TP.HCM',
          hotline: '028 9999 8888',
          email: 'legal@cospace.example',
          mapsUrl: 'https://maps.google.com/?q=88+Dong+Khoi',
          openingTime: '07:00',
          closingTime: '22:00',
          timezone: 'Asia/Ho_Chi_Minh',
        },
        bookingPolicy: {
          slotDurationMinutes: 30,
          minDurationMinutes: 60,
          maxDurationMinutes: 480,
          advanceNoticeMinutes: 30,
          cancellationMinLeadMinutes: 60,
          rescheduleMinLeadMinutes: 60,
          maxAdvanceDays: 90,
          maxActiveBookingsPerCustomer: 7,
          termsVersion: '2026-11',
        },
        onlinePayment: {
          enabled: false,
          provider: null,
        },
      },
    });
  });

  const renderPage = (initialPath: string) =>
    render(
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/booking-policy" element={<BookingPolicyPage />} />
        </Routes>
      </MemoryRouter>,
    );

  it('renders /terms with single h1, draft placeholder notice, cross-links and hydrated contact', async () => {
    renderPage('/terms');

    expect(
      screen.getByRole('heading', { level: 1, name: 'Điều khoản sử dụng' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('legal-draft-notice')).toHaveTextContent(/dự thảo mẫu/i);
    const article = screen.getByRole('article');
    expect(within(article).getByRole('link', { name: /Chính sách bảo mật/i })).toHaveAttribute(
      'href',
      '/privacy',
    );
    expect(
      within(article).getByRole('link', { name: /Chính sách đặt phòng & hoàn tiền/i }),
    ).toHaveAttribute('href', '/booking-policy');

    await waitFor(() => {
      expect(screen.getByText('88 Đồng Khởi, Quận 1, TP.HCM')).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: '028 9999 8888' })).toHaveAttribute(
      'href',
      'tel:02899998888',
    );
  });

  it('renders /privacy with Decree 13/2023 guidance, draft notice and /account erasure link', async () => {
    renderPage('/privacy');

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Chính sách bảo mật & xử lý dữ liệu cá nhân',
      }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('legal-draft-notice')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Tài khoản cá nhân' })).toHaveAttribute(
      'href',
      '/account',
    );
    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'legal@cospace.example' })).toHaveAttribute(
        'href',
        'mailto:legal@cospace.example',
      );
    });
  });

  it('renders /booking-policy dynamically from policy constants without draft notice', async () => {
    renderPage('/booking-policy');

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Chính sách đặt phòng, hủy, đổi lịch & hoàn tiền',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('legal-draft-notice')).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/tối đa 90 ngày/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/tối đa 7 đơn xác nhận/i)).toBeInTheDocument();
    expect(screen.getByText(/07:00 – 22:00 \(GMT\+7, trong cùng ngày\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Từ 1 giờ đến 8 giờ/i)).toBeInTheDocument();
  });

  it('hides map link when mapsUrl is null and falls back safely on error or malformed payload', async () => {
    vi.mocked(siteConfigApi.getPublicConfig).mockResolvedValueOnce({
      success: true,
      message: 'OK',
      data: {
        contact: {
          address: '88 Đồng Khởi, Quận 1, TP.HCM',
          hotline: '+84 (28) 9999-8888',
          email: 'legal@cospace.example',
          mapsUrl: null,
          openingTime: '07:00',
          closingTime: '22:00',
          timezone: 'Asia/Ho_Chi_Minh',
        },
        bookingPolicy: {
          slotDurationMinutes: 30,
          minDurationMinutes: 60,
          maxDurationMinutes: 480,
          advanceNoticeMinutes: 30,
          cancellationMinLeadMinutes: 60,
          rescheduleMinLeadMinutes: 60,
          maxAdvanceDays: 90,
          maxActiveBookingsPerCustomer: 7,
          termsVersion: '2026-11',
        },
        onlinePayment: {
          enabled: false,
          provider: null,
        },
      },
    });
    const first = renderPage('/terms');
    await waitFor(() => {
      expect(screen.getByRole('link', { name: '+84 (28) 9999-8888' })).toHaveAttribute(
        'href',
        'tel:+842899998888',
      );
    });
    expect(screen.queryByRole('link', { name: /Xem bản đồ/i })).not.toBeInTheDocument();
    first.unmount();

    resetSiteConfigCacheForTests();
    vi.mocked(siteConfigApi.getPublicConfig).mockRejectedValueOnce(new Error('network error'));
    const second = renderPage('/privacy');
    await waitFor(() => {
      expect(siteConfigApi.getPublicConfig).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByRole('link', { name: 'support@cospace.example' })).toBeInTheDocument();
    second.unmount();

    resetSiteConfigCacheForTests();
    vi.mocked(siteConfigApi.getPublicConfig).mockResolvedValueOnce({
      success: true,
      message: 'OK',
      data: { contact: {}, bookingPolicy: {} } as never,
    });
    const third = renderPage('/terms');
    await waitFor(() => {
      expect(siteConfigApi.getPublicConfig).toHaveBeenCalledTimes(3);
    });
    expect(screen.getByRole('link', { name: '028 3822 8899' })).toHaveAttribute(
      'href',
      'tel:02838228899',
    );
    third.unmount();

    vi.mocked(siteConfigApi.getPublicConfig).mockResolvedValueOnce({
      success: true,
      message: 'OK',
      data: {
        contact: {
          address: '100 Pasteur, Quận 1',
          hotline: '028 1111 2222',
          email: 'fresh@cospace.example',
          mapsUrl: null,
          openingTime: '07:00',
          closingTime: '22:00',
          timezone: 'Asia/Ho_Chi_Minh',
        },
        bookingPolicy: {
          slotDurationMinutes: 30,
          minDurationMinutes: 60,
          maxDurationMinutes: 480,
          advanceNoticeMinutes: 30,
          cancellationMinLeadMinutes: 60,
          rescheduleMinLeadMinutes: 60,
          maxAdvanceDays: 60,
          maxActiveBookingsPerCustomer: 5,
          termsVersion: '2026-11',
        },
        onlinePayment: {
          enabled: false,
          provider: null,
        },
      },
    });
    renderPage('/terms');
    await waitFor(() => {
      expect(screen.getByText('100 Pasteur, Quận 1')).toBeInTheDocument();
    });
  });
});
