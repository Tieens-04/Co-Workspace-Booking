import { apiClient } from './api';
import type { ApiSuccessResponse } from '../types/auth';
import type { PublicSiteConfig } from '../types/site-config';
import {
  CLOSING_TIME,
  DEFAULT_MAX_ADVANCE_DAYS,
  MAX_DURATION_MINUTES,
  MIN_DURATION_MINUTES,
  MIN_LEAD_TIME_MS,
  OPENING_TIME,
  SLOT_DURATION_MINUTES,
  VIETNAM_TIMEZONE,
} from '../utils/bookingTime';

export const DEFAULT_CONTACT_ADDRESS =
  'Tầng 3, 123 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh';
export const DEFAULT_CONTACT_HOTLINE = '028 3822 8899';
export const DEFAULT_CONTACT_EMAIL = 'support@cospace.example';
export const DEFAULT_CONTACT_MAPS_URL = 'https://maps.google.com/?q=123+Nguyen+Hue,+Quan+1,+TP.HCM';
export const CURRENT_TERMS_VERSION = '2026-11';
export const DEFAULT_CANCELLATION_MIN_LEAD_MINUTES = 60;
export const DEFAULT_RESCHEDULE_MIN_LEAD_MINUTES = 60;
export const DEFAULT_MAX_ACTIVE_BOOKINGS = 5;

export const DEFAULT_SITE_CONFIG: PublicSiteConfig = {
  contact: {
    address: DEFAULT_CONTACT_ADDRESS,
    hotline: DEFAULT_CONTACT_HOTLINE,
    email: DEFAULT_CONTACT_EMAIL,
    mapsUrl: DEFAULT_CONTACT_MAPS_URL,
    openingTime: OPENING_TIME,
    closingTime: CLOSING_TIME,
    timezone: VIETNAM_TIMEZONE,
  },
  bookingPolicy: {
    slotDurationMinutes: SLOT_DURATION_MINUTES,
    minDurationMinutes: MIN_DURATION_MINUTES,
    maxDurationMinutes: MAX_DURATION_MINUTES,
    advanceNoticeMinutes: MIN_LEAD_TIME_MS / 60000,
    cancellationMinLeadMinutes: DEFAULT_CANCELLATION_MIN_LEAD_MINUTES,
    rescheduleMinLeadMinutes: DEFAULT_RESCHEDULE_MIN_LEAD_MINUTES,
    maxAdvanceDays: DEFAULT_MAX_ADVANCE_DAYS,
    maxActiveBookingsPerCustomer: DEFAULT_MAX_ACTIVE_BOOKINGS,
    termsVersion: CURRENT_TERMS_VERSION,
  },
  onlinePayment: {
    enabled: false,
    provider: null,
  },
};

export function toTelHref(hotline: string): string {
  const normalized = hotline.trim().replace(/(?!^\+)[^\d]/g, '');
  return `tel:${normalized}`;
}

export const siteConfigApi = {
  getPublicConfig: async (): Promise<ApiSuccessResponse<PublicSiteConfig>> => {
    const response = await apiClient.get<ApiSuccessResponse<PublicSiteConfig>>('/site-config');
    return response.data;
  },
};
