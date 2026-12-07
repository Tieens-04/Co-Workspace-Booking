import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  COMMON_PASSWORDS,
  COMMON_PASSWORDS_LIST,
  MIN_EMAIL_LOCAL_PART_LENGTH,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_MESSAGES,
  containsEmailLocalPart,
  getPasswordPolicyError,
  isCommonPassword,
  isRepeatedSingleCharacter,
  utf8ByteLength,
} from '../utils/password-policy.util.js';
import {
  newPasswordSchema,
  registerSchema,
  resetPasswordSchema,
} from '../validators/auth.validator.js';
import { changePasswordBodySchema } from '../validators/me.validator.js';

const clientPolicySource = readFileSync(
  fileURLToPath(new URL('../../../client/src/utils/passwordPolicy.ts', import.meta.url)),
  'utf8',
);
const clientValidationSource = readFileSync(
  fileURLToPath(new URL('../../../client/src/utils/validation.ts', import.meta.url)),
  'utf8',
);

describe('Password policy (CWB-106)', () => {
  describe('length and UTF-8 byte boundaries (NIST 800-63B)', () => {
    it('requires at least 8 Unicode code points and at most 72 UTF-8 bytes', () => {
      expect(getPasswordPolicyError('k7m9p2q')).toBe(PASSWORD_POLICY_MESSAGES.minLength);
      expect(getPasswordPolicyError('k7m9p2q4')).toBeNull();
      expect(getPasswordPolicyError('ab'.repeat(36))).toBeNull(); // 72 bytes
      expect(getPasswordPolicyError('ab'.repeat(36) + 'c')).toBe(PASSWORD_POLICY_MESSAGES.maxBytes);

      // 2-byte UTF-8 characters: 36 * 2 = 72 bytes passes, 37 * 2 = 74 bytes fails
      expect(getPasswordPolicyError('éè'.repeat(18))).toBeNull();
      expect(utf8ByteLength('éè'.repeat(18))).toBe(72);
      expect(getPasswordPolicyError('éè'.repeat(18) + 'é')).toBe(PASSWORD_POLICY_MESSAGES.maxBytes);

      // 4-byte emoji code points: 4 emojis = 16 bytes but only 4 chars -> minLength; 8..18 emojis pass; 19 -> maxBytes
      expect(getPasswordPolicyError('🔐🔑🛡🗝')).toBe(PASSWORD_POLICY_MESSAGES.minLength);
      expect(getPasswordPolicyError('🔐🔑🛡🗝🔓🔏🔔🎯')).toBeNull();
      const eighteenEmojis = '🔐🔑🛡🗝🔓🔏🔔🎯'.repeat(2) + '🔐🔑';
      expect(utf8ByteLength(eighteenEmojis)).toBe(72);
      expect(getPasswordPolicyError(eighteenEmojis)).toBeNull();
      expect(getPasswordPolicyError(eighteenEmojis + '🔑')).toBe(PASSWORD_POLICY_MESSAGES.maxBytes);
    });

    it('allows passphrases and Vietnamese Unicode without forced character-class complexity', () => {
      for (const candidate of [
        'cà phê sữa đá buổi sáng',
        'correct horse battery staple',
        'một hai ba bốn năm sáu bảy',
        'alllowercasepassphrase',
      ]) {
        expect(getPasswordPolicyError(candidate), candidate).toBeNull();
      }
    });
  });

  describe('single repeated character rejection', () => {
    it.each(['11111111', 'aaaaaaaa', 'aAaAaAaA', '        ', 'éééééééé', '🔒🔒🔒🔒🔒🔒🔒🔒'])(
      'rejects single repeated character string %j',
      (password) => {
        expect(isRepeatedSingleCharacter(password)).toBe(true);
        expect(getPasswordPolicyError(password)).toBe(PASSWORD_POLICY_MESSAGES.repeatedChar);
      },
    );

    it('allows strings with at least two distinct characters', () => {
      expect(isRepeatedSingleCharacter('aaaaaaab')).toBe(false);
      expect(getPasswordPolicyError('aaaaaaab')).toBeNull();
    });
  });

  describe('offline common password denylist', () => {
    it.each([
      '12345678',
      '123456789',
      'password',
      'PASSWORD',
      'Password123',
      'qwerty123',
      'matkhau123',
      'cospace123',
      ' 12345678 ',
    ])('rejects common password %j', (password) => {
      expect(isCommonPassword(password)).toBe(true);
      expect(getPasswordPolicyError(password)).toBe(PASSWORD_POLICY_MESSAGES.commonPassword);
    });

    it('keeps existing E2E and strong fixture passwords valid', () => {
      for (const valid of ['BrowserTest49!', 'RotatedBrowser49!', 'Password123!', 'BrandNew456!']) {
        expect(COMMON_PASSWORDS.has(valid.toLowerCase())).toBe(false);
        expect(getPasswordPolicyError(valid)).toBeNull();
      }
    });
  });

  describe('email local-part rejection', () => {
    it('rejects passwords matching the full email or containing the local part (case-insensitive)', () => {
      const email = 'Nguyen.VanA@example.com';
      expect(containsEmailLocalPart('nguyen.vana@example.com', email)).toBe(true);
      expect(containsEmailLocalPart('MyNguyen.VanA99!', email)).toBe(true);
      expect(getPasswordPolicyError('MyNguyen.VanA99!', email)).toBe(
        PASSWORD_POLICY_MESSAGES.containsEmail,
      );

      // Subaddressing alias: base local part before '+' is also blocked
      expect(containsEmailLocalPart('myalice2026!', 'alice+cospace@example.com')).toBe(true);
    });

    it('blocks full short-local emails without false-blocking unrelated passphrases', () => {
      expect(getPasswordPolicyError('ab@example.com', 'ab@example.com')).toBe(
        PASSWORD_POLICY_MESSAGES.containsEmail,
      );
      expect(getPasswordPolicyError('cà phê ban mai', 'a@example.com')).toBeNull();
    });

    it('never leaks the submitted password or email in any policy message', () => {
      const secretPass = 'secretlocal99!';
      const secretEmail = 'secretlocal@example.com';
      const msg = getPasswordPolicyError(secretPass, secretEmail);
      expect(msg).toBe(PASSWORD_POLICY_MESSAGES.containsEmail);
      expect(msg).not.toContain(secretPass);
      expect(msg).not.toContain('secretlocal');
      expect(msg).not.toContain('@example.com');
    });
  });

  describe('shared Zod schemas for register, change password, and reset password', () => {
    const baseRegister = {
      email: 'khachhang@example.com',
      fullName: 'Khách hàng',
      acceptedTerms: true as const,
    };

    it('enforces the same rules on newPasswordSchema, registerSchema, resetPasswordSchema, and changePasswordBodySchema', () => {
      expect(newPasswordSchema.safeParse('cà phê sữa đá').success).toBe(true);
      expect(newPasswordSchema.safeParse('password').success).toBe(false);

      const regEmailWeak = registerSchema.safeParse({
        ...baseRegister,
        password: 'MyKhachHang2026!',
      });
      expect(regEmailWeak.success).toBe(false);
      if (!regEmailWeak.success) {
        expect(regEmailWeak.error.issues[0]).toMatchObject({
          path: ['password'],
          message: PASSWORD_POLICY_MESSAGES.containsEmail,
        });
      }

      const regOk = registerSchema.safeParse({
        ...baseRegister,
        password: 'cà phê sữa đá',
      });
      expect(regOk.success).toBe(true);

      const resetWeak = resetPasswordSchema.safeParse({
        token: 'a'.repeat(43),
        newPassword: '11111111',
      });
      expect(resetWeak.success).toBe(false);
      if (!resetWeak.success) {
        expect(resetWeak.error.issues[0]).toMatchObject({
          path: ['newPassword'],
          message: PASSWORD_POLICY_MESSAGES.repeatedChar,
        });
      }

      const changeWeak = changePasswordBodySchema.safeParse({
        currentPassword: 'old-password',
        newPassword: 'password123',
      });
      expect(changeWeak.success).toBe(false);
      if (!changeWeak.success) {
        expect(changeWeak.error.issues[0]).toMatchObject({
          path: ['newPassword'],
          message: PASSWORD_POLICY_MESSAGES.commonPassword,
        });
      }
    });
  });

  describe('FE/BE password policy parity', () => {
    it('keeps client constants, messages, and offline common-password list identical to the server', () => {
      const readClientNumber = (name: string) => {
        const match = new RegExp(`export const ${name} =\\s*(\\d+);`).exec(clientPolicySource);
        if (!match) throw new Error(`Client constant ${name} not found`);
        return Number(match[1]);
      };

      expect(readClientNumber('PASSWORD_MIN_LENGTH')).toBe(PASSWORD_MIN_LENGTH);
      expect(readClientNumber('PASSWORD_MAX_BYTES')).toBe(PASSWORD_MAX_BYTES);
      expect(readClientNumber('MIN_EMAIL_LOCAL_PART_LENGTH')).toBe(MIN_EMAIL_LOCAL_PART_LENGTH);

      for (const [key, message] of Object.entries(PASSWORD_POLICY_MESSAGES)) {
        expect(clientPolicySource).toContain(`${key}: '${message}'`);
      }

      const listMatch = /export const COMMON_PASSWORDS_LIST = \[([\s\S]*?)\] as const;/.exec(
        clientPolicySource,
      );
      expect(listMatch).not.toBeNull();
      const clientList = Array.from(listMatch![1].matchAll(/'([^']+)'/g), (m) => m[1]);
      expect(clientList).toEqual([...COMMON_PASSWORDS_LIST]);

      expect(clientValidationSource).toContain('Mật khẩu hiện tại không được để trống');
      expect(clientValidationSource).toContain('Mật khẩu mới phải khác mật khẩu hiện tại');
    });
  });
});
