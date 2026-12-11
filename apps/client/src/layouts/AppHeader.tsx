import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Building2, Clock, LogIn, LogOut, Menu, Shield, UserPlus, UserRound } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet';
import { useAuth } from '../hooks/useAuth';
import { BrandMark } from '../components/BrandMark';
import { ThemeToggle } from '../components/ThemeToggle';

/**
 * Floating Liquid Glass navigation pill (`NavGlassBar`, Figma `5:14`).
 * Uses a 44px top IntersectionObserver sentinel to toggle docked shadow via
 * `::before` opacity (`data-docked`) — zero scrollY polling, zero blur/padding animation.
 */
export const AppHeader: React.FC = () => {
  const { isAuthenticated, principal, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [docked, setDocked] = useState(false);
  const sentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof window.IntersectionObserver !== 'function') return;

    const observer = new window.IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        if (entry.boundingClientRect.width === 0 && entry.boundingClientRect.height === 0) return;
        setDocked(!entry.isIntersecting);
      },
      { threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  // Tokens may carry only an id; never greet the user with a raw UUID.
  const displayName = principal?.fullName || principal?.email || 'bạn';
  const initial = displayName.charAt(0).toUpperCase();
  const closeMenu = () => setMenuOpen(false);

  const roleLink =
    principal?.role === 'ADMIN'
      ? { to: '/admin', label: 'Khu vực Quản trị', Icon: Shield }
      : principal?.role === 'CUSTOMER'
        ? { to: '/bookings', label: 'Lịch sử đặt phòng', Icon: Clock }
        : null;

  return (
    <>
      <div
        ref={sentinelRef}
        aria-hidden="true"
        className="pointer-events-none h-2 w-full shrink-0"
      />
      <header className="pointer-events-none sticky top-[max(0.75rem,env(safe-area-inset-top,0px))] z-40 px-4 sm:px-6">
        <div
          data-docked={docked ? 'true' : 'false'}
          className="glass-nav pointer-events-auto mx-auto flex h-14 max-w-[1152px] items-center justify-between gap-2 rounded-full px-2.5 sm:px-3 animate-[cospace-header-dock-in_420ms_var(--ease-editorial)_both]"
        >
          <BrandMark />

          <div className="flex items-center gap-1.5">
            <nav aria-label="Điều hướng chính" className="hidden items-center gap-1 md:flex">
              <NavLink
                to="/rooms"
                className={({ isActive }) =>
                  cn(
                    'inline-flex h-10 items-center rounded-full px-3.5 text-[0.9375rem] font-normal transition-colors duration-150',
                    isActive
                      ? 'bg-surface-elevated text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )
                }
              >
                Không gian
              </NavLink>
              <NavLink
                to="/booking-policy"
                className={({ isActive }) =>
                  cn(
                    'hidden h-10 items-center rounded-full px-3.5 text-[0.9375rem] font-normal transition-colors duration-150 lg:inline-flex',
                    isActive
                      ? 'bg-surface-elevated text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )
                }
              >
                Chính sách
              </NavLink>

              {isAuthenticated && principal ? (
                <>
                  {roleLink && (
                    <Button asChild variant="ghost" size="sm" className="h-10 px-3.5">
                      <NavLink to={roleLink.to}>
                        <roleLink.Icon aria-hidden="true" />
                        <span>{roleLink.label}</span>
                      </NavLink>
                    </Button>
                  )}
                  <div className="hidden items-center gap-2 rounded-full border border-border bg-surface-elevated px-2.5 py-1 text-xs text-muted-foreground xl:flex">
                    <span
                      aria-hidden="true"
                      className="inline-flex size-6 items-center justify-center rounded-full bg-primary-soft font-mono text-[0.6875rem] font-medium text-primary-ink"
                    >
                      {initial}
                    </span>
                    <span className="sr-only">Xin chào, </span>
                    <strong
                      title={displayName}
                      className="inline-block max-w-[9rem] truncate font-normal text-foreground"
                    >
                      {displayName}
                    </strong>
                    <Badge
                      variant="outline"
                      className="border-primary/25 bg-primary-soft/50 px-1.5 py-0.5 text-[0.625rem] text-primary-ink"
                    >
                      {principal.role}
                    </Badge>
                  </div>
                  <Button asChild variant="outline" size="sm" className="h-9 px-3.5">
                    <NavLink to="/account" data-testid="header-account-link">
                      <UserRound aria-hidden="true" />
                      <span>Tài khoản</span>
                    </NavLink>
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-9 px-3"
                    onClick={() => logout('userAction')}
                  >
                    <LogOut aria-hidden="true" />
                    <span className="hidden lg:inline">Đăng xuất</span>
                    <span className="lg:hidden sr-only">Đăng xuất</span>
                  </Button>
                </>
              ) : (
                <>
                  <Button asChild variant="ghost" size="sm" className="h-10 px-3.5">
                    <Link to="/login">
                      <LogIn aria-hidden="true" />
                      <span>Đăng nhập</span>
                    </Link>
                  </Button>
                  <Button asChild variant="glass" size="sm" className="h-10 px-4">
                    <Link to="/register">
                      <UserPlus aria-hidden="true" />
                      <span>Đăng ký</span>
                    </Link>
                  </Button>
                </>
              )}
            </nav>

            <ThemeToggle />

            <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="md:hidden" aria-label="Mở menu">
                  <Menu aria-hidden="true" />
                </Button>
              </SheetTrigger>
              <SheetContent side="right" className="w-[min(320px,85vw)] gap-0 p-0">
                <SheetHeader className="border-b p-6">
                  <SheetTitle>Co-Space</SheetTitle>
                  <SheetDescription>
                    {isAuthenticated && principal
                      ? `Xin chào, ${displayName} · ${principal.role}`
                      : 'Đặt phòng làm việc theo giờ'}
                  </SheetDescription>
                </SheetHeader>
                <nav aria-label="Điều hướng di động" className="grid gap-1.5 p-4">
                  <Button asChild variant="ghost" className="justify-start">
                    <NavLink to="/rooms" onClick={closeMenu}>
                      <Building2 aria-hidden="true" />
                      Không gian
                    </NavLink>
                  </Button>
                  {isAuthenticated && principal ? (
                    <>
                      {roleLink && (
                        <Button asChild variant="ghost" className="justify-start">
                          <NavLink to={roleLink.to} onClick={closeMenu}>
                            <roleLink.Icon aria-hidden="true" />
                            {roleLink.label}
                          </NavLink>
                        </Button>
                      )}
                      <Button asChild variant="ghost" className="justify-start">
                        <NavLink to="/account" onClick={closeMenu}>
                          <UserRound aria-hidden="true" />
                          Tài khoản
                        </NavLink>
                      </Button>
                      <Button
                        variant="ghost"
                        className="justify-start"
                        onClick={() => {
                          closeMenu();
                          logout('userAction');
                        }}
                      >
                        <LogOut aria-hidden="true" />
                        Đăng xuất
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button asChild variant="ghost" className="justify-start">
                        <Link to="/login" onClick={closeMenu}>
                          <LogIn aria-hidden="true" />
                          Đăng nhập
                        </Link>
                      </Button>
                      <Button asChild variant="glass" className="justify-start">
                        <Link to="/register" onClick={closeMenu}>
                          <UserPlus aria-hidden="true" />
                          Đăng ký
                        </Link>
                      </Button>
                    </>
                  )}
                </nav>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </header>
    </>
  );
};
