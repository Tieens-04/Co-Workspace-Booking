import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider } from '../context/AuthContext';
import { AdminRoute, AuthenticatedRoute, CustomerRoute } from '../components/RouteGuard';
import { useAuth } from '../hooks/useAuth';
import { TOKEN_STORAGE_KEY } from '../utils/token';
import { createMockJwt } from './test-utils';
import { apiClient } from '../services/api';

const TestAuthConsumer = () => {
  const { isAuthenticated, principal, token, sessionExpired, login, logout, clearLocalSession } =
    useAuth();

  return (
    <div>
      <div data-testid="auth-status">{isAuthenticated ? 'AUTHENTICATED' : 'UNAUTHENTICATED'}</div>
      <div data-testid="principal-id">{principal?.id || 'NONE'}</div>
      <div data-testid="principal-role">{principal?.role || 'NONE'}</div>
      <div data-testid="principal-fullname">{principal?.fullName || 'NONE'}</div>
      <div data-testid="token-value">{token || 'NONE'}</div>
      <div data-testid="session-expired">{sessionExpired ? 'EXPIRED' : 'ACTIVE'}</div>

      <button
        onClick={() =>
          login(createMockJwt({ sub: 'user-new', role: 'CUSTOMER' }), {
            id: 'user-new',
            email: 'new@example.com',
            fullName: 'New User',
            phoneNumber: null,
            role: 'CUSTOMER',
            emailVerifiedAt: '2026-10-25T00:00:00.000Z',
          })
        }
      >
        Trigger Login
      </button>

      <button onClick={() => logout('userAction')}>Trigger Logout</button>
      <button onClick={() => clearLocalSession()}>Trigger Clear Local Session</button>
      <button onClick={() => void apiClient.get('/protected').catch(() => undefined)}>
        Trigger Protected Request
      </button>
    </div>
  );
};

const LocationProbe = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as { from?: string; sessionExpired?: boolean } | null;
  return (
    <div>
      <div data-testid="current-path">{location.pathname + location.search}</div>
      <div data-testid="location-from">{state?.from ?? 'NONE'}</div>
      <div data-testid="location-session-expired">{state?.sessionExpired ? 'TRUE' : 'FALSE'}</div>
      <button type="button" onClick={() => navigate('/admin')}>
        Go Admin
      </button>
    </div>
  );
};

const renderAuthContext = (
  initialEntry: string | { pathname: string; search?: string; state?: unknown } = '/',
) =>
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthProvider>
        <TestAuthConsumer />
        <LocationProbe />
      </AuthProvider>
    </MemoryRouter>,
  );

