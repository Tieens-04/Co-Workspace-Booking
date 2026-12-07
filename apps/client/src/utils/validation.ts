import { z } from 'zod';
import {
  PASSWORD_MAX_BYTES,
  PASSWORD_POLICY_MESSAGES,
  containsEmailLocalPart,
  getPasswordPolicyError,
  utf8ByteLength,
} from './passwordPolicy';

export { utf8ByteLength };

export const normalizePhoneNumber = (raw: string): string => {
  return raw.replace(/[\s.-]/g, '');
};

export const VIETNAMESE_PHONE_REGEX = /^(?:0|\+84)\d{9,10}$/;

export const phoneRule = z
  .string()
  .trim()
  .min(1, 'Số điện thoại không được để trống')
  .max(191, 'Số điện thoại không được vượt quá 191 ký tự')
  .refine((val) => VIETNAMESE_PHONE_REGEX.test(normalizePhoneNumber(val)), {
    message: 'Số điện thoại không đúng định dạng',
  });

export const optionalPhoneRule = z
  .string()
  .max(191, 'Số điện thoại không được vượt quá 191 ký tự')
  .optional()
  .or(z.literal(''))
  .refine(
    (val) => {
      if (!val || val.trim() === '') return true;
      return VIETNAMESE_PHONE_REGEX.test(normalizePhoneNumber(val.trim()));
    },
    { message: 'Số điện thoại không đúng định dạng' },
  );

export const emailSchema = z
  .string({ error: 'Email không được để trống' })
  .trim()
  .toLowerCase()
  .max(191, 'Email không được vượt quá 191 ký tự')
  .email('Email không đúng định dạng');

// Retained for login and currentPassword so legacy accounts stay accessible.
export const basePasswordRule = z
  .string({ error: 'Mật khẩu không được để trống' })
  .refine((val) => utf8ByteLength(val) <= PASSWORD_MAX_BYTES, {
    message: PASSWORD_POLICY_MESSAGES.maxBytes,
  });

export const newPasswordRule = z
  .string({ error: PASSWORD_POLICY_MESSAGES.minLength })
  .superRefine((val, ctx) => {
    const error = getPasswordPolicyError(val);
    if (error) {
      ctx.addIssue({ code: 'custom', message: error });
    }
  });

export const loginSchema = z.object({
  email: emailSchema,
  password: basePasswordRule.min(1, 'Mật khẩu không được để trống'),
});

export const registerSchema = z
  .object({
    fullName: z
      .string({ error: 'Họ và tên không được để trống' })
      .trim()
      .min(1, 'Họ và tên không được để trống')
      .max(191, 'Họ và tên không được vượt quá 191 ký tự'),
    email: emailSchema,
    phoneNumber: optionalPhoneRule,
    password: newPasswordRule,
    confirmPassword: z
      .string({ error: 'Vui lòng xác nhận mật khẩu' })
      .min(1, 'Vui lòng xác nhận mật khẩu'),
    acceptedTerms: z.literal(true, {
      error: 'Bạn phải đồng ý với Điều khoản sử dụng và Chính sách bảo mật',
    }),
  })
  .superRefine((data, ctx) => {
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
    if (data.password !== data.confirmPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'Mật khẩu xác nhận không khớp',
      });
    }
  });

export const createChangePasswordSchema = (email?: string | null) =>
  z
    .object({
      currentPassword: basePasswordRule.min(1, 'Mật khẩu hiện tại không được để trống'),
      newPassword: newPasswordRule,
      confirmPassword: z
        .string({ error: 'Vui lòng xác nhận mật khẩu' })
        .min(1, 'Vui lòng xác nhận mật khẩu'),
    })
    .superRefine((data, ctx) => {
      if (
        getPasswordPolicyError(data.newPassword) === null &&
        containsEmailLocalPart(data.newPassword, email)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['newPassword'],
          message: PASSWORD_POLICY_MESSAGES.containsEmail,
        });
      }
      if (data.newPassword === data.currentPassword) {
        ctx.addIssue({
          code: 'custom',
          path: ['newPassword'],
          message: 'Mật khẩu mới phải khác mật khẩu hiện tại',
        });
      }
      if (data.newPassword !== data.confirmPassword) {
        ctx.addIssue({
          code: 'custom',
          path: ['confirmPassword'],
          message: 'Mật khẩu xác nhận không khớp',
        });
      }
    });

export const resetPasswordSchema = z
  .object({
    newPassword: newPasswordRule,
    confirmPassword: z
      .string({ error: 'Vui lòng xác nhận mật khẩu' })
      .min(1, 'Vui lòng xác nhận mật khẩu'),
  })
  .superRefine((data, ctx) => {
    if (data.newPassword !== data.confirmPassword) {
      ctx.addIssue({
        code: 'custom',
        path: ['confirmPassword'],
        message: 'Mật khẩu xác nhận không khớp',
      });
    }
  });

export const extractZodFieldErrors = (error: z.ZodError): Record<string, string> => {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const fieldName = issue.path[0];
    if (typeof fieldName === 'string' && !errors[fieldName]) {
      errors[fieldName] = issue.message;
    }
  }
  return errors;
};

export const extractApiFieldErrors = (
  details: unknown,
  allowedFields?: readonly string[],
): Record<string, string> => {
  if (!Array.isArray(details)) return {};
  const allowed = allowedFields ? new Set(allowedFields) : null;
  const errors: Record<string, string> = {};
  for (const item of details) {
    if (!item || typeof item !== 'object') continue;
    const record = item as { field?: unknown; path?: unknown; message?: unknown };
    const field =
      typeof record.field === 'string' && record.field
        ? record.field
        : Array.isArray(record.path) && typeof record.path[0] === 'string'
          ? record.path[0]
          : null;
    if (
      field &&
      (!allowed || allowed.has(field)) &&
      typeof record.message === 'string' &&
      record.message &&
      !errors[field]
    ) {
      errors[field] = record.message;
    }
  }
  return errors;
};

export const omitFieldErrors = (
  errors: Record<string, string>,
  ...fields: string[]
): Record<string, string> => {
  if (!fields.some((field) => field in errors)) return errors;
  const next = { ...errors };
  for (const field of fields) delete next[field];
  return next;
};

export type LoginFormData = z.infer<typeof loginSchema>;
export type RegisterFormData = z.infer<typeof registerSchema>;
