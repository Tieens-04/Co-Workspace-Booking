import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PublicLayout } from '../layouts/PublicLayout';
import { ThemeProvider } from '../context/ThemeContext';
import * as authHooks from '../hooks/useAuth';
import { DEFAULT_SITE_CONFIG, siteConfigApi } from '../services/site-config.api';

vi.mock('../hooks/useAuth');
vi.mock('../services/site-config.api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/site-config.api')>();
  return {
    ...actual,
    siteConfigApi: {
      getPublicConfig: vi.fn(),
    },
  };
});

const renderLayout = () =>
  render(
    <ThemeProvider>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route path="/" element={<h1>Trang chủ mẫu</h1>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </ThemeProvider>,
  );

describe('PublicLayout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(siteConfigApi.getPublicConfig).mockResolvedValue({
      success: true,
      message: 'OK',
      data: DEFAULT_SITE_CONFIG,
    });
    vi.mocked(authHooks.useAuth).mockReturnValue({
      isAuthenticated: false,
      principal: null,
      token: null,
      isLoading: false,
      sessionExpired: false,
      clearSessionExpiredNotice: vi.fn(),
      login: vi.fn(),
      applyProfile: vi.fn(),
      refreshProfile: vi.fn().mockResolvedValue(undefined),
      clearLocalSession: vi.fn(),
      logout: vi.fn(),
    });
  });

  it('renders header, main content and footer landmarks around the page', () => {
    renderLayout();

    expect(screen.getByRole('banner')).toBeInTheDocument();
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(within(main).getByRole('heading', { name: 'Trang chủ mẫu' })).toBeInTheDocument();
    const footer = screen.getByRole('contentinfo');
    expect(footer).toHaveTextContent('Co-Space Working');
    expect(within(footer).getByRole('link', { name: 'Điều khoản sử dụng' })).toHaveAttribute(
      'href',
      '/terms',
    );
    expect(within(footer).getByRole('link', { name: 'Chính sách bảo mật' })).toHaveAttribute(
      'href',
      '/privacy',
    );
    expect(within(footer).getByRole('link', { name: 'Chính sách đặt phòng' })).toHaveAttribute(
      'href',
      '/booking-policy',
    );
    const mapLink = within(footer).getByRole('link', { name: /Xem bản đồ/i });
    expect(mapLink).toHaveAttribute('target', '_blank');
    expect(mapLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(footer).toHaveTextContent('07:00 – 22:00 (GMT+7)');
    expect(footer).toHaveTextContent('028 3822 8899');
    expect(footer).toHaveTextContent('support@cospace.example');
  });

  it('hydrates formatted hotline tel URI and hides map link when mapsUrl is null', async () => {
    vi.mocked(siteConfigApi.getPublicConfig).mockResolvedValue({
      success: true,
      message: 'OK',
      data: {
        ...DEFAULT_SITE_CONFIG,
        contact: {
          ...DEFAULT_SITE_CONFIG.contact,
          hotline: '(028) 3822-8899',
          mapsUrl: null,
        },
      },
    });
    renderLayout();

    const footer = screen.getByRole('contentinfo');
    await waitFor(() => {
      expect(within(footer).getByRole('link', { name: '(028) 3822-8899' })).toHaveAttribute(
        'href',
        'tel:02838228899',
      );
    });
    expect(within(footer).queryByRole('link', { name: /Xem bản đồ/i })).not.toBeInTheDocument();
  });

  it('provides a skip link to the main content as the first link', () => {
    renderLayout();

    const links = screen.getAllByRole('link');
    expect(links[0]).toHaveTextContent('Bỏ qua đến nội dung chính');
    expect(links[0]).toHaveAttribute('href', '#main-content');
  });

  it('switches to dark mode from the theme menu', async () => {
    const user = userEvent.setup();
    renderLayout();

    await user.click(screen.getByRole('button', { name: 'Chọn giao diện' }));
    await user.click(await screen.findByRole('menuitemradio', { name: 'Tối' }));

    expect(document.documentElement).toHaveClass('dark');
  });
});
