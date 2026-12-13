import { Link, useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';

interface AuthTabsProps {
  className?: string;
}

export function AuthTabs({ className }: AuthTabsProps) {
  const location = useLocation();
  const isLogin = location.pathname === '/login';
  const isRegister = location.pathname === '/register';

  if (!isLogin && !isRegister) {
    return null;
  }

  return (
    <div
      role="tablist"
      aria-label="Chuyển đổi đăng nhập hoặc đăng ký"
      data-testid="auth-tabs"
      className={cn(
        'relative grid grid-cols-2 rounded-full border border-outline-tint bg-card p-1.5 text-[0.9375rem] font-normal',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute top-1.5 bottom-1.5 left-1.5 w-[calc(50%-0.375rem)] rounded-full border border-border bg-surface-elevated transition-transform duration-200 ease-editorial motion-reduce:transition-none',
          isRegister ? 'translate-x-full' : 'translate-x-0',
        )}
      />
      <Link
        to="/login"
        role="tab"
        aria-selected={isLogin}
        data-testid="auth-tab-login"
        className={cn(
          'relative flex h-10 items-center justify-center rounded-full px-4 text-center transition-colors duration-150 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring',
          isLogin ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <span className="relative z-10">Đăng nhập</span>
      </Link>

      <Link
        to="/register"
        role="tab"
        aria-selected={isRegister}
        data-testid="auth-tab-register"
        className={cn(
          'relative flex h-10 items-center justify-center rounded-full px-4 text-center transition-colors duration-150 outline-none select-none focus-visible:ring-2 focus-visible:ring-ring',
          isRegister ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
        )}
      >
        <span className="relative z-10">Đăng ký</span>
      </Link>
    </div>
  );
}
