import { z } from 'zod';

export const CURRENT_TERMS_VERSION = '2026-11' as const;
export const LEGACY_TERMS_VERSION = 'legacy' as const;

export interface ContactConfig {
  address: string;
  hotline: string;
  email: string;
  mapsUrl: string | null;
}

export const DEFAULT_CONTACT_CONFIG: ContactConfig = {
  address: 'Tầng 3, 123 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh',
  hotline: '028 3822 8899',
  email: 'support@cospace.example',
  mapsUrl: 'https://maps.google.com/?q=123+Nguyen+Hue,+Quan+1,+TP.HCM',
};

type ContactEnv = Partial<
  Record<'CONTACT_ADDRESS' | 'CONTACT_HOTLINE' | 'CONTACT_EMAIL' | 'CONTACT_MAPS_URL', string>
>;

const HOTLINE_DISPLAY_PATTERN = /^[+\d][\d\s().-]{5,49}$/;
const emailSchema = z.string().email();

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function readRequiredText(
  raw: string | undefined,
  fallback: string,
  name: string,
  maxLength: number,
): string {
  const trimmed = raw?.trim() ?? '';
  const value = trimmed === '' ? fallback : trimmed;
  if (hasControlChars(value)) {
    throw new Error(`${name} must not contain control characters.`);
  }
  if (value.length > maxLength) {
    throw new Error(`${name} must be at most ${maxLength} characters.`);
  }
  return value;
}

/**
 * Single source of truth for public venue contact details (CWB-101).
 * CONTACT_MAPS_URL defaults to the venue link when omitted; setting it to "" disables the map link.
 */
export function parseContactConfig(env: ContactEnv): ContactConfig {
  const address = readRequiredText(
    env.CONTACT_ADDRESS,
    DEFAULT_CONTACT_CONFIG.address,
    'CONTACT_ADDRESS',
    300,
  );
  const hotline = readRequiredText(
    env.CONTACT_HOTLINE,
    DEFAULT_CONTACT_CONFIG.hotline,
    'CONTACT_HOTLINE',
    50,
  );
  if (!HOTLINE_DISPLAY_PATTERN.test(hotline) || hotline.replace(/\D/g, '').length < 6) {
    throw new Error('CONTACT_HOTLINE must be a valid phone number.');
  }
  const email = readRequiredText(
    env.CONTACT_EMAIL,
    DEFAULT_CONTACT_CONFIG.email,
    'CONTACT_EMAIL',
    191,
  );
  if (!emailSchema.safeParse(email).success || /[?&#]/.test(email)) {
    throw new Error('CONTACT_EMAIL must be a valid email address.');
  }

  let mapsUrl: string | null;
  if (env.CONTACT_MAPS_URL === undefined) {
    mapsUrl = DEFAULT_CONTACT_CONFIG.mapsUrl;
  } else {
    const trimmed = env.CONTACT_MAPS_URL.trim();
    if (trimmed === '') {
      mapsUrl = null;
    } else {
      if (trimmed.length > 500) {
        throw new Error('CONTACT_MAPS_URL must be at most 500 characters.');
      }
      let parsed: URL;
      try {
        parsed = new URL(trimmed);
      } catch {
        throw new Error('CONTACT_MAPS_URL must be a valid https:// URL.');
      }
      if (parsed.protocol !== 'https:') {
        throw new Error('CONTACT_MAPS_URL must use https://.');
      }
      mapsUrl = parsed.toString();
    }
  }

  return { address, hotline, email, mapsUrl };
}
