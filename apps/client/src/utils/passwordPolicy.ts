export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;
export const MIN_EMAIL_LOCAL_PART_LENGTH = 3;

export const PASSWORD_POLICY_MESSAGES = {
  minLength: 'Mật khẩu phải có ít nhất 8 ký tự',
  maxBytes: 'Mật khẩu không được vượt quá 72 bytes',
  repeatedChar: 'Mật khẩu không được chỉ gồm một ký tự lặp lại',
  commonPassword: 'Mật khẩu quá phổ biến và dễ đoán. Vui lòng chọn mật khẩu khác',
  containsEmail: 'Mật khẩu không được trùng hoặc chứa phần tên email của bạn',
} as const;

export const COMMON_PASSWORDS_LIST = [
  '12345678',
  '123456789',
  '1234567890',
  '01234567',
  '012345678',
  '0123456789',
  '87654321',
  '987654321',
  '0987654321',
  '00000000',
  '11111111',
  '12341234',
  '12344321',
  '123123123',
  '11223344',
  '12121212',
  '10203040',
  '13579246',
  '24681357',
  '12345678a',
  '123456789a',
  'a1234567',
  'a12345678',
  'password',
  'password1',
  'password12',
  'password123',
  'password1234',
  'p@ssword',
  'p@ssw0rd',
  'passw0rd',
  'pass1234',
  'passwd12',
  'qwertyui',
  'qwertyuiop',
  'qwerty12',
  'qwerty123',
  'qwerty1234',
  'qwer1234',
  'qweasdzxc',
  '1q2w3e4r',
  '1q2w3e4r5t',
  '1qaz2wsx',
  'zaq12wsx',
  'xsw23edc',
  'qazwsxedc',
  'asdfghjk',
  'asdfghjkl',
  'asdf1234',
  'zxcvbnm1',
  'zxcv1234',
  'abcd1234',
  'abcdefgh',
  'abc12345',
  'abc123456',
  'admin123',
  'admin1234',
  'administrator',
  'root1234',
  'toor1234',
  'welcome1',
  'welcome123',
  'iloveyou',
  'iloveyou1',
  'iloveyou123',
  'letmein1',
  'sunshine',
  'princess',
  'football',
  'football1',
  'baseball',
  'basketball',
  'dragon12',
  'monkey12',
  'shadow12',
  'master12',
  'superman',
  'trustno1',
  'starwars',
  'whatever',
  'computer',
  'internet',
  'changeme',
  'secret12',
  'secret123',
  'test1234',
  'testing1',
  'guest123',
  'demo1234',
  'user1234',
  'login123',
  'access12',
  'default1',
  'november',
  'december',
  'january1',
  'february',
  '20242024',
  '20252025',
  '20262026',
  'matkhau1',
  'matkhau12',
  'matkhau123',
  'khongcopass',
  'khongbiet',
  'vietnam1',
  'vietnam123',
  'saigon123',
  'hanoi123',
  'anhyeuem',
  'anhyeuem1',
  'emyeuanh',
  'emyeuanh1',
  'cospace1',
  'cospace123',
  'cospace2026',
  'co-space',
  'coworking',
  'workspace',
] as const;

const COMMON_PASSWORDS: ReadonlySet<string> = new Set(COMMON_PASSWORDS_LIST);

const utf8Encoder = new TextEncoder();

export const utf8ByteLength = (password: string): number => utf8Encoder.encode(password).length;

const isRepeatedSingleCharacter = (password: string): boolean => {
  const chars = Array.from(password);
  if (chars.length === 0) return false;
  const first = chars[0].toLowerCase();
  return chars.every((ch) => ch.toLowerCase() === first);
};

const isCommonPassword = (password: string): boolean =>
  COMMON_PASSWORDS.has(password.trim().toLowerCase());

export const containsEmailLocalPart = (password: string, email?: string | null): boolean => {
  if (!email) return false;
  const normalizedEmail = email.trim().toLowerCase();
  const atIndex = normalizedEmail.indexOf('@');
  if (atIndex <= 0) return false;

  const normalizedPassword = password.toLowerCase();
  if (normalizedPassword.includes(normalizedEmail)) return true;

  const localPart = normalizedEmail.slice(0, atIndex);
  if (localPart.length >= MIN_EMAIL_LOCAL_PART_LENGTH && normalizedPassword.includes(localPart)) {
    return true;
  }

  const plusIndex = localPart.indexOf('+');
  if (plusIndex >= MIN_EMAIL_LOCAL_PART_LENGTH) {
    const baseLocal = localPart.slice(0, plusIndex);
    if (normalizedPassword.includes(baseLocal)) return true;
  }

  return false;
};

export const getPasswordPolicyError = (password: string, email?: string | null): string | null => {
  if (Array.from(password).length < PASSWORD_MIN_LENGTH) {
    return PASSWORD_POLICY_MESSAGES.minLength;
  }
  if (utf8ByteLength(password) > PASSWORD_MAX_BYTES) {
    return PASSWORD_POLICY_MESSAGES.maxBytes;
  }
  if (isRepeatedSingleCharacter(password)) {
    return PASSWORD_POLICY_MESSAGES.repeatedChar;
  }
  if (isCommonPassword(password)) {
    return PASSWORD_POLICY_MESSAGES.commonPassword;
  }
  if (containsEmailLocalPart(password, email)) {
    return PASSWORD_POLICY_MESSAGES.containsEmail;
  }
  return null;
};

export type PasswordStrengthLevel = 'weak' | 'fair' | 'good' | 'strong';

export interface PasswordStrengthResult {
  level: PasswordStrengthLevel;
  score: 1 | 2 | 3 | 4;
  label: string;
  feedback: string;
  meetsPolicy: boolean;
}

const countCharacterClasses = (password: string): number => {
  let classes = 0;
  if (/\p{Ll}/u.test(password)) classes += 1;
  if (/\p{Lu}/u.test(password)) classes += 1;
  if (/\p{N}/u.test(password)) classes += 1;
  if (/[^\p{L}\p{N}]/u.test(password)) classes += 1;
  return classes;
};

/**
 * Evaluates password strength under NIST 800-63B: policy violations are always weak,
 * and length + variety drive higher scores without requiring special character classes.
 */
export const evaluatePasswordStrength = (
  password: string,
  email?: string | null,
): PasswordStrengthResult => {
  const policyError = getPasswordPolicyError(password, email);
  if (policyError) {
    return {
      level: 'weak',
      score: 1,
      label: 'Yếu',
      feedback: policyError,
      meetsPolicy: false,
    };
  }

  const chars = Array.from(password);
  const length = chars.length;
  const uniqueChars = new Set(chars).size;
  const classCount = countCharacterClasses(password);

  if ((length >= 16 && uniqueChars >= 8) || (length >= 12 && uniqueChars >= 8 && classCount >= 3)) {
    return {
      level: 'strong',
      score: 4,
      label: 'Mạnh',
      feedback: 'Mật khẩu mạnh.',
      meetsPolicy: true,
    };
  }

  if ((length >= 12 && uniqueChars >= 6) || (length >= 10 && uniqueChars >= 7 && classCount >= 2)) {
    return {
      level: 'good',
      score: 3,
      label: 'Khá',
      feedback: 'Mật khẩu khá an toàn. Cụm từ dài hơn sẽ càng khó đoán.',
      meetsPolicy: true,
    };
  }

  return {
    level: 'fair',
    score: 2,
    label: 'Trung bình',
    feedback: 'Hợp lệ. Dùng cụm từ dài hơn (từ 12 ký tự) để tăng độ an toàn.',
    meetsPolicy: true,
  };
};
