import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AxiosError, AxiosHeaders } from 'axios';
import { LoginPage } from '../pages/LoginPage';
import { GuestRoute } from '../components/RouteGuard';
import { AuthProvider } from '../context/AuthContext';
import { authApi } from '../services/auth.api';
import { TOKEN_STORAGE_KEY } from '../utils/token';
import { createMockJwt } from './test-utils';

vi.mock('../services/auth.api', () => ({
  authApi: {
    login: vi.fn(),
  },
}));

const LocationProbe = () => {
  const location = useLocation();
  return <div data-testid="location-probe">{location.pathname + location.search}</div>;
};

describe('LoginPage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
  });

  const renderComponent = (
    initialEntries: (string | { pathname: string; state?: Record<string, unknown> })[] = ['/login'],
  ) => {
    return render(
      <MemoryRouter initialEntries={initialEntries}>
        <AuthProvider>
          <Routes>
            <Route
              path="/login"
              element={
                <GuestRoute>
                  <LoginPage />
                </GuestRoute>
              }
            />
            <Route path="/" element={<div>Mock Home Page</div>} />
            <Route path="/admin" element={<div>Mock Admin Page</div>} />
            <Route path="/admin/bookings" element={<div>Mock Admin Bookings Page</div>} />
            <Route path="/admin/users" element={<div>Mock Admin Users Page</div>} />
            <Route path="/rooms" element={<div>Mock Rooms Page</div>} />
            <Route path="/rooms/:id" element={<div>Mock Room Detail Page</div>} />
            <Route path="/bookings" element={<div>Mock Booking History Page</div>} />
            <Route path="/bookings/:id" element={<div>Mock Booking Detail Page</div>} />
            <Route
              path="/booking-confirmation"
              element={<div>Mock Booking Confirmation Page</div>}
            />
            <Route
              path="/booking-confirmation/:id"
              element={<div>Mock Booking Confirmation Detail Page</div>}
            />
            <Route path="/account" element={<div>Mock Account Page</div>} />
          </Routes>
          <LocationProbe />
        </AuthProvider>
      </MemoryRouter>,
    );
  };

  it('renders email, password inputs, submit button, and link to register', () => {
    renderComponent();

    expect(screen.getByLabelText(/^Email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Mật khẩu/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Đăng nhập$/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Đăng ký ngay/i })).toBeInTheDocument();
  });

  it('validates empty inputs on submit', async () => {
    renderComponent();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

    expect(await screen.findByText('Email không đúng định dạng')).toBeInTheDocument();
    expect(screen.getByText('Mật khẩu không được để trống')).toBeInTheDocument();
    expect(authApi.login).not.toHaveBeenCalled();
  });

  it('prefills email and displays success notification when redirected from register', () => {
    renderComponent([
      {
        pathname: '/login',
        state: {
          email: 'prefilled@example.com',
          successMessage: 'Đăng ký tài khoản thành công! Vui lòng đăng nhập.',
        },
      },
    ]);

    expect(screen.getByLabelText(/^Email/i)).toHaveValue('prefilled@example.com');
    expect(
      screen.getByText('Đăng ký tài khoản thành công! Vui lòng đăng nhập.'),
    ).toBeInTheDocument();
  });

  it('displays session expired alert when redirected with sessionExpired state', () => {
    renderComponent([
      {
        pathname: '/login',
        state: { sessionExpired: true },
      },
    ]);

    expect(
      screen.getByText(/Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại để tiếp tục./i),
    ).toBeInTheDocument();
  });

  it('successful CUSTOMER login saves token and navigates to /', async () => {
    const customerToken = createMockJwt({ sub: 'cust-1', role: 'CUSTOMER' });
    vi.mocked(authApi.login).mockResolvedValueOnce({
      success: true,
      message: 'Đăng nhập thành công',
      data: {
        accessToken: customerToken,
        tokenType: 'Bearer',
        expiresIn: 3600,
        user: {
          id: 'cust-1',
          email: 'customer@example.com',
          fullName: 'Customer User',
          phoneNumber: null,
          role: 'CUSTOMER',
          emailVerifiedAt: '2026-10-25T00:00:00.000Z',
        },
      },
    });

    renderComponent();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/^Email/i), 'customer@example.com');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'ValidPassword123');
    await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

    await waitFor(() => {
      expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBe(customerToken);
    });

    expect(await screen.findByText('Mock Home Page')).toBeInTheDocument();
  });

  it('successful ADMIN login saves token and navigates to /admin', async () => {
    const adminToken = createMockJwt({ sub: 'admin-1', role: 'ADMIN' });
    vi.mocked(authApi.login).mockResolvedValueOnce({
      success: true,
      message: 'Đăng nhập thành công',
      data: {
        accessToken: adminToken,
        tokenType: 'Bearer',
        expiresIn: 3600,
        user: {
          id: 'admin-1',
          email: 'admin@cospace.vn',
          fullName: 'System Administrator',
          phoneNumber: null,
          role: 'ADMIN',
          emailVerifiedAt: '2026-10-25T00:00:00.000Z',
        },
      },
    });

    renderComponent();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/^Email/i), 'admin@cospace.vn');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'AdminPassword123');
    await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

    await waitFor(() => {
      expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBe(adminToken);
    });

    expect(await screen.findByText('Mock Admin Page')).toBeInTheDocument();
  });

  it('stays on login and reports an error when the browser cannot persist the session', async () => {
    const token = createMockJwt({ sub: 'storage-user', role: 'CUSTOMER' });
    vi.mocked(authApi.login).mockResolvedValueOnce({
      success: true,
      message: 'Đăng nhập thành công',
      data: {
        accessToken: token,
        tokenType: 'Bearer',
        expiresIn: 3600,
        user: {
          id: 'storage-user',
          email: 'storage@example.com',
          fullName: 'Storage User',
          phoneNumber: null,
          role: 'CUSTOMER',
          emailVerifiedAt: '2026-10-25T00:00:00.000Z',
        },
      },
    });
    const storageSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new DOMException('Storage blocked', 'SecurityError');
    });

    renderComponent();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^Email/i), 'storage@example.com');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

    expect(
      await screen.findByText(/Không thể lưu phiên đăng nhập trên trình duyệt/i),
    ).toBeInTheDocument();
    expect(screen.queryByText('Mock Home Page')).not.toBeInTheDocument();
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    storageSpy.mockRestore();
  });

  it('displays "Email hoặc mật khẩu không chính xác" on 401 INVALID_CREDENTIALS and preserves input', async () => {
    const headers = new AxiosHeaders();
    const axiosError = new AxiosError(
      'Request failed with status code 401',
      '401',
      { headers } as never,
      {},
      {
        status: 401,
        statusText: 'Unauthorized',
        headers: {},
        config: { headers } as never,
        data: {
          success: false,
          code: 'INVALID_CREDENTIALS',
          message: 'Email hoặc mật khẩu không chính xác',
        },
      },
    );

    vi.mocked(authApi.login).mockRejectedValueOnce(axiosError);

    renderComponent();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/^Email/i), 'wrong@example.com');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'WrongPass');
    await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

    expect(await screen.findByText('Email hoặc mật khẩu không chính xác')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Email/i)).toHaveValue('wrong@example.com');
    expect(screen.getByLabelText(/^Mật khẩu/i)).toHaveValue('WrongPass');
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('shows the locked-account message on 403 ACCOUNT_LOCKED without storing a session (CWB-79)', async () => {
    const headers = new AxiosHeaders();
    const message = 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quầy lễ tân để được hỗ trợ.';
    vi.mocked(authApi.login).mockRejectedValueOnce(
      new AxiosError(
        'Request failed with status code 403',
        '403',
        { headers } as never,
        {},
        {
          status: 403,
          statusText: 'Forbidden',
          headers: {},
          config: { headers } as never,
          data: { success: false, code: 'ACCOUNT_LOCKED', message },
        },
      ),
    );

    renderComponent();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^Email/i), 'locked@example.com');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('handles network failure with general error message', async () => {
    const axiosError = new AxiosError('Network Error');
    vi.mocked(authApi.login).mockRejectedValueOnce(axiosError);

    renderComponent();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/^Email/i), 'user@example.com');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'Password123');
    await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

    expect(
      await screen.findByText(/Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng và thử lại./i),
    ).toBeInTheDocument();
  });

  it('prevents double submission while login is in flight', async () => {
    let resolveLogin: (val: unknown) => void = () => {};
    const pendingPromise = new Promise((resolve) => {
      resolveLogin = resolve;
    });

    vi.mocked(authApi.login).mockReturnValueOnce(pendingPromise as never);

    renderComponent();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/^Email/i), 'user@example.com');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'Password123');

    const submitBtn = screen.getByRole('button', { name: /^Đăng nhập$/i });
    await user.click(submitBtn);

    expect(screen.getByRole('button', { name: /Đang đăng nhập.../i })).toBeDisabled();
    expect(authApi.login).toHaveBeenCalledTimes(1);

    await user.click(submitBtn);
    expect(authApi.login).toHaveBeenCalledTimes(1);

    resolveLogin({
      success: true,
      message: 'OK',
      data: {
        accessToken: createMockJwt(),
        tokenType: 'Bearer',
        expiresIn: 3600,
        user: {
          id: '1',
          email: 'user@example.com',
          fullName: 'U',
          phoneNumber: null,
          role: 'CUSTOMER',
          emailVerifiedAt: '2026-10-25T00:00:00.000Z',
        },
      },
    });
  });

  it('toggles password visibility', async () => {
    renderComponent();
    const user = userEvent.setup();

    const passwordInput = screen.getByLabelText(/^Mật khẩu/i);
    const toggleBtn = screen.getByRole('button', { name: /Hiện mật khẩu/i });

    expect(passwordInput).toHaveAttribute('type', 'password');
    await user.click(toggleBtn);
    expect(passwordInput).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: /Ẩn mật khẩu/i }));
    expect(passwordInput).toHaveAttribute('type', 'password');
  });

  describe('CWB-24 Navigation on Login (AC1)', () => {
    it('redirects CUSTOMER to room path when state.from is a valid internal room path', async () => {
      const customerToken = createMockJwt({ sub: 'cust-1', role: 'CUSTOMER' });
      vi.mocked(authApi.login).mockResolvedValueOnce({
        success: true,
        message: 'Đăng nhập thành công',
        data: {
          accessToken: customerToken,
          tokenType: 'Bearer',
          expiresIn: 3600,
          user: {
            id: 'cust-1',
            email: 'customer@example.com',
            fullName: 'Customer User',
            phoneNumber: null,
            role: 'CUSTOMER',
            emailVerifiedAt: '2026-10-25T00:00:00.000Z',
          },
        },
      });

      renderComponent([
        {
          pathname: '/login',
          state: { from: '/rooms/room-uuid-1' },
        },
      ]);
      const user = userEvent.setup();

      await user.type(screen.getByLabelText(/^Email/i), 'customer@example.com');
      await user.type(screen.getByLabelText(/^Mật khẩu/i), 'ValidPassword123');
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Room Detail Page')).toBeInTheDocument();
      expect(screen.queryByText('Mock Home Page')).not.toBeInTheDocument();
    });

    it('falls back to / when state.from is an unsafe or non-room path', async () => {
      const customerToken = createMockJwt({ sub: 'cust-1', role: 'CUSTOMER' });
      vi.mocked(authApi.login).mockResolvedValueOnce({
        success: true,
        message: 'Đăng nhập thành công',
        data: {
          accessToken: customerToken,
          tokenType: 'Bearer',
          expiresIn: 3600,
          user: {
            id: 'cust-1',
            email: 'customer@example.com',
            fullName: 'Customer User',
            phoneNumber: null,
            role: 'CUSTOMER',
            emailVerifiedAt: '2026-10-25T00:00:00.000Z',
          },
        },
      });

      // Pass an external / invalid path
      renderComponent([
        {
          pathname: '/login',
          state: { from: 'https://evil.com/phishing' },
        },
      ]);
      const user = userEvent.setup();

      await user.type(screen.getByLabelText(/^Email/i), 'customer@example.com');
      await user.type(screen.getByLabelText(/^Mật khẩu/i), 'ValidPassword123');
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Home Page')).toBeInTheDocument();
      expect(screen.queryByText('Mock Room Detail Page')).not.toBeInTheDocument();
    });

    it('falls back to / when state.from attempts path traversal or admin path for CUSTOMER', async () => {
      const customerToken = createMockJwt({ sub: 'cust-1', role: 'CUSTOMER' });
      vi.mocked(authApi.login).mockResolvedValueOnce({
        success: true,
        message: 'Đăng nhập thành công',
        data: {
          accessToken: customerToken,
          tokenType: 'Bearer',
          expiresIn: 3600,
          user: {
            id: 'cust-1',
            email: 'customer@example.com',
            fullName: 'Customer User',
            phoneNumber: null,
            role: 'CUSTOMER',
            emailVerifiedAt: '2026-10-25T00:00:00.000Z',
          },
        },
      });

      renderComponent([
        {
          pathname: '/login',
          state: { from: '/admin' },
        },
      ]);
      const user = userEvent.setup();

      await user.type(screen.getByLabelText(/^Email/i), 'customer@example.com');
      await user.type(screen.getByLabelText(/^Mật khẩu/i), 'ValidPassword123');
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Home Page')).toBeInTheDocument();
      expect(screen.queryByText('Mock Admin Page')).not.toBeInTheDocument();
    });

    it('navigates ADMIN to /admin even if state.from specifies a room path', async () => {
      const adminToken = createMockJwt({ sub: 'admin-1', role: 'ADMIN' });
      vi.mocked(authApi.login).mockResolvedValueOnce({
        success: true,
        message: 'Đăng nhập thành công',
        data: {
          accessToken: adminToken,
          tokenType: 'Bearer',
          expiresIn: 3600,
          user: {
            id: 'admin-1',
            email: 'admin@cospace.vn',
            fullName: 'System Administrator',
            phoneNumber: null,
            role: 'ADMIN',
            emailVerifiedAt: '2026-10-25T00:00:00.000Z',
          },
        },
      });

      renderComponent([
        {
          pathname: '/login',
          state: { from: '/rooms/room-uuid-1' },
        },
      ]);
      const user = userEvent.setup();

      await user.type(screen.getByLabelText(/^Email/i), 'admin@cospace.vn');
      await user.type(screen.getByLabelText(/^Mật khẩu/i), 'AdminPassword123');
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Admin Page')).toBeInTheDocument();
      expect(screen.queryByText('Mock Room Detail Page')).not.toBeInTheDocument();
    });

    it('navigates CUSTOMER to /bookings when state.from specifies /bookings', async () => {
      const customerToken = createMockJwt({ sub: 'cust-1', role: 'CUSTOMER' });
      vi.mocked(authApi.login).mockResolvedValueOnce({
        success: true,
        message: 'Đăng nhập thành công',
        data: {
          accessToken: customerToken,
          tokenType: 'Bearer',
          expiresIn: 3600,
          user: {
            id: 'cust-1',
            email: 'customer@example.com',
            fullName: 'Customer User',
            phoneNumber: null,
            role: 'CUSTOMER',
            emailVerifiedAt: '2026-10-25T00:00:00.000Z',
          },
        },
      });

      renderComponent([
        {
          pathname: '/login',
          state: { from: '/bookings' },
        },
      ]);
      const user = userEvent.setup();

      await user.type(screen.getByLabelText(/^Email/i), 'customer@example.com');
      await user.type(screen.getByLabelText(/^Mật khẩu/i), 'ValidPassword123');
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Booking History Page')).toBeInTheDocument();
      expect(screen.queryByText('Mock Home Page')).not.toBeInTheDocument();
    });

    it('navigates CUSTOMER to /bookings/:id when state.from specifies valid UUID', async () => {
      const customerToken = createMockJwt({ sub: 'cust-1', role: 'CUSTOMER' });
      vi.mocked(authApi.login).mockResolvedValueOnce({
        success: true,
        message: 'Đăng nhập thành công',
        data: {
          accessToken: customerToken,
          tokenType: 'Bearer',
          expiresIn: 3600,
          user: {
            id: 'cust-1',
            email: 'customer@example.com',
            fullName: 'Customer User',
            phoneNumber: null,
            role: 'CUSTOMER',
            emailVerifiedAt: '2026-10-25T00:00:00.000Z',
          },
        },
      });

      renderComponent([
        {
          pathname: '/login',
          state: { from: '/bookings/11111111-1111-4111-8111-111111111111' },
        },
      ]);
      const user = userEvent.setup();

      await user.type(screen.getByLabelText(/^Email/i), 'customer@example.com');
      await user.type(screen.getByLabelText(/^Mật khẩu/i), 'ValidPassword123');
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Booking Detail Page')).toBeInTheDocument();
      expect(screen.queryByText('Mock Home Page')).not.toBeInTheDocument();
    });

    it('falls back to / when state.from specifies invalid UUID for /bookings', async () => {
      const customerToken = createMockJwt({ sub: 'cust-1', role: 'CUSTOMER' });
      vi.mocked(authApi.login).mockResolvedValueOnce({
        success: true,
        message: 'Đăng nhập thành công',
        data: {
          accessToken: customerToken,
          tokenType: 'Bearer',
          expiresIn: 3600,
          user: {
            id: 'cust-1',
            email: 'customer@example.com',
            fullName: 'Customer User',
            phoneNumber: null,
            role: 'CUSTOMER',
            emailVerifiedAt: '2026-10-25T00:00:00.000Z',
          },
        },
      });

      renderComponent([
        {
          pathname: '/login',
          state: { from: '/bookings/invalid-id' },
        },
      ]);
      const user = userEvent.setup();

      await user.type(screen.getByLabelText(/^Email/i), 'customer@example.com');
      await user.type(screen.getByLabelText(/^Mật khẩu/i), 'ValidPassword123');
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Home Page')).toBeInTheDocument();
      expect(screen.queryByText('Mock Booking Detail Page')).not.toBeInTheDocument();
    });

    it('redirects CUSTOMER to /account?section=security and /booking-confirmation/:uuid with query string (CWB-119)', async () => {
      const validUuid = '11111111-1111-4111-8111-111111111111';
      const customerToken = createMockJwt({ sub: 'cust-1', role: 'CUSTOMER' });
      const loginResponse = {
        success: true as const,
        message: 'Đăng nhập thành công',
        data: {
          accessToken: customerToken,
          tokenType: 'Bearer' as const,
          expiresIn: 3600,
          user: {
            id: 'cust-1',
            email: 'customer@example.com',
            fullName: 'Customer User',
            phoneNumber: null,
            role: 'CUSTOMER' as const,
            emailVerifiedAt: '2026-10-25T00:00:00.000Z',
          },
        },
      };

      vi.mocked(authApi.login).mockResolvedValueOnce(loginResponse);
      const first = renderComponent([
        { pathname: '/login', state: { from: '/account?section=security' } },
      ]);
      const user = userEvent.setup();
      fireEvent.change(screen.getByLabelText(/^Email/i), {
        target: { value: 'customer@example.com' },
      });
      fireEvent.change(screen.getByLabelText(/^Mật khẩu/i), {
        target: { value: 'ValidPassword123' },
      });
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Account Page')).toBeInTheDocument();
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/account?section=security');
      first.unmount();

      localStorage.clear();
      vi.mocked(authApi.login).mockResolvedValueOnce(loginResponse);
      renderComponent([
        { pathname: '/login', state: { from: `/booking-confirmation/${validUuid}` } },
      ]);
      fireEvent.change(screen.getByLabelText(/^Email/i), {
        target: { value: 'customer@example.com' },
      });
      fireEvent.change(screen.getByLabelText(/^Mật khẩu/i), {
        target: { value: 'ValidPassword123' },
      });
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Booking Confirmation Detail Page')).toBeInTheDocument();
      expect(screen.getByTestId('location-probe')).toHaveTextContent(
        `/booking-confirmation/${validUuid}`,
      );
    });

    it('rejects /booking-confirmation/not-a-uuid and //evil.com for CUSTOMER, falling back to / (CWB-119)', async () => {
      const customerToken = createMockJwt({ sub: 'cust-1', role: 'CUSTOMER' });
      const loginResponse = {
        success: true as const,
        message: 'Đăng nhập thành công',
        data: {
          accessToken: customerToken,
          tokenType: 'Bearer' as const,
          expiresIn: 3600,
          user: {
            id: 'cust-1',
            email: 'customer@example.com',
            fullName: 'Customer User',
            phoneNumber: null,
            role: 'CUSTOMER' as const,
            emailVerifiedAt: '2026-10-25T00:00:00.000Z',
          },
        },
      };

      vi.mocked(authApi.login).mockResolvedValueOnce(loginResponse);
      const first = renderComponent([
        { pathname: '/login', state: { from: '/booking-confirmation/not-a-uuid' } },
      ]);
      const user = userEvent.setup();
      fireEvent.change(screen.getByLabelText(/^Email/i), {
        target: { value: 'customer@example.com' },
      });
      fireEvent.change(screen.getByLabelText(/^Mật khẩu/i), {
        target: { value: 'ValidPassword123' },
      });
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Home Page')).toBeInTheDocument();
      expect(screen.getByTestId('location-probe')).toHaveTextContent(/^\/$/);
      first.unmount();

      localStorage.clear();
      vi.mocked(authApi.login).mockResolvedValueOnce(loginResponse);
      renderComponent([{ pathname: '/login', state: { from: '//evil.com' } }]);
      fireEvent.change(screen.getByLabelText(/^Email/i), {
        target: { value: 'customer@example.com' },
      });
      fireEvent.change(screen.getByLabelText(/^Mật khẩu/i), {
        target: { value: 'ValidPassword123' },
      });
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Home Page')).toBeInTheDocument();
      expect(screen.getByTestId('location-probe')).toHaveTextContent(/^\/$/);
    });

    it('redirects ADMIN to /admin/bookings?status=CONFIRMED&page=2 and /account?tab=password (CWB-119)', async () => {
      const adminToken = createMockJwt({ sub: 'admin-1', role: 'ADMIN' });
      const loginResponse = {
        success: true as const,
        message: 'Đăng nhập thành công',
        data: {
          accessToken: adminToken,
          tokenType: 'Bearer' as const,
          expiresIn: 3600,
          user: {
            id: 'admin-1',
            email: 'admin@cospace.vn',
            fullName: 'System Administrator',
            phoneNumber: null,
            role: 'ADMIN' as const,
            emailVerifiedAt: '2026-10-25T00:00:00.000Z',
          },
        },
      };

      vi.mocked(authApi.login).mockResolvedValueOnce(loginResponse);
      const first = renderComponent([
        { pathname: '/login', state: { from: '/admin/bookings?status=CONFIRMED&page=2' } },
      ]);
      const user = userEvent.setup();
      fireEvent.change(screen.getByLabelText(/^Email/i), {
        target: { value: 'admin@cospace.vn' },
      });
      fireEvent.change(screen.getByLabelText(/^Mật khẩu/i), {
        target: { value: 'AdminPassword123' },
      });
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Admin Bookings Page')).toBeInTheDocument();
      expect(screen.getByTestId('location-probe')).toHaveTextContent(
        '/admin/bookings?status=CONFIRMED&page=2',
      );
      first.unmount();

      localStorage.clear();
      vi.mocked(authApi.login).mockResolvedValueOnce(loginResponse);
      renderComponent([{ pathname: '/login', state: { from: '/account?tab=password' } }]);
      fireEvent.change(screen.getByLabelText(/^Email/i), {
        target: { value: 'admin@cospace.vn' },
      });
      fireEvent.change(screen.getByLabelText(/^Mật khẩu/i), {
        target: { value: 'AdminPassword123' },
      });
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Account Page')).toBeInTheDocument();
      expect(screen.getByTestId('location-probe')).toHaveTextContent('/account?tab=password');
    });

    it('falls back ADMIN deep-link to /admin when state.from is /bookings or /admin/../login (CWB-119)', async () => {
      const adminToken = createMockJwt({ sub: 'admin-1', role: 'ADMIN' });
      const loginResponse = {
        success: true as const,
        message: 'Đăng nhập thành công',
        data: {
          accessToken: adminToken,
          tokenType: 'Bearer' as const,
          expiresIn: 3600,
          user: {
            id: 'admin-1',
            email: 'admin@cospace.vn',
            fullName: 'System Administrator',
            phoneNumber: null,
            role: 'ADMIN' as const,
            emailVerifiedAt: '2026-10-25T00:00:00.000Z',
          },
        },
      };

      vi.mocked(authApi.login).mockResolvedValueOnce(loginResponse);
      const first = renderComponent([{ pathname: '/login', state: { from: '/bookings' } }]);
      const user = userEvent.setup();
      fireEvent.change(screen.getByLabelText(/^Email/i), {
        target: { value: 'admin@cospace.vn' },
      });
      fireEvent.change(screen.getByLabelText(/^Mật khẩu/i), {
        target: { value: 'AdminPassword123' },
      });
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Admin Page')).toBeInTheDocument();
      expect(screen.getByTestId('location-probe')).toHaveTextContent(/^\/admin$/);
      first.unmount();

      localStorage.clear();
      vi.mocked(authApi.login).mockResolvedValueOnce(loginResponse);
      renderComponent([{ pathname: '/login', state: { from: '/admin/../login' } }]);
      fireEvent.change(screen.getByLabelText(/^Email/i), {
        target: { value: 'admin@cospace.vn' },
      });
      fireEvent.change(screen.getByLabelText(/^Mật khẩu/i), {
        target: { value: 'AdminPassword123' },
      });
      await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

      expect(await screen.findByText('Mock Admin Page')).toBeInTheDocument();
      expect(screen.getByTestId('location-probe')).toHaveTextContent(/^\/admin$/);
    });
  });

  it('allows existing accounts with legacy weak passwords to log in without client-side strength blocking (CWB-106)', async () => {
    const token = createMockJwt({ sub: 'legacy-1', role: 'CUSTOMER' });
    vi.mocked(authApi.login).mockResolvedValueOnce({
      success: true,
      message: 'Đăng nhập thành công',
      data: {
        accessToken: token,
        tokenType: 'Bearer',
        expiresIn: 3600,
        user: {
          id: 'legacy-1',
          email: 'legacy@example.com',
          fullName: 'Legacy User',
          phoneNumber: null,
          role: 'CUSTOMER',
          emailVerifiedAt: '2026-10-25T00:00:00.000Z',
        },
      },
    });

    renderComponent();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/^Email/i), 'legacy@example.com');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), '12345678');
    await user.click(screen.getByRole('button', { name: /^Đăng nhập$/i }));

    expect(authApi.login).toHaveBeenCalledWith({
      email: 'legacy@example.com',
      password: '12345678',
    });
    expect(await screen.findByText('Mock Home Page')).toBeInTheDocument();
  });
});
