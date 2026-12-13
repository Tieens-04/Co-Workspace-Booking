import { useState } from 'react';
import { NavLink, Outlet, matchPath, useLocation } from 'react-router-dom';
import { m } from 'motion/react';
import {
  CalendarCheck,
  CalendarX,
  DoorOpen,
  History,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  Sparkles,
  Store,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/common/StatusBadge';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { DURATION, EASE_EDITORIAL } from '@/lib/motion';
import { cn } from '@/lib/utils';
import { useAuth } from '../hooks/useAuth';
import { BrandMark } from '../components/BrandMark';
import { SkipLink } from '../components/SkipLink';
import { ScrollToTop } from '../components/ScrollToTop';
import { ThemeToggle } from '../components/ThemeToggle';
import { RouteSuspense } from '../components/RouteSuspense';

const NAV_ITEMS = [
  {
    to: '/admin/dashboard',
    label: 'Tổng quan',
    icon: LayoutDashboard,
    testId: 'admin-nav-dashboard',
    end: false,
  },
  { to: '/admin', label: 'Quản lý phòng', icon: DoorOpen, testId: 'admin-nav-rooms', end: true },
  {
    to: '/admin/bookings',
    label: 'Quản lý đặt phòng',
    icon: CalendarCheck,
    testId: 'admin-nav-bookings',
    end: false,
  },
  {
    to: '/admin/closures',
    label: 'Khung đóng cửa',
    icon: CalendarX,
    testId: 'admin-nav-closures',
    end: false,
  },
  {
    to: '/admin/users',
    label: 'Khách hàng',
    icon: Users,
    testId: 'admin-nav-users',
    end: false,
  },
  {
    to: '/admin/amenities',
    label: 'Tiện ích',
    icon: Sparkles,
    testId: 'admin-nav-amenities',
    end: false,
  },
  {
    to: '/admin/audit',
    label: 'Lịch sử thao tác',
    icon: History,
    testId: 'admin-nav-audit',
    end: false,
  },
  {
    to: '/admin/emails',
    label: 'Email thông báo',
    icon: Mail,
    testId: 'admin-nav-emails',
    end: false,
  },
];

function AdminNav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Điều hướng quản trị" className="grid gap-1">
      {NAV_ITEMS.map(({ to, label, icon: Icon, testId, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          data-testid={testId}
          className={({ isActive }) =>
            cn(
              'relative flex h-10 items-center gap-2.5 rounded-[12px] border border-transparent px-3 text-[0.9375rem] font-normal text-muted-foreground transition-[background-color,border-color,color] duration-150 ease-editorial hover:text-foreground motion-reduce:transition-none',
              isActive
                ? 'border-border bg-surface-elevated text-foreground before:h-[18px] before:w-[3px] before:shrink-0 before:rounded-full before:bg-foreground'
                : 'hover:bg-surface-elevated/60',
            )
          }
        >
          <Icon aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate">{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

/** Current section label for the compact header (presentation only). */
function useSectionLabel(pathname: string): string {
  const match = NAV_ITEMS.find(({ to, end }) => matchPath({ path: to, end }, pathname));
  return match?.label ?? 'Quản trị';
}

/**
 * Admin operations shell (Figma Admin Sidebar `10:12`):
 * Sticky matte bento sidebar on desktop (`lg+`), floating Liquid Glass top bar, calm data density.
 */
export function AdminLayout() {
  const { principal, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  const displayName = principal?.fullName || principal?.email || '';
  const sectionLabel = useSectionLabel(location.pathname);

  return (
    <div className="min-h-dvh bg-background lg:grid lg:grid-cols-[240px_minmax(0,1fr)]">
      <SkipLink />
      <ScrollToTop />
      <aside className="sticky top-0 hidden h-dvh flex-col justify-between border-r border-border bg-card lg:flex">
        <div className="flex flex-col gap-6 overflow-y-auto px-4 py-5">
          <div className="flex items-center justify-between gap-2">
            <BrandMark to="/admin/dashboard" compact />
            <StatusBadge kind="booking" status="CONFIRMED" label="ADMIN" />
          </div>
          <div className="grid gap-1.5">
            <p className="px-3 font-mono text-[0.6875rem] tracking-[0.04em] text-muted-foreground uppercase">
              Quản trị hệ thống
            </p>
            <AdminNav />
          </div>
        </div>
        <div className="grid gap-2 p-4 pt-2">
          <div className="grid gap-3 rounded-[16px] border border-border bg-surface-elevated p-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span
                aria-hidden="true"
                className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft font-mono text-xs font-medium text-primary-ink uppercase"
              >
                {(displayName || 'A').charAt(0)}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-normal text-foreground">
                  {displayName || 'Quản trị viên'}
                </p>
                {displayName && (
                  <p className="truncate font-mono text-[0.6875rem] text-muted-foreground">
                    Quản trị viên
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-1 border-t border-border pt-2">
              <Button asChild variant="ghost" size="sm" className="h-8 flex-1 justify-start px-2">
                <NavLink to="/">
                  <Store aria-hidden="true" />
                  Trang khách
                </NavLink>
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Đăng xuất"
                onClick={() => logout('userAction')}
              >
                <LogOut aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-glass-surface-bright px-4 backdrop-blur-md sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-1 lg:hidden">
            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="-ml-1"
                  aria-label="Mở menu quản trị"
                >
                  <Menu aria-hidden="true" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-[min(300px,85vw)] gap-0 p-0">
                <SheetHeader className="border-b p-6">
                  <SheetTitle>Quản trị Co-Space</SheetTitle>
                  <SheetDescription>{displayName || 'Quản trị viên'}</SheetDescription>
                </SheetHeader>
                <div className="grid gap-4 p-4">
                  <AdminNav onNavigate={() => setMenuOpen(false)} />
                  <div className="grid gap-2 border-t pt-4">
                    <Button asChild variant="ghost" className="justify-start">
                      <NavLink to="/" onClick={() => setMenuOpen(false)}>
                        <Store aria-hidden="true" />
                        Trang khách
                      </NavLink>
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setMenuOpen(false);
                        logout('userAction');
                      }}
                    >
                      <LogOut aria-hidden="true" />
                      Đăng xuất
                    </Button>
                  </div>
                </div>
              </SheetContent>
            </Sheet>
            <BrandMark to="/admin/dashboard" compact />
          </div>

          <p className="hidden min-w-0 items-center gap-2 font-mono text-xs tracking-[0.04em] uppercase lg:flex">
            <span className="text-muted-foreground">Quản trị</span>
            <span aria-hidden="true" className="text-muted-foreground">
              /
            </span>
            <span className="truncate text-foreground">{sectionLabel}</span>
          </p>

          <div className="flex items-center gap-2">
            <span className="hidden max-w-[16rem] truncate text-sm text-muted-foreground sm:inline lg:hidden">
              {displayName}
            </span>
            <ThemeToggle />
          </div>
        </header>
        <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
          <RouteSuspense>
            <m.div
              key={location.pathname}
              className="container-admin py-6 sm:py-8"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: DURATION.terminal, ease: EASE_EDITORIAL }}
            >
              <Outlet />
            </m.div>
          </RouteSuspense>
        </main>
      </div>
    </div>
  );
}
