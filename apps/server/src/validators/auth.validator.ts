import { z } from 'zod';
import { registerPhoneSchema } from './phone.validator.js';
import {
  PASSWORD_MAX_BYTES,
  PASSWORD_POLICY_MESSAGES,
  containsEmailLocalPart,
  getPasswordPolicyError,
  utf8ByteLength,
} from '../utils/password-policy.util.js';

const emailSchema = z.string().trim().toLowerCase().max(191).email('Email không đúng định dạng');
// Retained for login, currentPassword, and deleteAccount so legacy accounts are never locked out.
export const passwordSchema = z
  .string()
  .refine((val) => utf8ByteLength(val) <= PASSWORD_MAX_BYTES, {
    message: PASSWORD_POLICY_MESSAGES.maxBytes,
  });

export const newPasswordSchema = z
  .string({ error: PASSWORD_POLICY_MESSAGES.minLength })
  .superRefine((val, ctx) => {
    const error = getPasswordPolicyError(val);
    if (error) {
      ctx.addIssue({ code: 'custom', message: error });
    }
  });

const registerAccountFieldsObject = z.object({
  email: emailSchema,
  password: newPasswordSchema,
  fullName: z.string().trim().min(1, 'Họ và tên không được để trống').max(191),
  phoneNumber: registerPhoneSchema,
});

const enforcePasswordEmailRule = (
  data: { email: string; password: string },
  ctx: z.RefinementCtx,
) => {
  if (
    getPasswordPolicyError(data.password) === null &&
    containsEmailLocalPart(data.password, data.email)
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['password'],
      message: PASSWORD_POLICY_MESSAGES.containsEmail,
    });
  }
};

export const registerAccountFieldsSchema = registerAccountFieldsObject
  .strict()
  .superRefine(enforcePasswordEmailRule);

export const registerSchema = registerAccountFieldsObject
  .extend({
    acceptedTerms: z.literal(true, {
      error: 'Bạn phải đồng ý với Điều khoản sử dụng và Chính sách bảo mật',
    }),
  })
  .strict()
  .superRefine(enforcePasswordEmailRule);

export const loginSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema.min(1, 'Mật khẩu không được để trống'),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema }).strict();

export const resetPasswordSchema = z
  .object({
    // 32 random bytes encoded as base64url (43 characters).
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Liên kết đặt lại mật khẩu không hợp lệ'),
    newPassword: newPasswordSchema,
  })
  .strict();

export const verifyEmailSchema = z
  .object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Liên kết xác thực không hợp lệ'),
  })
  .strict();

export const resendVerificationSchema = z.object({}).strict();
export const extendSessionSchema = z.object({}).strict();

export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;
export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;