describe('AuthContext', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('initializes as unauthenticated when localStorage is empty', () => {
    renderAuthContext();

    expect(screen.getByTestId('auth-status')).toHaveTextContent('UNAUTHENTICATED');
    expect(screen.getByTestId('principal-id')).toHaveTextContent('NONE');
    expect(screen.getByTestId('token-value')).toHaveTextContent('NONE');
  });

  it('restores valid session from localStorage on reload', () => {
    const validToken = createMockJwt({ sub: 'persisted-user', role: 'ADMIN' });
    localStorage.setItem(TOKEN_STORAGE_KEY, validToken);

    renderAuthContext();

    expect(screen.getByTestId('auth-status')).toHaveTextContent('AUTHENTICATED');
    expect(screen.getByTestId('principal-id')).toHaveTextContent('persisted-user');
    expect(screen.getByTestId('principal-role')).toHaveTextContent('ADMIN');
    expect(screen.getByTestId('token-value')).toHaveTextContent(validToken);
  });

  it('clears corrupted or malformed token on init', () => {
    localStorage.setItem(TOKEN_STORAGE_KEY, 'invalid.corrupted.token');

    renderAuthContext();

    expect(screen.getByTestId('auth-status')).toHaveTextContent('UNAUTHENTICATED');
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('clears expired token on init', () => {
    // Expired 100 seconds ago
    const expiredToken = createMockJwt({
      sub: 'expired-user',
      role: 'CUSTOMER',
      exp: Math.floor(Date.now() / 1000) - 100,
    });
    localStorage.setItem(TOKEN_STORAGE_KEY, expiredToken);

    renderAuthContext();

    expect(screen.getByTestId('auth-status')).toHaveTextContent('UNAUTHENTICATED');
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('login updates localStorage and state, logout clears them', async () => {
    const user = userEvent.setup();

    renderAuthContext();

    expect(screen.getByTestId('auth-status')).toHaveTextContent('UNAUTHENTICATED');

    await user.click(screen.getByText('Trigger Login'));

    expect(screen.getByTestId('auth-status')).toHaveTextContent('AUTHENTICATED');
    expect(screen.getByTestId('principal-id')).toHaveTextContent('user-new');
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).not.toBeNull();

    await user.click(screen.getByText('Trigger Logout'));

    expect(screen.getByTestId('auth-status')).toHaveTextContent('UNAUTHENTICATED');
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
  });

  it('synchronizes logout across tabs via storage event on protected routes without keeping from', () => {
    const validToken = createMockJwt({ sub: 'tab-user', role: 'CUSTOMER' });
    localStorage.setItem(TOKEN_STORAGE_KEY, validToken);

    renderAuthContext('/bookings?view=UPCOMING');

    expect(screen.getByTestId('auth-status')).toHaveTextContent('AUTHENTICATED');

    // Simulate another tab clearing the token
    act(() => {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: TOKEN_STORAGE_KEY,
          oldValue: validToken,
          newValue: null,
        }),
      );
    });

    expect(screen.getByTestId('auth-status')).toHaveTextContent('UNAUTHENTICATED');
    expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
    expect(screen.getByTestId('location-from')).toHaveTextContent('NONE');
    expect(screen.getByTestId('location-session-expired')).toHaveTextContent('FALSE');
  });

  it('clears local session silently on cross-tab logout when user is on a public route (CWB-119)', () => {
    const validToken = createMockJwt({ sub: 'tab-user', role: 'CUSTOMER' });
    localStorage.setItem(TOKEN_STORAGE_KEY, validToken);

    renderAuthContext('/reset-password');

    act(() => {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: TOKEN_STORAGE_KEY,
          oldValue: validToken,
          newValue: null,
        }),
      );
    });

    expect(screen.getByTestId('auth-status')).toHaveTextContent('UNAUTHENTICATED');
    expect(screen.getByTestId('session-expired')).toHaveTextContent('ACTIVE');
    expect(screen.getByTestId('current-path')).toHaveTextContent('/reset-password');
  });

  it('ignores a stale cross-tab logout event after a newer token has been stored', () => {
    const oldToken = createMockJwt({ sub: 'old-tab-user', role: 'CUSTOMER' });
    const newToken = createMockJwt({ sub: 'new-tab-user', role: 'ADMIN' });
    localStorage.setItem(TOKEN_STORAGE_KEY, oldToken);
    renderAuthContext();

    localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: TOKEN_STORAGE_KEY,
          oldValue: oldToken,
          newValue: null,
        }),
      );
    });

    expect(screen.getByTestId('current-path')).toHaveTextContent('/');
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBe(newToken);

    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: TOKEN_STORAGE_KEY,
          oldValue: null,
          newValue: newToken,
        }),
      );
    });

    expect(screen.getByTestId('principal-id')).toHaveTextContent('new-tab-user');
    expect(screen.getByTestId('principal-role')).toHaveTextContent('ADMIN');
  });

  it('does not redirect a guest when another tab removes an already absent token', () => {
    renderAuthContext('/register');

    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: TOKEN_STORAGE_KEY,
          oldValue: null,
          newValue: null,
        }),
      );
    });

    expect(screen.getByTestId('auth-status')).toHaveTextContent('UNAUTHENTICATED');
    expect(screen.getByTestId('current-path')).toHaveTextContent('/register');
  });

  it('redirects to login with sessionExpired and state.from after a non-/me protected API returns 401 on a public route', async () => {
    const token = createMockJwt({ sub: 'api-user', role: 'CUSTOMER' });
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
    const originalAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = async (config) => {
      if (config.url === '/me') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            message: 'OK',
            data: {
              id: 'api-user',
              email: 'api@example.com',
              fullName: 'API User',
              phoneNumber: null,
              role: 'CUSTOMER',
              emailVerifiedAt: '2026-10-25T00:00:00.000Z',
            },
          },
        };
      }
      return Promise.reject({
        response: {
          status: 401,
          statusText: 'Unauthorized',
          headers: {},
          data: { success: false, code: 'UNAUTHORIZED' },
        },
        config,
      });
    };

    try {
      renderAuthContext('/rooms/room-1?date=2026-11-20');
      const user = userEvent.setup();
      await user.click(screen.getByText('Trigger Protected Request'));

      await waitFor(() => {
        expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
      });
      expect(screen.getByTestId('session-expired')).toHaveTextContent('EXPIRED');
      expect(screen.getByTestId('location-session-expired')).toHaveTextContent('TRUE');
      expect(screen.getByTestId('location-from')).toHaveTextContent(
        '/rooms/room-1?date=2026-11-20',
      );
      expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    } finally {
      apiClient.defaults.adapter = originalAdapter;
    }
  });

  it.each([
    '/',
    '/rooms/room-1?capacity=4',
    '/verify-email',
    '/forgot-password',
    '/reset-password',
  ])(
    'silently clears local session without redirecting when GET /me returns 401 on public route %s (CWB-119)',
    async (publicPath) => {
      const token = createMockJwt({ sub: 'revoked-user', role: 'CUSTOMER' });
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
      const originalAdapter = apiClient.defaults.adapter;
      apiClient.defaults.adapter = async (config) =>
        Promise.reject({
          response: {
            status: 401,
            statusText: 'Unauthorized',
            headers: {},
            data: { success: false, code: 'UNAUTHORIZED' },
          },
          config,
        });

      try {
        renderAuthContext(publicPath);

        await waitFor(() => {
          expect(screen.getByTestId('auth-status')).toHaveTextContent('UNAUTHENTICATED');
        });
        expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
        expect(screen.getByTestId('session-expired')).toHaveTextContent('ACTIVE');
        expect(screen.getByTestId('current-path')).toHaveTextContent(publicPath);
      } finally {
        apiClient.defaults.adapter = originalAdapter;
      }
    },
  );

  it.each(['/bookings?view=UPCOMING', '/account', '/admin/bookings?page=2'])(
    'redirects to /login with sessionExpired and state.from when GET /me returns 401 on protected route %s (CWB-119)',
    async (protectedPath) => {
      const token = createMockJwt({ sub: 'revoked-user', role: 'CUSTOMER' });
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
      const originalAdapter = apiClient.defaults.adapter;
      apiClient.defaults.adapter = async (config) =>
        Promise.reject({
          response: {
            status: 401,
            statusText: 'Unauthorized',
            headers: {},
            data: { success: false, code: 'UNAUTHORIZED' },
          },
          config,
        });

      try {
        renderAuthContext(protectedPath);

        await waitFor(() => {
          expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
        });
        expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
        expect(screen.getByTestId('session-expired')).toHaveTextContent('EXPIRED');
        expect(screen.getByTestId('location-session-expired')).toHaveTextContent('TRUE');
        expect(screen.getByTestId('location-from')).toHaveTextContent(protectedPath);
      } finally {
        apiClient.defaults.adapter = originalAdapter;
      }
    },
  );

  it('automatically logs out and preserves state.from when token expires via timer on a protected route', () => {
    vi.useFakeTimers();

    // Expires in 5 seconds
    const expSeconds = Math.floor(Date.now() / 1000) + 5;
    const token = createMockJwt({ sub: 'timer-user', role: 'CUSTOMER', exp: expSeconds });
    localStorage.setItem(TOKEN_STORAGE_KEY, token);

    renderAuthContext('/bookings?view=UPCOMING');

    expect(screen.getByTestId('auth-status')).toHaveTextContent('AUTHENTICATED');

    // Fast-forward 6 seconds
    act(() => {
      vi.advanceTimersByTime(6000);
    });

    expect(screen.getByTestId('auth-status')).toHaveTextContent('UNAUTHENTICATED');
    expect(screen.getByTestId('session-expired')).toHaveTextContent('EXPIRED');
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
    expect(screen.getByTestId('location-from')).toHaveTextContent('/bookings?view=UPCOMING');
  });

  it('silently clears local session when token expires via timer on a public route (CWB-119)', () => {
    vi.useFakeTimers();

    const expSeconds = Math.floor(Date.now() / 1000) + 5;
    const token = createMockJwt({ sub: 'timer-user', role: 'CUSTOMER', exp: expSeconds });
    localStorage.setItem(TOKEN_STORAGE_KEY, token);

    renderAuthContext('/reset-password');

    act(() => {
      vi.advanceTimersByTime(6000);
    });

    expect(screen.getByTestId('auth-status')).toHaveTextContent('UNAUTHENTICATED');
    expect(screen.getByTestId('session-expired')).toHaveTextContent('ACTIVE');
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    expect(screen.getByTestId('current-path')).toHaveTextContent('/reset-password');
  });

  it('keeps a valid long-lived token active without overflowing the browser timer', () => {
    vi.useFakeTimers();
    const timeoutSpy = vi.spyOn(window, 'setTimeout');

    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    const token = createMockJwt({
      sub: 'long-session-user',
      role: 'CUSTOMER',
      exp: Math.floor((Date.now() + thirtyDaysMs) / 1000),
    });
    localStorage.setItem(TOKEN_STORAGE_KEY, token);

    renderAuthContext('/bookings');

    expect(timeoutSpy).toHaveBeenCalledWith(expect.any(Function), 2_147_483_647);

    act(() => {
      vi.advanceTimersByTime(1000);
    });

    expect(screen.getByTestId('auth-status')).toHaveTextContent('AUTHENTICATED');
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBe(token);

    act(() => {
      vi.advanceTimersByTime(2_147_483_647 - 1000);
    });
    expect(screen.getByTestId('auth-status')).toHaveTextContent('AUTHENTICATED');

    act(() => {
      vi.advanceTimersByTime(thirtyDaysMs - 2_147_483_647 + 1000);
    });
    expect(screen.getByTestId('auth-status')).toHaveTextContent('UNAUTHENTICATED');
    expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
  });

  it('clears state.from on explicit userAction logout and keeps path on clearLocalSession (CWB-119)', async () => {
    const validToken = createMockJwt({ sub: 'admin-1', role: 'ADMIN' });
    localStorage.setItem(TOKEN_STORAGE_KEY, validToken);

    const { unmount } = renderAuthContext('/admin/bookings?page=2');
    const user = userEvent.setup();

    await user.click(screen.getByText('Trigger Clear Local Session'));
    expect(screen.getByTestId('auth-status')).toHaveTextContent('UNAUTHENTICATED');
    expect(screen.getByTestId('current-path')).toHaveTextContent('/admin/bookings?page=2');
    expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
    unmount();

    localStorage.setItem(TOKEN_STORAGE_KEY, validToken);
    renderAuthContext('/admin/bookings?page=2');
    await user.click(screen.getByText('Trigger Logout'));
    expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
    expect(screen.getByTestId('location-from')).toHaveTextContent('NONE');
    expect(screen.getByTestId('location-session-expired')).toHaveTextContent('FALSE');
  });

  describe('Guarded Routes Synchronization (CWB-119 R02 Regression)', () => {
    const renderGuardedAuth = (initialEntry: string) =>
      render(
        <MemoryRouter initialEntries={[initialEntry]}>
          <AuthProvider>
            <Routes>
              <Route path="/" element={<div>Home Screen</div>} />
              <Route path="/login" element={<LocationProbe />} />
              <Route
                path="/bookings"
                element={
                  <CustomerRoute>
                    <TestAuthConsumer />
                  </CustomerRoute>
                }
              />
              <Route
                path="/account"
                element={
                  <AuthenticatedRoute>
                    <TestAuthConsumer />
                  </AuthenticatedRoute>
                }
              />
              <Route
                path="/admin/bookings"
                element={
                  <AdminRoute>
                    <TestAuthConsumer />
                  </AdminRoute>
                }
              />
            </Routes>
          </AuthProvider>
        </MemoryRouter>,
      );

    it('clears state.from on userAction logout and cross-tab storage removal inside CustomerRoute and AdminRoute', async () => {
      const customerToken = createMockJwt({ sub: 'cust-guard', role: 'CUSTOMER' });
      localStorage.setItem(TOKEN_STORAGE_KEY, customerToken);

      const user = userEvent.setup();
      const first = renderGuardedAuth('/bookings?view=UPCOMING');
      await user.click(screen.getByText('Trigger Logout'));

      await waitFor(() => {
        expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
      });
      expect(screen.getByTestId('location-from')).toHaveTextContent('NONE');
      expect(screen.getByTestId('location-session-expired')).toHaveTextContent('FALSE');
      first.unmount();

      const adminToken = createMockJwt({ sub: 'admin-guard', role: 'ADMIN' });
      localStorage.setItem(TOKEN_STORAGE_KEY, adminToken);
      renderGuardedAuth('/admin/bookings?page=2');

      act(() => {
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        window.dispatchEvent(
          new StorageEvent('storage', {
            key: TOKEN_STORAGE_KEY,
            oldValue: adminToken,
            newValue: null,
          }),
        );
      });

      await waitFor(() => {
        expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
      });
      expect(screen.getByTestId('location-from')).toHaveTextContent('NONE');
      expect(screen.getByTestId('location-session-expired')).toHaveTextContent('FALSE');
    });

    it('preserves both sessionExpired=true and state.from when GET /me 401 or exp timer fires inside CustomerRoute and AuthenticatedRoute', async () => {
      const customerToken = createMockJwt({ sub: 'cust-401', role: 'CUSTOMER' });
      localStorage.setItem(TOKEN_STORAGE_KEY, customerToken);
      const originalAdapter = apiClient.defaults.adapter;
      apiClient.defaults.adapter = async (config) =>
        Promise.reject({
          response: {
            status: 401,
            statusText: 'Unauthorized',
            headers: {},
            data: { success: false, code: 'UNAUTHORIZED' },
          },
          config,
        });

      try {
        const first = renderGuardedAuth('/bookings?view=UPCOMING');
        await waitFor(() => {
          expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
        });
        expect(screen.getByTestId('location-session-expired')).toHaveTextContent('TRUE');
        expect(screen.getByTestId('location-from')).toHaveTextContent('/bookings?view=UPCOMING');
        first.unmount();
      } finally {
        apiClient.defaults.adapter = originalAdapter;
      }

      vi.useFakeTimers();
      const expSeconds = Math.floor(Date.now() / 1000) + 5;
      const expiringToken = createMockJwt({
        sub: 'cust-timer',
        role: 'CUSTOMER',
        exp: expSeconds,
      });
      localStorage.setItem(TOKEN_STORAGE_KEY, expiringToken);

      renderGuardedAuth('/account?section=security');

      act(() => {
        vi.advanceTimersByTime(6000);
      });

      expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
      expect(screen.getByTestId('location-session-expired')).toHaveTextContent('TRUE');
      expect(screen.getByTestId('location-from')).toHaveTextContent('/account?section=security');
    });

    it('preserves existing state.from when already on /login and never leaks /verify-email?token into state.from on 401', async () => {
      const token = createMockJwt({ sub: 'cust-edge', role: 'CUSTOMER' });
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
      const originalAdapter = apiClient.defaults.adapter;
      apiClient.defaults.adapter = async (config) => {
        if (config.url === '/me') {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: {
                id: 'cust-edge',
                email: 'edge@example.com',
                fullName: 'Edge User',
                phoneNumber: null,
                role: 'CUSTOMER',
                emailVerifiedAt: '2026-10-25T00:00:00.000Z',
              },
            },
          };
        }
        return Promise.reject({
          response: {
            status: 401,
            statusText: 'Unauthorized',
            headers: {},
            data: { success: false, code: 'UNAUTHORIZED' },
          },
          config,
        });
      };

      const user = userEvent.setup();
      try {
        const loginMount = renderAuthContext({
          pathname: '/login',
          state: { from: '/bookings?view=UPCOMING' },
        });
        await user.click(screen.getByText('Trigger Protected Request'));
        await waitFor(() => {
          expect(screen.getByTestId('location-session-expired')).toHaveTextContent('TRUE');
        });
        expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
        expect(screen.getByTestId('location-from')).toHaveTextContent('/bookings?view=UPCOMING');
        loginMount.unmount();

        localStorage.setItem(TOKEN_STORAGE_KEY, token);
        renderAuthContext('/verify-email?token=secret-token-value');
        await user.click(screen.getByText('Trigger Protected Request'));
        await waitFor(() => {
          expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
        });
        expect(screen.getByTestId('location-session-expired')).toHaveTextContent('TRUE');
        expect(screen.getByTestId('location-from')).toHaveTextContent('NONE');
      } finally {
        apiClient.defaults.adapter = originalAdapter;
      }
    });
  });

  describe('Sliding session warning & activity renewal (CWB-102)', () => {
    it('shows warning dialog 5 minutes before expiry and extends session on click (fake timers)', async () => {
      vi.useFakeTimers();
      const nowSec = Math.floor(Date.now() / 1000);
      const initialToken = createMockJwt({
        sub: 'reception-1',
        role: 'ADMIN',
        iat: nowSec,
        exp: nowSec + 3600,
        sa: nowSec,
        mse: nowSec + 43200,
      });
      const renewedToken = createMockJwt({
        sub: 'reception-1',
        role: 'ADMIN',
        iat: nowSec + 3300,
        exp: nowSec + 6900,
        sa: nowSec,
        mse: nowSec + 43200,
      });

      localStorage.setItem(TOKEN_STORAGE_KEY, initialToken);
      let extendCalls = 0;
      const originalAdapter = apiClient.defaults.adapter;
      apiClient.defaults.adapter = async (config) => {
        if (config.url === '/me') {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: {
                id: 'reception-1',
                email: 'admin@example.com',
                fullName: 'Lễ tân',
                phoneNumber: null,
                role: 'ADMIN',
                emailVerifiedAt: '2026-10-25T00:00:00.000Z',
              },
            },
          };
        }
        if (config.url === '/auth/extend-session') {
          extendCalls += 1;
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: {
                accessToken: renewedToken,
                tokenType: 'Bearer',
                expiresIn: 3600,
              },
            },
          };
        }
        throw new Error(`Unexpected request: ${config.url}`);
      };

      try {
        renderAuthContext('/admin/bookings');

        // Flush initial /me promise without advancing past warning threshold
        await act(async () => {
          await Promise.resolve();
        });

        // 54 minutes elapsed (6 minutes remaining): dialog must not be visible yet
        act(() => {
          vi.advanceTimersByTime(54 * 60 * 1000);
        });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        // Advance 1 more minute (5 minutes remaining): warning dialog opens
        act(() => {
          vi.advanceTimersByTime(60 * 1000);
        });
        expect(
          screen.getByRole('dialog', { name: /Phiên đăng nhập sắp hết hạn/i }),
        ).toBeInTheDocument();
        expect(screen.getByTestId('session-extend-btn')).toBeInTheDocument();

        await act(async () => {
          const extendBtn = screen.getByTestId('session-extend-btn');
          fireEvent.pointerDown(extendBtn);
          extendBtn.click();
          await Promise.resolve();
          await Promise.resolve();
        });

        expect(extendCalls).toBe(1);
        expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBe(renewedToken);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      } finally {
        apiClient.defaults.adapter = originalAdapter;
      }
    });

    it('shows session-extend-error on pointerdown+click when extend-session returns 500, and does not silent-extend on dismiss or Escape', async () => {
      vi.useFakeTimers();
      const nowSec = Math.floor(Date.now() / 1000);
      const token = createMockJwt({
        sub: 'reception-err',
        role: 'ADMIN',
        iat: nowSec,
        exp: nowSec + 3600,
        sa: nowSec,
        mse: nowSec + 43200,
      });
      localStorage.setItem(TOKEN_STORAGE_KEY, token);

      let extendCalls = 0;
      const originalAdapter = apiClient.defaults.adapter;
      apiClient.defaults.adapter = async (config) => {
        if (config.url === '/me') {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: {
                id: 'reception-err',
                email: 'err@example.com',
                fullName: 'Lễ tân lỗi',
                phoneNumber: null,
                role: 'ADMIN',
                emailVerifiedAt: '2026-10-25T00:00:00.000Z',
              },
            },
          };
        }
        if (config.url === '/auth/extend-session') {
          extendCalls += 1;
          throw {
            isAxiosError: true,
            config,
            response: {
              status: 500,
              data: { success: false, code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ' },
            },
          };
        }
        throw new Error(`Unexpected request: ${config.url}`);
      };

      try {
        renderAuthContext('/admin/bookings');
        await act(async () => {
          await Promise.resolve();
        });

        act(() => {
          vi.advanceTimersByTime(55 * 60 * 1000);
        });
        expect(screen.getByTestId('session-expiry-dialog')).toBeInTheDocument();

        // Pointerdown + click on "Tiếp tục phiên" must show error (not swallowed as silent activity)
        await act(async () => {
          const extendBtn = screen.getByTestId('session-extend-btn');
          fireEvent.pointerDown(extendBtn);
          extendBtn.click();
          await Promise.resolve();
          await Promise.resolve();
        });
        expect(extendCalls).toBe(1);
        expect(screen.getByTestId('session-extend-error')).toHaveTextContent('Lỗi máy chủ');

        // Pointerdown + click on "Để sau" must not trigger silent extend
        await act(async () => {
          const dismissBtn = screen.getByTestId('session-dismiss-btn');
          fireEvent.pointerDown(dismissBtn);
          dismissBtn.click();
          await Promise.resolve();
        });
        expect(extendCalls).toBe(1);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        // Subsequent keydown / Escape after dismissal must also not trigger silent extend
        act(() => {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        });
        expect(extendCalls).toBe(1);
      } finally {
        apiClient.defaults.adapter = originalAdapter;
      }
    });

    it('keeps valid token and switches to max-lifetime dialog on 401 SESSION_MAX_LIFETIME_EXCEEDED', async () => {
      vi.useFakeTimers();
      const nowSec = Math.floor(Date.now() / 1000);
      const token = createMockJwt({
        sub: 'cust-cap',
        role: 'CUSTOMER',
        iat: nowSec,
        exp: nowSec + 3600,
        sa: nowSec,
        mse: nowSec + 43200,
      });
      localStorage.setItem(TOKEN_STORAGE_KEY, token);

      const originalAdapter = apiClient.defaults.adapter;
      apiClient.defaults.adapter = async (config) => {
        if (config.url === '/me') {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: {
                id: 'cust-cap',
                email: 'cap@example.com',
                fullName: 'Cap User',
                phoneNumber: null,
                role: 'CUSTOMER',
                emailVerifiedAt: '2026-10-25T00:00:00.000Z',
              },
            },
          };
        }
        if (config.url === '/auth/extend-session') {
          return Promise.reject({
            isAxiosError: true,
            config,
            response: {
              status: 401,
              data: {
                success: false,
                code: 'SESSION_MAX_LIFETIME_EXCEEDED',
                message: 'Phiên làm việc đã đạt thời gian tối đa.',
              },
            },
          });
        }
        throw new Error(`Unexpected request: ${config.url}`);
      };

      try {
        renderAuthContext('/bookings');
        await act(async () => {
          await Promise.resolve();
        });

        act(() => {
          vi.advanceTimersByTime(55 * 60 * 1000);
        });
        expect(screen.getByTestId('session-extend-btn')).toBeInTheDocument();

        await act(async () => {
          screen.getByTestId('session-extend-btn').click();
          await Promise.resolve();
          await Promise.resolve();
        });

        expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBe(token);
        expect(screen.getByTestId('current-path')).toHaveTextContent('/bookings');
        expect(
          screen.getByRole('dialog', { name: /Phiên làm việc sắp đạt giới hạn tối đa/i }),
        ).toBeInTheDocument();
        expect(screen.queryByTestId('session-extend-btn')).not.toBeInTheDocument();
      } finally {
        apiClient.defaults.adapter = originalAdapter;
      }
    });

    it('silently clears local session on /rooms when silent extend-session receives 401 UNAUTHORIZED', async () => {
      vi.useFakeTimers();
      const nowSec = Math.floor(Date.now() / 1000);
      const token = createMockJwt({
        sub: 'cust-public',
        role: 'CUSTOMER',
        iat: nowSec,
        exp: nowSec + 3600,
        sa: nowSec,
        mse: nowSec + 43200,
      });
      localStorage.setItem(TOKEN_STORAGE_KEY, token);

      const originalAdapter = apiClient.defaults.adapter;
      apiClient.defaults.adapter = async (config) => {
        if (config.url === '/me') {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: {
                id: 'cust-public',
                email: 'public@example.com',
                fullName: 'Public User',
                phoneNumber: null,
                role: 'CUSTOMER',
                emailVerifiedAt: '2026-10-25T00:00:00.000Z',
              },
            },
          };
        }
        if (config.url === '/auth/extend-session') {
          return Promise.reject({
            isAxiosError: true,
            config,
            response: {
              status: 401,
              data: { success: false, code: 'UNAUTHORIZED', message: 'Token hết hạn' },
            },
          });
        }
        throw new Error(`Unexpected request: ${config.url}`);
      };

      try {
        renderAuthContext('/rooms');
        await act(async () => {
          await Promise.resolve();
        });

        await act(async () => {
          vi.advanceTimersByTime(50 * 60 * 1000);
          window.dispatchEvent(new Event('keydown'));
          await Promise.resolve();
          await Promise.resolve();
        });

        expect(screen.getByTestId('current-path')).toHaveTextContent('/rooms');
        expect(screen.getByTestId('auth-status')).toHaveTextContent('UNAUTHENTICATED');
        expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBeNull();
      } finally {
        apiClient.defaults.adapter = originalAdapter;
      }
    });

    it('preserves principal profile on cross-tab StorageEvent renewal without refetching GET /me', async () => {
      const nowSec = Math.floor(Date.now() / 1000);
      const initialToken = createMockJwt({
        sub: 'tab-user',
        role: 'ADMIN',
        iat: nowSec,
        exp: nowSec + 3600,
      });
      const renewedToken = createMockJwt({
        sub: 'tab-user',
        role: 'ADMIN',
        iat: nowSec + 2800,
        exp: nowSec + 6400,
      });
      localStorage.setItem(TOKEN_STORAGE_KEY, initialToken);

      let meCalls = 0;
      const originalAdapter = apiClient.defaults.adapter;
      apiClient.defaults.adapter = async (config) => {
        if (config.url === '/me') {
          meCalls += 1;
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: {
                id: 'tab-user',
                email: 'tab@example.com',
                fullName: 'Nhân viên Tab A',
                phoneNumber: null,
                role: 'ADMIN',
                emailVerifiedAt: '2026-10-25T00:00:00.000Z',
              },
            },
          };
        }
        throw new Error(`Unexpected request: ${config.url}`);
      };

      try {
        renderAuthContext('/admin');
        await waitFor(() => {
          expect(screen.getByTestId('principal-fullname')).toHaveTextContent('Nhân viên Tab A');
        });
        expect(meCalls).toBe(1);

        act(() => {
          localStorage.setItem(TOKEN_STORAGE_KEY, renewedToken);
          window.dispatchEvent(
            new StorageEvent('storage', {
              key: TOKEN_STORAGE_KEY,
              oldValue: initialToken,
              newValue: renewedToken,
            }),
          );
        });

        expect(screen.getByTestId('token-value')).toHaveTextContent(renewedToken);
        expect(screen.getByTestId('principal-fullname')).toHaveTextContent('Nhân viên Tab A');
        expect(meCalls).toBe(1);
      } finally {
        apiClient.defaults.adapter = originalAdapter;
      }
    });

    it('opens warning dialog when navigating from /verify-email to /admin inside final 5 minutes', async () => {
      vi.useFakeTimers();
      const nowSec = Math.floor(Date.now() / 1000);
      const token = createMockJwt({
        sub: 'admin-nav',
        role: 'ADMIN',
        iat: nowSec,
        exp: nowSec + 3600,
        sa: nowSec,
        mse: nowSec + 43200,
      });
      localStorage.setItem(TOKEN_STORAGE_KEY, token);

      const originalAdapter = apiClient.defaults.adapter;
      apiClient.defaults.adapter = async (config) => {
        if (config.url === '/me') {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: {
                id: 'admin-nav',
                email: 'nav@example.com',
                fullName: 'Admin Nav',
                phoneNumber: null,
                role: 'ADMIN',
                emailVerifiedAt: '2026-10-25T00:00:00.000Z',
              },
            },
          };
        }
        throw new Error(`Unexpected request: ${config.url}`);
      };

      try {
        renderAuthContext('/verify-email');
        await act(async () => {
          await Promise.resolve();
        });

        act(() => {
          vi.advanceTimersByTime(56 * 60 * 1000);
        });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

        act(() => {
          screen.getByRole('button', { name: 'Go Admin' }).click();
        });
        expect(screen.getByTestId('current-path')).toHaveTextContent('/admin');
        expect(
          screen.getByRole('dialog', { name: /Phiên đăng nhập sắp hết hạn/i }),
        ).toBeInTheDocument();
      } finally {
        apiClient.defaults.adapter = originalAdapter;
      }
    });

    it('silently extends session on user activity inside the 15-minute renewal window', async () => {
      vi.useFakeTimers();
      const nowSec = Math.floor(Date.now() / 1000);
      const initialToken = createMockJwt({
        sub: 'reception-2',
        role: 'ADMIN',
        iat: nowSec,
        exp: nowSec + 3600,
        sa: nowSec,
        mse: nowSec + 43200,
      });
      const renewedToken = createMockJwt({
        sub: 'reception-2',
        role: 'ADMIN',
        iat: nowSec + 2800,
        exp: nowSec + 6400,
        sa: nowSec,
        mse: nowSec + 43200,
      });

      localStorage.setItem(TOKEN_STORAGE_KEY, initialToken);
      let extendCalls = 0;
      const originalAdapter = apiClient.defaults.adapter;
      apiClient.defaults.adapter = async (config) => {
        if (config.url === '/me') {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: {
                id: 'reception-2',
                email: 'admin2@example.com',
                fullName: 'Lễ tân 2',
                phoneNumber: null,
                role: 'ADMIN',
                emailVerifiedAt: '2026-10-25T00:00:00.000Z',
              },
            },
          };
        }
        if (config.url === '/auth/extend-session') {
          extendCalls += 1;
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: {
                accessToken: renewedToken,
                tokenType: 'Bearer',
                expiresIn: 3600,
              },
            },
          };
        }
        throw new Error(`Unexpected request: ${config.url}`);
      };

      try {
        renderAuthContext('/admin/bookings');
        await act(async () => {
          await Promise.resolve();
        });

        // Early activity (30m remaining): should NOT extend yet
        act(() => {
          vi.advanceTimersByTime(30 * 60 * 1000);
          window.dispatchEvent(new Event('keydown'));
        });
        expect(extendCalls).toBe(0);

        // Activity inside 15-minute window (10m remaining): silently extends
        await act(async () => {
          vi.advanceTimersByTime(20 * 60 * 1000);
          window.dispatchEvent(new Event('keydown'));
          await Promise.resolve();
          await Promise.resolve();
        });

        expect(extendCalls).toBe(1);
        expect(localStorage.getItem(TOKEN_STORAGE_KEY)).toBe(renewedToken);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      } finally {
        apiClient.defaults.adapter = originalAdapter;
      }
    });

    it('shows max-lifetime mode without extend button when mse equals exp and preserves state.from on /rooms/:id expiry and relogin', async () => {
      vi.useFakeTimers();
      const nowSec = Math.floor(Date.now() / 1000);
      const maxCappedToken = createMockJwt({
        sub: 'cust-room',
        role: 'CUSTOMER',
        iat: nowSec,
        exp: nowSec + 3600,
        sa: nowSec - 39600,
        mse: nowSec + 3600,
      });
      localStorage.setItem(TOKEN_STORAGE_KEY, maxCappedToken);

      const originalAdapter = apiClient.defaults.adapter;
      apiClient.defaults.adapter = async (config) => {
        if (config.url === '/me') {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: {
                id: 'cust-room',
                email: 'room@example.com',
                fullName: 'Room Customer',
                phoneNumber: null,
                role: 'CUSTOMER',
                emailVerifiedAt: '2026-10-25T00:00:00.000Z',
              },
            },
          };
        }
        throw new Error(`Unexpected request: ${config.url}`);
      };

      try {
        renderAuthContext('/rooms/room-1?date=2026-11-29');
        await act(async () => {
          await Promise.resolve();
        });

        act(() => {
          vi.advanceTimersByTime(55 * 60 * 1000);
        });

        expect(
          screen.getByRole('dialog', { name: /Phiên làm việc sắp đạt giới hạn tối đa/i }),
        ).toBeInTheDocument();
        expect(screen.queryByTestId('session-extend-btn')).not.toBeInTheDocument();
        expect(screen.getByTestId('session-max-ack-btn')).toBeInTheDocument();

        // Advance past final 5 minutes: /rooms/:id redirects to /login with state.from
        act(() => {
          vi.advanceTimersByTime(5 * 60 * 1000 + 1000);
        });

        expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
        expect(screen.getByTestId('location-session-expired')).toHaveTextContent('TRUE');
        expect(screen.getByTestId('location-from')).toHaveTextContent(
          '/rooms/room-1?date=2026-11-29',
        );
      } finally {
        apiClient.defaults.adapter = originalAdapter;
      }
    });

    it('preserves state.from when clicking "Đăng nhập lại ngay" in max-lifetime mode', async () => {
      vi.useFakeTimers();
      const nowSec = Math.floor(Date.now() / 1000);
      const maxCappedToken = createMockJwt({
        sub: 'cust-relogin',
        role: 'CUSTOMER',
        iat: nowSec,
        exp: nowSec + 3600,
        sa: nowSec - 39600,
        mse: nowSec + 3600,
      });
      localStorage.setItem(TOKEN_STORAGE_KEY, maxCappedToken);

      const originalAdapter = apiClient.defaults.adapter;
      apiClient.defaults.adapter = async (config) => {
        if (config.url === '/me') {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              message: 'OK',
              data: {
                id: 'cust-relogin',
                email: 'relogin@example.com',
                fullName: 'Relogin Customer',
                phoneNumber: null,
                role: 'CUSTOMER',
                emailVerifiedAt: '2026-10-25T00:00:00.000Z',
              },
            },
          };
        }
        throw new Error(`Unexpected request: ${config.url}`);
      };

      try {
        renderAuthContext('/rooms/room-2?date=2026-11-30');
        await act(async () => {
          await Promise.resolve();
        });
        act(() => {
          vi.advanceTimersByTime(55 * 60 * 1000);
        });
        act(() => {
          screen.getByTestId('session-relogin-btn').click();
        });
        expect(screen.getByTestId('current-path')).toHaveTextContent('/login');
        expect(screen.getByTestId('location-from')).toHaveTextContent(
          '/rooms/room-2?date=2026-11-30',
        );
      } finally {
        apiClient.defaults.adapter = originalAdapter;
      }
    });
  });
});
