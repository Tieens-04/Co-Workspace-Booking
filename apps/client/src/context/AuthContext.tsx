import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axios from 'axios';
import { setUnauthorizedHandler } from '../services/api';
import { authApi } from '../services/auth.api';
import { meApi } from '../services/me.api';
import { AuthPrincipal, JwtPayload, SafeUser } from '../types/auth';
import {
  getLoginRedirectFrom,
  isAuthFlowPathname,
  isLoginPathname,
  isProtectedPathname,
  shouldRedirectOnTimerExpiry,
} from '../utils/authRedirect';
import {
  decodeJwt,
  getStoredToken,
  getValidPrincipalFromToken,
  isTokenExpired,
  removeStoredToken,
  setStoredToken,
  TOKEN_STORAGE_KEY,
} from '../utils/token';
import { sanitizeHistoryState } from '../utils/history';
import { SessionExpiryDialog } from '../components/auth/SessionExpiryDialog';
import { AuthContext, AuthContextType } from './auth-context-base';

const MAX_TIMER_DELAY_MS = 2_147_483_647;
const WARNING_LEAD_MS = 5 * 60 * 1000;
const ACTIVITY_RENEW_WINDOW_MS = 15 * 60 * 1000;
const ACTIVITY_RETRY_COOLDOWN_MS = 60 * 1000;

