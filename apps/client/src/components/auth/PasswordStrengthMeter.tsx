import * as React from 'react';
import { cn } from '@/lib/utils';
import { evaluatePasswordStrength, type PasswordStrengthLevel } from '@/utils/passwordPolicy';

interface PasswordStrengthMeterProps {
  id?: string;
  password: string;
  email?: string | null;
  hideFeedback?: boolean;
}

const STRENGTH_STYLES: Record<PasswordStrengthLevel, { bar: string; text: string }> = {
  weak: { bar: 'bg-destructive', text: 'text-destructive' },
  fair: { bar: 'bg-status-warning', text: 'text-status-warning' },
  good: { bar: 'bg-status-confirmed', text: 'text-status-confirmed' },
  strong: { bar: 'bg-status-success', text: 'text-status-success' },
};

/** Live NIST 800-63B password strength indicator; uses semantic tokens only. */
export const PasswordStrengthMeter: React.FC<PasswordStrengthMeterProps> = ({
  id,
  password,
  email,
  hideFeedback = false,
}) => {
  if (!password) return null;

  const result = evaluatePasswordStrength(password, email);
  const style = STRENGTH_STYLES[result.level];

  return (
    <div
      id={id}
      className="grid gap-1.5"
      data-testid="password-strength-meter"
      data-strength={result.level}
    >
      <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((segment) => (
          <span
            key={segment}
            className={cn(
              'h-1.5 rounded-full transition-colors duration-200',
              segment <= result.score ? style.bar : 'bg-muted',
            )}
          />
        ))}
      </div>
      <div role="status" aria-live="polite" className="grid gap-0.5 text-xs">
        <p className="text-muted-foreground">
          Độ mạnh mật khẩu: <span className={cn('font-medium', style.text)}>{result.label}</span>
        </p>
        {!hideFeedback && <p className="text-muted-foreground">{result.feedback}</p>}
      </div>
    </div>
  );
};
