import React, { useContext, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Field } from '@/components/common/Field';
import { AuthNotice } from '../components/auth/AuthNotice';
import { PasswordInput } from '../components/auth/PasswordInput';
import { PasswordStrengthMeter } from '../components/auth/PasswordStrengthMeter';
import { AuthContext } from '../context/auth-context-base';
import { usePageTitle } from '../hooks/usePageTitle';
import { authApi } from '../services/auth.api';
import {
  extractApiFieldErrors,
  extractZodFieldErrors,
  omitFieldErrors,
  resetPasswordSchema,
} from '../utils/validation';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

type ResetErrorPayload = {
  response?: {
    data?: {
      code?: string;
      message?: string;
      details?: unknown;
    };
  };
};

/** Sets a new password from the emailed one-time link (`/reset-password?token=...`). */
export const ResetPasswordPage: React.FC = () => {
  usePageTitle('Đặt lại mật khẩu');
  const auth = useContext(AuthContext);
  const [searchParams, setSearchParams] = useSearchParams();
  // Keep the token in memory only and drop it from the address bar/history right away.
  const [token] = useState(() => searchParams.get('token') ?? '');
  useEffect(() => {
    if (searchParams.has('token')) setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const tokenLooksValid = TOKEN_PATTERN.test(token);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    setFieldErrors({});
    setError(null);

    const validationResult = resetPasswordSchema.safeParse({ newPassword, confirmPassword });
    if (!validationResult.success) {
      setFieldErrors(extractZodFieldErrors(validationResult.error));
      return;
    }

    setIsSubmitting(true);
    try {
      await authApi.resetPassword(token, newPassword);
      // Resetting password bumps server tokenVersion; drop any local revoked session so Login stays accessible.
      auth?.clearLocalSession();
      setDone(true);
    } catch (err) {
      const data = (err as ResetErrorPayload).response?.data;
      if (data?.code === 'VALIDATION_ERROR' && Array.isArray(data.details)) {
        const extracted = extractApiFieldErrors(data.details, ['newPassword', 'confirmPassword']);
        if (Object.keys(extracted).length > 0) {
          setFieldErrors(extracted);
          return;
        }
      }
      setError(data?.message || 'Không thể đặt lại mật khẩu. Vui lòng thử lại.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="grid gap-8">
      <div className="grid gap-3">
        <p className="eyebrow">Khôi phục tài khoản</p>
        <h1 className="text-h1 font-normal tracking-[-0.025em]">Đặt lại mật khẩu</h1>
      </div>

      <Card className="glass-panel gap-5 rounded-[24px] px-6 py-7 sm:px-8">
        {done ? (
          <div className="grid gap-4" data-testid="reset-password-done">
            <AuthNotice tone="success">
              Đặt lại mật khẩu thành công. Hãy đăng nhập bằng mật khẩu mới.
            </AuthNotice>
            <Button asChild variant="glass" size="lg">
              <Link to="/login">Đăng nhập</Link>
            </Button>
          </div>
        ) : !tokenLooksValid ? (
          <div className="grid gap-4" data-testid="reset-password-invalid-link">
            <AuthNotice tone="danger">
              Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.
            </AuthNotice>
            <Button asChild variant="outline">
              <Link to="/forgot-password">Gửi lại liên kết</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} noValidate className="grid gap-5">
            {error && <AuthNotice tone="danger">{error}</AuthNotice>}
            <div className="grid gap-2">
              <Field
                id="reset-new-password"
                label="Mật khẩu mới"
                hint="Ít nhất 8 ký tự, tối đa 72 bytes."
                error={fieldErrors.newPassword}
              >
                <PasswordInput
                  visible={showPassword}
                  onToggleVisible={() => setShowPassword((v) => !v)}
                  showLabel="Hiện mật khẩu"
                  hideLabel="Ẩn mật khẩu"
                  value={newPassword}
                  aria-describedby={newPassword ? 'reset-new-password-strength' : undefined}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setFieldErrors((prev) =>
                      omitFieldErrors(prev, 'newPassword', 'confirmPassword'),
                    );
                  }}
                  autoComplete="new-password"
                  disabled={isSubmitting}
                />
              </Field>
              <PasswordStrengthMeter
                id="reset-new-password-strength"
                password={newPassword}
                hideFeedback={Boolean(fieldErrors.newPassword)}
              />
            </div>
            <Field
              id="reset-confirm-password"
              label="Nhập lại mật khẩu mới"
              error={fieldErrors.confirmPassword}
            >
              <PasswordInput
                visible={showPassword}
                onToggleVisible={() => setShowPassword((v) => !v)}
                showLabel="Hiện mật khẩu"
                hideLabel="Ẩn mật khẩu"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  setFieldErrors((prev) => omitFieldErrors(prev, 'confirmPassword'));
                }}
                autoComplete="new-password"
                disabled={isSubmitting}
              />
            </Field>
            <Button
              type="submit"
              variant="glass"
              size="lg"
              className="w-full"
              disabled={isSubmitting}
            >
              {isSubmitting && <LoaderCircle aria-hidden="true" className="animate-spin" />}
              {isSubmitting ? 'Đang đặt lại...' : 'Đặt lại mật khẩu'}
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
};
