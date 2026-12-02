import { lazy } from 'react';
import { BrowserRouter, Outlet, Route, Routes } from 'react-router-dom';
import { LazyMotion, MotionConfig } from 'motion/react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ThemeProvider } from './context/ThemeContext';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { GuestRoute, AdminRoute, CustomerRoute, AuthenticatedRoute } from './components/RouteGuard';
import { RouteSuspense } from './components/RouteSuspense';
import { PublicLayout } from './layouts/PublicLayout';

// Animation features load after first paint; one retry covers a transient network blip.
const loadMotionFeatures = () =>
  import('./lib/motion-features')
    .catch(() => import('./lib/motion-features'))
    .then((mod) => mod.default);

// Route-level code splitting: the landing page's GSAP and the admin screens load on demand.
// Layouts wrap their <Outlet /> in <RouteSuspense>, so the shell stays visible while a page loads.
// Auth/admin shells are lazy too; their route guards stay eager so RBAC runs before any download.
const AuthLayout = lazy(() =>
  import('./layouts/AuthLayout').then((m) => ({ default: m.AuthLayout })),
);
const AdminLayout = lazy(() =>
  import('./layouts/AdminLayout').then((m) => ({ default: m.AdminLayout })),
);
const HomePage = lazy(() => import('./pages/HomePage').then((m) => ({ default: m.HomePage })));
const RoomsPage = lazy(() => import('./pages/RoomsPage').then((m) => ({ default: m.RoomsPage })));
const RoomDetailPage = lazy(() =>
  import('./pages/RoomDetailPage').then((m) => ({ default: m.RoomDetailPage })),
);
const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() =>
  import('./pages/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const AdminPage = lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));
const AdminBookingsPage = lazy(() =>
  import('./pages/AdminBookingsPage').then((m) => ({ default: m.AdminBookingsPage })),
);
const AdminClosuresPage = lazy(() =>
  import('./pages/AdminClosuresPage').then((m) => ({ default: m.AdminClosuresPage })),
);
const AdminAmenitiesPage = lazy(() =>
  import('./pages/AdminAmenitiesPage').then((m) => ({ default: m.AdminAmenitiesPage })),
);
const AdminAuditPage = lazy(() =>
  import('./pages/AdminAuditPage').then((m) => ({ default: m.AdminAuditPage })),
);
const AdminEmailsPage = lazy(() =>
  import('./pages/AdminEmailsPage').then((m) => ({ default: m.AdminEmailsPage })),
);
const AdminUsersPage = lazy(() =>
  import('./pages/AdminUsersPage').then((m) => ({ default: m.AdminUsersPage })),
);
const AdminDashboardPage = lazy(() =>
  import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })),
);
const BookingConfirmationPage = lazy(() =>
  import('./pages/BookingConfirmationPage').then((m) => ({ default: m.BookingConfirmationPage })),
);
const BookingHistoryPage = lazy(() =>
  import('./pages/BookingHistoryPage').then((m) => ({ default: m.BookingHistoryPage })),
);
const BookingDetailPage = lazy(() =>
  import('./pages/BookingDetailPage').then((m) => ({ default: m.BookingDetailPage })),
);
const VnpayReturnPage = lazy(() =>
  import('./pages/VnpayReturnPage').then((m) => ({ default: m.VnpayReturnPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('./pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import('./pages/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
);
const VerifyEmailPage = lazy(() =>
  import('./pages/VerifyEmailPage').then((m) => ({ default: m.VerifyEmailPage })),
);
const TermsPage = lazy(() => import('./pages/TermsPage').then((m) => ({ default: m.TermsPage })));
const PrivacyPage = lazy(() =>
  import('./pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage })),
);
const BookingPolicyPage = lazy(() =>
  import('./pages/BookingPolicyPage').then((m) => ({ default: m.BookingPolicyPage })),
);
const AccountPage = lazy(() =>
  import('./pages/AccountPage').then((m) => ({ default: m.AccountPage })),
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })),
);

export default function App() {
  return (
    <ThemeProvider>
      <MotionConfig reducedMotion="user">
        <LazyMotion features={loadMotionFeatures} strict>
          <TooltipProvider delayDuration={300}>
            <BrowserRouter>
              <AuthProvider>
                <ToastProvider>
                  <Routes>
                    <Route element={<PublicLayout />}>
                      <Route index element={<HomePage />} />
                      <Route path="rooms" element={<RoomsPage />} />
                      <Route path="rooms/:id" element={<RoomDetailPage />} />
                      <Route
                        element={
                          <CustomerRoute>
                            <Outlet />
                          </CustomerRoute>
                        }
                      >
                        <Route path="booking-confirmation" element={<BookingConfirmationPage />} />
                        <Route
                          path="booking-confirmation/:id"
                          element={<BookingConfirmationPage />}
                        />
                        <Route path="bookings" element={<BookingHistoryPage />} />
                        <Route path="bookings/:id" element={<BookingDetailPage />} />
                        <Route path="payment/vnpay-return" element={<VnpayReturnPage />} />
                      </Route>
                      <Route
                        path="account"
                        element={
                          <AuthenticatedRoute>
                            <AccountPage />
                          </AuthenticatedRoute>
                        }
                      />
                      <Route path="verify-email" element={<VerifyEmailPage />} />
                      <Route path="terms" element={<TermsPage />} />
                      <Route path="privacy" element={<PrivacyPage />} />
                      <Route path="booking-policy" element={<BookingPolicyPage />} />
                      <Route path="*" element={<NotFoundPage />} />
                    </Route>

                    <Route
                      element={
                        <RouteSuspense>
                          <AuthLayout />
                        </RouteSuspense>
                      }
                    >
                      <Route
                        element={
                          <GuestRoute>
                            <Outlet />
                          </GuestRoute>
                        }
                      >
                        <Route path="login" element={<LoginPage />} />
                        <Route path="register" element={<RegisterPage />} />
                      </Route>
                      <Route path="forgot-password" element={<ForgotPasswordPage />} />
                      <Route path="reset-password" element={<ResetPasswordPage />} />
                    </Route>

                    <Route
                      path="admin"
                      element={
                        <AdminRoute>
                          <RouteSuspense>
                            <AdminLayout />
                          </RouteSuspense>
                        </AdminRoute>
                      }
                    >
                      <Route index element={<AdminPage />} />
                      <Route path="dashboard" element={<AdminDashboardPage />} />
                      <Route path="bookings" element={<AdminBookingsPage />} />
                      <Route path="closures" element={<AdminClosuresPage />} />
                      <Route path="amenities" element={<AdminAmenitiesPage />} />
                      <Route path="audit" element={<AdminAuditPage />} />
                      <Route path="emails" element={<AdminEmailsPage />} />
                      <Route path="users" element={<AdminUsersPage />} />
                    </Route>
                  </Routes>
                </ToastProvider>
              </AuthProvider>
            </BrowserRouter>
          </TooltipProvider>
        </LazyMotion>
      </MotionConfig>
    </ThemeProvider>
  );
}