function getTokenTiming(payload: JwtPayload) {
  const lifetimeMs =
    payload.iat !== undefined && payload.exp > payload.iat
      ? (payload.exp - payload.iat) * 1000
      : 60 * 60 * 1000;
  return {
    warningLeadMs: Math.min(WARNING_LEAD_MS, Math.floor(lifetimeMs / 3)),
    activityWindowMs: Math.min(ACTIVITY_RENEW_WINDOW_MS, Math.floor(lifetimeMs / 2)),
    canExtend: payload.mse === undefined || payload.mse > payload.exp,
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const locationRef = useRef(location);
  locationRef.current = location;

  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [principal, setPrincipal] = useState<AuthPrincipal | null>(() => {
    const initialToken = getStoredToken();
    return getValidPrincipalFromToken(initialToken);
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
  const [pendingLoginRedirectKey, setPendingLoginRedirectKey] = useState<string | null>(null);
  const [warningOpen, setWarningOpen] = useState<boolean>(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [isExtending, setIsExtending] = useState<boolean>(false);
  const [extendError, setExtendError] = useState<string | null>(null);
  const [maxCappedToken, setMaxCappedToken] = useState<string | null>(null);

  const tokenRef = useRef<string | null>(token);
  tokenRef.current = token;
  const dismissedTokenRef = useRef<string | null>(null);
  const extendPromiseRef = useRef<Promise<boolean> | null>(null);
  const interactiveExtendRef = useRef<boolean>(false);
  const lastSilentFailAtRef = useRef<number>(0);

  const activePayload = useMemo(() => (token ? decodeJwt(token) : null), [token]);
  const canExtendCurrentSession = Boolean(
    activePayload && maxCappedToken !== token && getTokenTiming(activePayload).canExtend,
  );
  const isDialogOpen = Boolean(
    token && principal && warningOpen && !isAuthFlowPathname(location.pathname),
  );
  const warningOpenRef = useRef<boolean>(false);
  warningOpenRef.current = isDialogOpen;

  const isRedirectingToLogin =
    pendingLoginRedirectKey !== null &&
    !isLoginPathname(location.pathname) &&
    location.key === pendingLoginRedirectKey;

  const clearSessionExpiredNotice = useCallback(() => {
    setSessionExpired(false);
  }, []);

  const clearLocalSession = useCallback(() => {
    removeStoredToken();
    setToken(null);
    setPrincipal(null);
    setSessionExpired(false);
    setPendingLoginRedirectKey(null);
    setWarningOpen(false);
    setExtendError(null);
    setMaxCappedToken(null);
    dismissedTokenRef.current = null;
    lastSilentFailAtRef.current = 0;
  }, []);

  const redirectForExpiredSession = useCallback(() => {
    const currentLocation = locationRef.current;
    const from = getLoginRedirectFrom(currentLocation);
    sanitizeHistoryState();
    removeStoredToken();
    setToken(null);
    setPrincipal(null);
    setSessionExpired(true);
    setWarningOpen(false);
    setExtendError(null);
    setMaxCappedToken(null);
    dismissedTokenRef.current = null;
    lastSilentFailAtRef.current = 0;
    setPendingLoginRedirectKey(
      isLoginPathname(currentLocation.pathname) ? null : currentLocation.key,
    );
    navigate('/login', {
      replace: true,
      state: from ? { sessionExpired: true, from } : { sessionExpired: true },
    });
  }, [navigate]);

  const logout = useCallback(
    (reason: 'sessionExpired' | 'userAction' = 'userAction') => {
      if (reason === 'sessionExpired') {
        redirectForExpiredSession();
        return;
      }
      const currentLocation = locationRef.current;
      sanitizeHistoryState();
      clearLocalSession();
      setPendingLoginRedirectKey(
        isLoginPathname(currentLocation.pathname) ? null : currentLocation.key,
      );
      navigate('/login', { replace: true });
    },
    [clearLocalSession, navigate, redirectForExpiredSession],
  );

  const invalidatePassiveSession = useCallback(() => {
    if (isProtectedPathname(locationRef.current.pathname)) {
      redirectForExpiredSession();
    } else {
      clearLocalSession();
    }
  }, [clearLocalSession, redirectForExpiredSession]);

  const handleTimerExpiry = useCallback(() => {
    if (shouldRedirectOnTimerExpiry(locationRef.current.pathname)) {
      redirectForExpiredSession();
    } else {
      clearLocalSession();
    }
  }, [clearLocalSession, redirectForExpiredSession]);

  const extendSessionInternal = useCallback((options: { silent: boolean }): Promise<boolean> => {
    if (extendPromiseRef.current) {
      if (!options.silent) {
        interactiveExtendRef.current = true;
        setIsExtending(true);
        setExtendError(null);
      }
      return extendPromiseRef.current;
    }
    const requestToken = tokenRef.current;
    if (!requestToken) return Promise.resolve(false);

    interactiveExtendRef.current = !options.silent;
    if (!options.silent) {
      setIsExtending(true);
      setExtendError(null);
    }

    let promise!: Promise<boolean>;
    promise = (async () => {
      try {
        const res = await authApi.extendSession({ silent: options.silent });
        // Discard stale response if user switched account or logged out while request was in flight.
        if (getStoredToken() !== requestToken) return false;
        const nextToken = res.data.accessToken;
        const decodedNext = decodeJwt(nextToken);
        const validPrincipal =
          decodedNext && !isTokenExpired(decodedNext)
            ? { id: decodedNext.sub, role: decodedNext.role }
            : null;
        if (!validPrincipal || !setStoredToken(nextToken)) {
          if (interactiveExtendRef.current) {
            setExtendError('Không thể lưu phiên mới trên trình duyệt. Vui lòng thử lại.');
          }
          return false;
        }
        dismissedTokenRef.current = null;
        lastSilentFailAtRef.current = 0;
        setMaxCappedToken(null);
        setToken(nextToken);
        setPrincipal((current) =>
          current && current.id === validPrincipal.id
            ? { ...current, role: validPrincipal.role }
            : validPrincipal,
        );
        setSessionExpired(false);
        setWarningOpen(false);
        setExtendError(null);
        return true;
      } catch (err: unknown) {
        if (getStoredToken() !== requestToken) return false;
        if (axios.isAxiosError(err) && err.response?.status === 401) {
          const code = (err.response.data as { code?: unknown } | undefined)?.code;
          if (code === 'SESSION_MAX_LIFETIME_EXCEEDED') {
            setMaxCappedToken(requestToken);
            setExtendError(null);
          }
          return false;
        }
        if (!interactiveExtendRef.current) {
          lastSilentFailAtRef.current = Date.now();
          return false;
        }
        const serverMessage = axios.isAxiosError(err)
          ? (err.response?.data as { message?: string } | undefined)?.message
          : undefined;
        setExtendError(serverMessage || 'Không thể gia hạn phiên lúc này. Vui lòng thử lại.');
        return false;
      } finally {
        if (extendPromiseRef.current === promise) {
          const wasInteractive = interactiveExtendRef.current;
          extendPromiseRef.current = null;
          interactiveExtendRef.current = false;
          if (wasInteractive) {
            setIsExtending(false);
          }
        }
      }
    })();

    extendPromiseRef.current = promise;
    return promise;
  }, []);

  const extendSession = useCallback(
    () => extendSessionInternal({ silent: false }),
    [extendSessionInternal],
  );

  const login = useCallback((accessToken: string, user: SafeUser) => {
    if (!setStoredToken(accessToken)) {
      removeStoredToken();
      setToken(null);
      setPrincipal(null);
      return false;
    }

    dismissedTokenRef.current = null;
    lastSilentFailAtRef.current = 0;
    setMaxCappedToken(null);
    setToken(accessToken);
    setPrincipal({
      id: user.id,
      role: user.role,
      email: user.email,
      fullName: user.fullName,
      emailVerifiedAt: user.emailVerifiedAt,
    });
    setSessionExpired(false);
    setPendingLoginRedirectKey(null);
    return true;
  }, []);

  // Validate initial token state
  useEffect(() => {
    const currentStored = getStoredToken();
    if (currentStored) {
      const validPrincipal = getValidPrincipalFromToken(currentStored);
      if (validPrincipal) {
        setToken(currentStored);
        setPrincipal(validPrincipal);
      } else {
        removeStoredToken();
        setToken(null);
        setPrincipal(null);
      }
    } else {
      setToken(null);
      setPrincipal(null);
    }
    setIsLoading(false);
  }, []);

  // Connect unauthorized handler from Axios interceptor
  useEffect(() => {
    setUnauthorizedHandler((_reason, context) => {
      if (context.isMeRequest) {
        invalidatePassiveSession();
        return;
      }
      if (context.isSilentExtend && !interactiveExtendRef.current) {
        handleTimerExpiry();
        return;
      }
      redirectForExpiredSession();
    });
    return () => {
      setUnauthorizedHandler(null);
    };
  }, [handleTimerExpiry, invalidatePassiveSession, redirectForExpiredSession]);

  // Handle cross-tab synchronization
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === TOKEN_STORAGE_KEY) {
        // Ignore an older queued event if storage already contains a newer session value.
        if (getStoredToken() !== event.newValue) return;

        const currentToken = tokenRef.current;
        if (!event.newValue) {
          // Token removed in another tab
          if (currentToken) {
            if (isProtectedPathname(locationRef.current.pathname)) {
              logout('userAction');
            } else {
              clearLocalSession();
            }
          }
        } else {
          // Token updated in another tab
          const validPrincipal = getValidPrincipalFromToken(event.newValue);
          if (validPrincipal) {
            dismissedTokenRef.current = null;
            lastSilentFailAtRef.current = 0;
            setMaxCappedToken(null);
            setToken(event.newValue);
            setPrincipal((current) =>
              current && current.id === validPrincipal.id
                ? { ...current, role: validPrincipal.role }
                : validPrincipal,
            );
            setSessionExpired(false);
          } else if (currentToken) {
            invalidatePassiveSession();
          } else {
            removeStoredToken();
            setToken(null);
            setPrincipal(null);
          }
        }
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('storage', handleStorage);
    };
  }, [logout, clearLocalSession, invalidatePassiveSession]);

  // Auto-logout and warning timers when token approaches or reaches expiry
  useEffect(() => {
    if (!token) {
      setWarningOpen(false);
      setExtendError(null);
      return;
    }

    let expiryTimerId: number | undefined;
    let warningTimerId: number | undefined;
    let cancelled = false;

    if (!activePayload) {
      handleTimerExpiry();
      return;
    }

    const { warningLeadMs } = getTokenTiming(activePayload);

    const scheduleExpiryCheck = () => {
      if (cancelled || getStoredToken() !== token) return;

      const remainingMs = activePayload.exp * 1000 - Date.now();
      if (remainingMs <= 0) {
        setWarningOpen(false);
        handleTimerExpiry();
        return;
      }

      expiryTimerId = window.setTimeout(
        scheduleExpiryCheck,
        Math.min(remainingMs, MAX_TIMER_DELAY_MS),
      );
    };

    const scheduleWarningCheck = () => {
      if (cancelled || getStoredToken() !== token) return;
      if (dismissedTokenRef.current === token) return;

      const remainingMs = activePayload.exp * 1000 - Date.now();
      if (remainingMs <= 0) return;

      const timeUntilWarningMs = remainingMs - warningLeadMs;
      if (timeUntilWarningMs <= 0) {
        setRemainingSeconds(Math.ceil(remainingMs / 1000));
        setWarningOpen(true);
        return;
      }

      warningTimerId = window.setTimeout(
        scheduleWarningCheck,
        Math.min(timeUntilWarningMs, MAX_TIMER_DELAY_MS),
      );
    };

    setWarningOpen(false);
    setExtendError(null);
    scheduleExpiryCheck();
    scheduleWarningCheck();

    return () => {
      cancelled = true;
      if (expiryTimerId !== undefined) window.clearTimeout(expiryTimerId);
      if (warningTimerId !== undefined) window.clearTimeout(warningTimerId);
    };
  }, [token, activePayload, handleTimerExpiry]);

  // Live 1-second countdown only while the warning dialog is open
  useEffect(() => {
    if (!isDialogOpen || !activePayload) return;

    const syncRemaining = () => {
      setRemainingSeconds(Math.max(0, Math.ceil((activePayload.exp * 1000 - Date.now()) / 1000)));
    };
    syncRemaining();
    const intervalId = window.setInterval(syncRemaining, 1000);
    return () => window.clearInterval(intervalId);
  }, [isDialogOpen, activePayload]);

  // Activity-assisted silent renewal when user is active near the end of an extendable window
  useEffect(() => {
    if (!token || !activePayload || !canExtendCurrentSession) return;
    const { activityWindowMs } = getTokenTiming(activePayload);

    const handleActivity = () => {
      if (document.visibilityState === 'hidden') return;
      if (warningOpenRef.current || dismissedTokenRef.current === token) return;
      if (isAuthFlowPathname(locationRef.current.pathname)) return;
      if (getStoredToken() !== token) return;
      if (extendPromiseRef.current) return;
      if (Date.now() - lastSilentFailAtRef.current < ACTIVITY_RETRY_COOLDOWN_MS) return;

      const remainingMs = activePayload.exp * 1000 - Date.now();
      if (remainingMs > 0 && remainingMs <= activityWindowMs) {
        void extendSessionInternal({ silent: true });
      }
    };

    const events = ['pointerdown', 'keydown', 'input', 'submit'] as const;
    events.forEach((evt) => window.addEventListener(evt, handleActivity, { passive: true }));
    return () => {
      events.forEach((evt) => window.removeEventListener(evt, handleActivity));
    };
  }, [token, activePayload, canExtendCurrentSession, extendSessionInternal]);

  const applyProfile = useCallback((user: SafeUser) => {
    // Only merge display fields into the matching session; id/role always come from the token.
    setPrincipal((current) =>
      current && current.id === user.id
        ? {
            ...current,
            email: user.email,
            fullName: user.fullName,
            emailVerifiedAt: user.emailVerifiedAt,
          }
        : current,
    );
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!token) return;
    try {
      const res = await meApi.getMe();
      applyProfile(res.data);
    } catch {
      // Display-only enrichment: 401 is handled by the interceptor, other errors keep the fallback.
    }
  }, [token, applyProfile]);

  // A restored token only carries id/role; load name/email/verification from the API for this session.
  const principalId = principal?.id;
  const needsProfile = Boolean(
    token && principal && (!principal.fullName || principal.emailVerifiedAt === undefined),
  );
  useEffect(() => {
    if (!needsProfile || !principalId) return;
    const controller = new AbortController();
    meApi
      .getMe(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted && res.data.id === principalId) applyProfile(res.data);
      })
      .catch(() => {
        // Display-only enrichment: 401 is handled by the interceptor, other errors keep the fallback.
      });
    return () => controller.abort();
  }, [needsProfile, principalId, token, applyProfile]);

  const handleDismissWarning = useCallback(() => {
    dismissedTokenRef.current = tokenRef.current;
    setWarningOpen(false);
    setExtendError(null);
  }, []);

  const handleReloginNow = useCallback(() => {
    const currentLocation = locationRef.current;
    const from = getLoginRedirectFrom(currentLocation);
    sanitizeHistoryState();
    clearLocalSession();
    setPendingLoginRedirectKey(
      isLoginPathname(currentLocation.pathname) ? null : currentLocation.key,
    );
    navigate('/login', {
      replace: true,
      state: from ? { from } : undefined,
    });
  }, [clearLocalSession, navigate]);

  const value = useMemo<AuthContextType>(
    () => ({
      token,
      principal,
      isAuthenticated: Boolean(token && principal),
      isLoading,
      isRedirectingToLogin,
      sessionExpired,
      clearSessionExpiredNotice,
      login,
      applyProfile,
      refreshProfile,
      clearLocalSession,
      logout,
    }),
    [
      token,
      principal,
      isLoading,
      isRedirectingToLogin,
      sessionExpired,
      clearSessionExpiredNotice,
      login,
      applyProfile,
      refreshProfile,
      clearLocalSession,
      logout,
    ],
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      <SessionExpiryDialog
        open={isDialogOpen}
        remainingSeconds={remainingSeconds}
        canExtend={canExtendCurrentSession}
        isExtending={isExtending}
        error={extendError}
        onExtend={() => void extendSession()}
        onDismiss={handleDismissWarning}
        onRelogin={handleReloginNow}
      />
    </AuthContext.Provider>
  );
};
