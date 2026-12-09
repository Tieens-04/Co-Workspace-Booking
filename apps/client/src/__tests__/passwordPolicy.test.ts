import { describe, it, expect } from 'vitest';
import {
  PASSWORD_POLICY_MESSAGES,
  evaluatePasswordStrength,
  getPasswordPolicyError,
  utf8ByteLength,
} from '../utils/passwordPolicy';

describe('Client passwordPolicy & strength evaluator (CWB-106)', () => {
  it('enforces 8-char min, 72-byte UTF-8 max, Unicode emojis, repeated char, trimmed common list, and +alias email', () => {
    expect(getPasswordPolicyError('k7m9p2q')).toBe(PASSWORD_POLICY_MESSAGES.minLength);
    expect(getPasswordPolicyError('k7m9p2q4')).toBeNull();
    expect(getPasswordPolicyError('ab'.repeat(36))).toBeNull();
    expect(getPasswordPolicyError('éè'.repeat(18))).toBeNull();
    expect(utf8ByteLength('éè'.repeat(18))).toBe(72);
    expect(getPasswordPolicyError('é'.repeat(37))).toBe(PASSWORD_POLICY_MESSAGES.maxBytes);

    // 4-byte emoji boundaries match server code-point/byte rules
    expect(getPasswordPolicyError('🔐🔑🛡🗝')).toBe(PASSWORD_POLICY_MESSAGES.minLength);
    expect(getPasswordPolicyError('🔐🔑🛡🗝🔓🔏🔔🎯')).toBeNull();
    const eighteenEmojis = '🔐🔑🛡🗝🔓🔏🔔🎯'.repeat(2) + '🔐🔑';
    expect(getPasswordPolicyError(eighteenEmojis)).toBeNull();
    expect(getPasswordPolicyError(eighteenEmojis + '🔑')).toBe(PASSWORD_POLICY_MESSAGES.maxBytes);

    // Repeated Unicode & trimmed common list & '+' email alias
    expect(getPasswordPolicyError('éééééééé')).toBe(PASSWORD_POLICY_MESSAGES.repeatedChar);
    expect(getPasswordPolicyError(' 12345678 ')).toBe(PASSWORD_POLICY_MESSAGES.commonPassword);
    expect(getPasswordPolicyError('MyAlice2026!', 'alice+cospace@example.com')).toBe(
      PASSWORD_POLICY_MESSAGES.containsEmail,
    );
  });

  it('evaluates strength tiers under NIST 800-63B without forcing special characters', () => {
    expect(evaluatePasswordStrength('password')).toMatchObject({
      level: 'weak',
      score: 1,
      meetsPolicy: false,
      feedback: PASSWORD_POLICY_MESSAGES.commonPassword,
    });

    expect(evaluatePasswordStrength('k7m9p2q4')).toMatchObject({
      level: 'fair',
      score: 2,
      meetsPolicy: true,
    });

    expect(evaluatePasswordStrength('correct horse')).toMatchObject({
      level: 'good',
      score: 3,
      meetsPolicy: true,
    });

    expect(evaluatePasswordStrength('cà phê sữa đá buổi sáng')).toMatchObject({
      level: 'strong',
      score: 4,
      meetsPolicy: true,
    });
  });

  it('downgrades strength to weak when the password contains the email local part', () => {
    const result = evaluatePasswordStrength('NguyenVanA_Strong99!', 'nguyenvana@example.com');
    expect(result).toMatchObject({
      level: 'weak',
      score: 1,
      meetsPolicy: false,
      feedback: PASSWORD_POLICY_MESSAGES.containsEmail,
    });
  });
});
